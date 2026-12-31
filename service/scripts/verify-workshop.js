// Opt-in integration verification. Uses an isolated temporary database and never sends WhatsApp messages.
require('dotenv').config({ path: require('node:path').join(__dirname, '../.env') });
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { randomUUID } = require('node:crypto');
const database = 'atomic_verify_' + Date.now();
const userId = 'verify-' + randomUUID();
const password = randomUUID();
const whatsapp = require('../services/whatsapp');
const sent = [];
whatsapp.sendWhatsAppMessage = async (...args) => { sent.push(args); return 'test-' + sent.length; };
require('../services/ftp').subirArchivoSFTP = async () => {};
const docs = require('../services/documents');
const realIndex = docs.indexDocument;
const fakeClient = { embeddings: { create: async ({ input }) => ({ data: input.map(() => ({ embedding: [1, 0] })) }) } };
docs.indexDocument = (buffer, ext, restaurant) => realIndex(buffer, ext, restaurant, fakeClient);
const User = require('../models/user');
const Appointment = require('../models/appointment');
const Record = require('../models/record');
const { createRequest, localDate } = require('../services/appointments');
const { server, io } = require('../index');
let browser;
let cookie = '';
let base;
async function request(url, body, method = body ? 'POST' : 'GET') {
  const response = await fetch(base + '/api/' + url, {
    method, headers: { Cookie: cookie, ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) },
    ...(body && { body: body instanceof FormData ? body : JSON.stringify(body) }),
  });
  const text = await response.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: response.status, data, response };
}
async function upload(name, text, replacesId) {
  const form = new FormData();
  form.append('archivo', new Blob([text]), name);
  if (replacesId) form.append('replacesId', replacesId);
  const result = await request('uploadFile', form);
  assert.equal(result.status, 202, JSON.stringify(result.data));
  const id = result.data.pdfId;
  for (let attempt = 0; attempt < 100; attempt++) {
    const user = await User.findOne({ id: userId });
    const entry = user.pdfs.find(d => d.id === id);
    if (entry.status === 'ready') return id;
    assert.notEqual(entry.status, 'error', entry.error);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Document processing timeout');
}
async function main() {
  await mongoose.connect(process.env.MONGO_URI, { dbName: database, serverSelectionTimeoutMS: 15000 });
  await User.create({ id: userId, user: userId, pass: await bcrypt.hash(password, 10), ia: true, businessType: 'taller', whatsappProvider: 'disabled' });
  // Existing accounts may predate the businessType field. Mongoose supplies a default on read.
  await User.collection.updateOne({ id: userId }, { $unset: { businessType: '' } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
  const login = await request('login', { username: userId, password });
  assert.equal(login.status, 200);
  cookie = login.response.headers.get('set-cookie').split(';')[0];
  const initialCalendar = await request('calendar-settings');
  assert.equal(initialCalendar.status, 200);
  assert.equal(initialCalendar.data.year, new Date().getFullYear());
  const calendar = { country: 'ES', state: 'VC', municipality: 'Municipio de prueba', timeZone: 'Europe/Madrid', reviewedYears: [2030], closures: [{ start: '2030-01-08', end: '2030-01-08', name: 'Fiesta local' }] };
  assert.equal((await request('calendar-settings', { calendar }, 'PUT')).status, 200);
  const payload = { clientName: 'Cliente de prueba', clientPhone: '', service: 'Revisión', day: '2030-01-08', time: '10:00', duration: 60 };
  const holiday = await request('appointments', payload);
  assert.equal(holiday.status, 400);
  assert.match(holiday.data.message, /Fiesta local/);
  const concurrent = await Promise.all([request('appointments', { ...payload, day: '2030-01-07' }), request('appointments', { ...payload, day: '2030-01-07' })]);
  assert.deepEqual(concurrent.map(r => r.status).sort(), [201, 409]);
  const created = concurrent.find(r => r.status === 201).data;
  assert.equal(created.status, 'confirmed');
  const changed = await request('appointments/' + created._id, { day: '2030-01-10', time: '11:00' }, 'PATCH');
  assert.equal(changed.status, 200, JSON.stringify(changed.data));
  assert.equal(changed.data.status, 'confirmed');
  assert.equal(changed.data.date, localDate('2030-01-10', '11:00').toISOString());
  assert.equal((await request('appointments/' + created._id, { status: 'cancelled' }, 'PATCH')).status, 200);
  const user = await User.findOne({ id: userId });
  const incoming = { day: '2030-01-07', time: '10:00', vehicle: 'Seat Ibiza', service: 'Revisión' };
  const booking = await createRequest(user, '34600000000', 'Prueba WhatsApp', incoming, 'verify-source');
  assert.equal(booking.status, 'confirmed');
  assert.equal(String((await createRequest(user, '34600000000', 'Prueba WhatsApp', incoming, 'verify-source'))._id), String(booking._id));
  console.log('PASS reservas automáticas, festivos, edición, cancelación y concurrencia en MongoDB');
  const a = await upload('servicios.txt', 'Revisión de frenos y cambio de aceite.');
  const b = await upload('horarios.md', '# Atención\nDe lunes a viernes de 8 a 19 horas.');
  assert.equal((await request('user/' + userId)).data.pdfs.filter(p => p.active).length, 2);
  assert.equal((await request(`user/${userId}/pdf/${a}/deactivate`, {})).status, 204);
  assert.equal((await request(`user/${userId}/pdf/${a}/publish`, {})).status, 200);
  assert.equal((await request(`user/${userId}/pdf/${b}/publish`, {})).status, 200);
  let state = (await request('user/' + userId)).data;
  assert.equal(state.pdfs.filter(p => p.active).length, 2);
  const replacement = await upload('servicios-v2.txt', 'Revisión de frenos, cambio de aceite y neumáticos.', a);
  assert.deepEqual((await request('user/' + userId)).data.pdfs.filter(p => p.active).map(p => p.id).sort(), [b, replacement].sort());
  assert.equal((await request(`user/${userId}/pdf/${replacement}/publish`, {})).status, 200);
  state = (await request('user/' + userId)).data;
  assert.deepEqual(state.pdfs.filter(p => p.active).map(p => p.id).sort(), [b, replacement].sort());
  assert.equal((await request(`user/${userId}/pdf/${b}/deactivate`, {})).status, 204);
  assert.equal((await request(`user/${userId}/pdf/${b}`, undefined, 'DELETE')).status, 204);
  assert.equal((await request(`user/${userId}/pdf/${replacement}`)).status, 200);
  await Record.create({ clientId: userId, userId: 'contact', messages: [{ from: 'user', text: 'Hola' }] });
  assert.equal((await request('dashboard')).data.conversations, 1);
  assert.equal(sent.length, 0);
  console.log('PASS documentos múltiples, sustitución, retirada, descarga e indicadores reales');
  const reminder = require('../services/reminder');
  whatsapp.canSend = () => true;
  const dueAppointment = await Appointment.create({ userId, clientName: 'Recordatorio de prueba', clientPhone: '34600000000', service: 'Revisión', date: new Date(Date.now() + 2 * 3600000), status: 'confirmed' });
  await Promise.all([reminder.sendReminders(), reminder.sendReminders()]);
  assert.equal(sent.length, 1);
  assert.equal((await Appointment.findById(dueAppointment._id)).reminderState, 'sent');
  await Appointment.updateOne({ _id: dueAppointment._id }, { $set: { reminderSent: false } });
  await reminder.sendReminders();
  assert.equal(sent.length, 1);
  assert.equal((await request('dashboard')).data.reminders, 1);
  console.log('PASS recordatorios persistentes, recuperación, deduplicación y contador en MongoDB');
  if (process.env.VERIFY_BROWSER !== '0') {
    const puppeteer = require('puppeteer');
    browser = await puppeteer.launch({ executablePath: process.env.WHATSAPP_WEB_EXECUTABLE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setCookie({ name: 'atomic_session', value: cookie.split('=')[1], url: base, httpOnly: true });
    await page.goto(base + '/settings', { waitUntil: 'networkidle0' });
    const uiFiles = [path.join(__dirname, '../uploads', userId + '_ui.txt'), path.join(__dirname, '../uploads', userId + '_ui.md')];
    for (const file of uiFiles) await fs.writeFile(file, 'Documento de prueba del taller.');
    const input = await page.$('input[type="file"]');
    await input.uploadFile(...uiFiles);
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'Subir documentos (2)'));
    await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent === 'Subir documentos (2)').click());
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(b => b.textContent === 'Subir documentos (0)'), { timeout: 15000 });
    assert.equal((await User.findOne({ id: userId })).pdfs.filter(d => d.name.startsWith(userId)).length, 2);
    await page.goto(base + '/calendar', { waitUntil: 'networkidle0' });
    await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('Nueva cita')).click());
    await page.waitForSelector('input[type="date"]');
    await page.evaluate(() => {
      const set = (input, value) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); };
      set(document.querySelector('input[type="date"]'), '2030-01-14');
      set(document.querySelector('input[type="time"]'), '10:00');
      const name = document.querySelector('#appointment-name');
      set(name, 'Cliente creado desde interfaz');
    });
    await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent === 'Crear cita').click());
    await page.waitForFunction(() => !document.querySelector('input[type="date"]'), { timeout: 15000 });
    assert.equal((await Appointment.findOne({ userId, clientName: 'Cliente creado desde interfaz' })).status, 'confirmed');
    console.log('PASS selección y subida múltiple y creación automática desde la interfaz');
    for (const width of [1440, 390]) {
      await page.setViewport({ width, height: 900 });
      for (const route of ['/dashboard', '/settings', '/calendar']) {
        await page.goto(base + route, { waitUntil: 'networkidle0' });
        const text = await page.evaluate(() => document.body.innerText);
        assert.ok(!text.includes('Iniciar sesión'), 'Sesión no restaurada');
        if (route === '/dashboard') { assert.ok(text.includes('Conversaciones hoy')); assert.ok(!text.toLowerCase().includes('tipo de negocio')); }
        if (route === '/settings') { assert.ok(text.includes('Ubicación, festivos y cierres')); assert.ok(text.includes('servicios-v2.txt')); }
        if (route === '/calendar') assert.ok(!text.includes('Aceptar solicitud'));
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
        if (overflow) console.log(await page.evaluate(() => [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > window.innerWidth + 2).slice(-12).map(e => ({ tag: e.tagName, class: e.className, width: e.getBoundingClientRect().width, text: e.textContent.slice(0, 70) }))));
        assert.equal(overflow, false, route + ' desborda a ' + width + 'px');
      }
    }
    assert.deepEqual(errors, []);
    console.log('PASS navegador Edge, escritorio y móvil, dashboard/configuración/agenda sin errores');
  }
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  io.close();
  server.close();
  // Only the uniquely named database created above is removed.
  if (mongoose.connection.readyState === 1 && mongoose.connection.name === database && /^atomic_verify_\d+$/.test(database)) await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  const uploads = path.resolve(__dirname, '../uploads');
  for (const file of await fs.readdir(uploads)) {
    if (file.startsWith(userId + '_') && path.dirname(path.resolve(uploads, file)) === uploads) await fs.rm(path.join(uploads, file));
  }
});
