// Isolated database; no external messages, billing charges or changes to existing accounts.
require('dotenv').config();
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { randomUUID } = require('node:crypto');
const User = require('../models/user');
const Record = require('../models/record');
const Appointment = require('../models/appointment');
const Delivery = require('../models/reminderDelivery');
require('../services/whatsappWeb').stop = async () => {};
const { server, io } = require('../index');
const database = 'atomic_admin_verify_' + Date.now();
const password = randomUUID();
let browser;
(async () => {
  await mongoose.connect(process.env.MONGO_URI, { dbName: database });
  try {
    await User.create({ id: 'admin-test', user: 'admin-test', pass: await bcrypt.hash(password, 4), role: 'superroot' });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    async function request(url, body, method = body ? 'POST' : 'GET', cookie = '') {
      const r = await fetch(base + '/api/' + url, { method, headers: { cookie, 'Content-Type': 'application/json' }, ...(body && { body: JSON.stringify(body) }) });
      const data = await r.json().catch(() => null);
      return { status: r.status, data, cookie: r.headers.get('set-cookie')?.split(';')[0] };
    }
    const admin = (await request('login', { username: 'admin-test', password })).cookie;
    assert.equal((await request('admin/clients')).status, 401);
    const billing = { legalName: 'Cliente pruebas', taxId: 'TEST', address: 'Dirección fiscal', email: 'test@example.com', plan: 'Profesional', feeCents: 9900, frequency: 'monthly' };
    const created = await request('admin/clients', { username: 'workshop-test', password, businessName: 'Taller de pruebas', businessType: 'taller', address: 'Calle de prueba', billing }, 'POST', admin);
    assert.equal(created.status, 201); const id = created.data.id;
    const second = await request('admin/clients', { username: 'clinic-test', password, businessName: 'Clínica de pruebas', businessType: 'clinica' }, 'POST', admin);
    assert.equal(second.status, 201);
    const owner = (await request('login', { username: 'workshop-test', password })).cookie;
    assert.equal((await request('admin/clients', undefined, 'GET', owner)).status, 403);
    assert.equal((await request('admin/clients/' + id, { billing }, 'PATCH', owner)).status, 403);
    const brand = await request('branding/' + id);
    assert.deepEqual(Object.keys(brand.data).sort(), ['businessName', 'logo']);
    assert.equal((await request('login', { username: 'workshop-test', password, clientId: second.data.id })).status, 401);
    assert.equal((await request('admin/clients/' + id, { logo: 'data:image/svg+xml;base64,abcd' }, 'PATCH', admin)).status, 400);
    assert.equal((await request('admin/clients/' + id, { billing: { ...billing, feeCents: -1 } }, 'PATCH', admin)).status, 400);
    await Record.create([{ clientId: id, userId: 'customer', messages: [{ from: 'user', text: 'Hola' }], updateDate: new Date('2026-12-20') }, { clientId: id, userId: 'panel', messages: [], updateDate: new Date('2026-12-20') }, { clientId: second.data.id, userId: 'customer', messages: [] }]);
    await Appointment.create({ userId: id, clientName: 'Prueba', date: new Date('2026-12-20'), status: 'cancelled' });
    await Delivery.create({ _id: 'sent-test', userId: id, status: 'sent', sentAt: new Date('2026-12-20') });
    let rows = (await request('admin/clients?from=2026-12-01&to=2026-12-31', undefined, 'GET', admin)).data;
    assert.deepEqual(rows.find(c => c.id === id).stats, { conversations: 1, appointments: 1, cancelled: 1, reminders: 1, pendingCents: 0, paidCents: 0 });
    assert.equal(rows.find(c => c.id === second.data.id).stats.appointments, 0);
    rows = (await request('admin/clients?from=2025-01-01&to=2025-12-31', undefined, 'GET', admin)).data;
    assert.equal(rows.find(c => c.id === id).stats.conversations, 0);
    assert.equal((await request('admin/clients?from=invalid&to=2026-12-31', undefined, 'GET', admin)).status, 400);
    const bill = await request(`admin/clients/${id}/bills`, { reference: 'Diciembre', amountCents: 9900, dueDate: '2026-12-31' }, 'POST', admin);
    assert.equal(bill.status, 201);
    assert.equal((await request(`admin/clients/${second.data.id}/bills/${bill.data._id}`, { status: 'paid' }, 'PATCH', admin)).status, 404);
    assert.equal((await request(`admin/clients/${id}/bills/${bill.data._id}`, { status: 'paid' }, 'PATCH', admin)).status, 200);
    rows = (await request('admin/clients', undefined, 'GET', admin)).data;
    assert.equal(rows.find(c => c.id === id).stats.paidCents, 9900);
    console.log('PASS API: tenants, statistics, dates, billing, public branding and validation');
    const puppeteer = require('puppeteer');
    browser = await puppeteer.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
    const page = await browser.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '/login'); await page.waitForSelector('#username'); await page.type('#username', 'admin-test'); await page.type('#password', password); await page.click('button[type="submit"]'); await page.waitForSelector('table');
    for (const width of [1440, 390]) {
      await page.setViewport({ width, height: 1000 });
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      await page.screenshot({ path: require('node:path').join(require('node:os').tmpdir(), `atomic-admin-${width}.png`), fullPage: true });
    }
    await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent === 'Ver ficha').click());
    await page.waitForSelector('section[aria-label="Ficha del cliente"]');
    await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent === 'Editar cliente').click());
    await page.waitForSelector('section[aria-label="Editor de cliente"]');
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await page.goto(base + '/login?cliente=' + id); await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Taller de pruebas');
    assert.deepEqual(errors, []);
    console.log('PASS browser: admin, detail, editor, responsive layout and branded login');
    assert.equal((await request('admin/clients/' + id, { accountStatus: 'suspended' }, 'PATCH', admin)).status, 200);
    assert.equal((await request('session', undefined, 'GET', owner)).status, 401);
    assert.equal((await request('login', { username: 'workshop-test', password })).status, 401);
    assert.equal((await request('branding/' + id)).status, 404);
    assert.equal((await request('admin/clients/' + id, { accountStatus: 'active' }, 'PATCH', admin)).status, 200);
    assert.equal((await request('login', { username: 'workshop-test', password })).status, 200);
    assert.equal((await request('admin/clients/' + id, undefined, 'DELETE', admin)).status, 200);
    assert.equal((await request('login', { username: 'workshop-test', password })).status, 401);
    assert.equal((await request('admin/clients/admin-test', undefined, 'DELETE', admin)).status, 404);
    rows = (await request('admin/clients', undefined, 'GET', admin)).data;
    assert.equal(rows.length, 1);
    console.log('PASS suspension, session revocation, reactivation and logical deletion');
  } finally {
    await browser?.close();
    await mongoose.connection.dropDatabase();
    io.close(); server.closeAllConnections(); await mongoose.disconnect();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
