const { test } = require('node:test');
const assert = require('node:assert/strict');
const calendar = require('../services/calendar');
const appointments = require('../services/appointments');
const docs = require('../services/documents');
const { answer, getAvailableSlots } = require('../services/ai');
const reminder = require('../services/reminder');
const dashboard = require('../controllers/dashboard.controller');
const User = require('../models/user');
const Appointment = require('../models/appointment');
const Chunk = require('../models/chuncks');
const Record = require('../models/record');
const Delivery = require('../models/reminderDelivery');
const whatsapp = require('../services/whatsapp');

const workshop = { id: 'calendar-test', businessType: 'taller', workers: [], calendar: {
  country: 'ES', state: 'VC', municipality: 'Municipio de prueba', timeZone: 'Europe/Madrid',
  reviewedYears: [2030], closures: [{ start: '2030-01-08', end: '2030-01-09', name: 'Festivo local' }],
} };

test('Calendario regional, festivos locales, vacaciones, año sin revisar sin bloqueo y datos inválidos', () => {
  assert.match(calendar.closureReason(workshop, '2030-01-01'), /Nuevo/);
  assert.match(calendar.closureReason(workshop, '2030-01-08'), /Festivo local/);
  assert.match(calendar.closureReason(workshop, '2030-01-09'), /Festivo local/);
  assert.equal(calendar.closureReason(workshop, '2030-01-10'), null);
  assert.equal(calendar.closureReason(workshop, '2031-01-10'), null);
  assert.match(calendar.closureReason({}, '2030-01-10'), /configurar/);
  assert.deepEqual(calendar.validateCalendar(workshop.calendar), workshop.calendar);
  for (const patch of [{ state: 'invalid' }, { timeZone: 'invalid' }, { municipality: '' }, { closures: [{ start: '2030-02-31', end: '2030-03-01', name: 'x' }] }]) {
    assert.throws(() => calendar.validateCalendar({ ...workshop.calendar, ...patch }));
  }
  const data = { clientName: 'Cliente', service: 'Revisión', date: appointments.localDate('2030-01-08', '10:00') };
  assert.throws(() => appointments.validateAppointment(workshop, data), /Festivo local/);
  assert.equal(appointments.localDate('2030-01-08', '10:00', 'Atlantic/Canary').toISOString(), '2030-01-08T10:00:00.000Z');
});

test('La IA no ofrece días cerrados aunque coincidan con el horario semanal', async t => {
  const currentYear = new Date().getFullYear();
  const user = { ...workshop, calendar: { ...workshop.calendar, reviewedYears: [currentYear, currentYear + 1], closures: [{ start: `${currentYear}-01-01`, end: `${currentYear + 1}-12-31`, name: 'Vacaciones' }] } };
  t.mock.method(User, 'findOne', () => ({ select: async () => user }));
  t.mock.method(Appointment, 'find', () => ({ lean: async () => [] }));
  assert.deepEqual(await getAvailableSlots(user.id, []), {});
});

test('Vacaciones entre años cierran solo el intervalo aunque el próximo año no esté revisado', () => {
  const user = { ...workshop, calendar: { ...workshop.calendar, reviewedYears: [2026], closures: [
    { start: '2026-12-29', end: '2027-01-07', name: 'Vacaciones' },
  ] } };
  assert.equal(calendar.closureReason(user, '2026-12-28'), null);
  for (const day of ['2026-12-29', '2026-12-31', '2027-01-01', '2027-01-07']) {
    assert.match(calendar.closureReason(user, day), /Vacaciones/);
  }
  assert.equal(calendar.closureReason(user, '2027-01-08'), null);
  assert.equal(calendar.closureReason(user, '2027-02-08'), null);
  assert.match(calendar.closureReason(user, '2027-03-19'), /San José/);
  const booked = appointments.validateAppointment(user, {
    clientName: 'Cliente', service: 'Revisión', date: appointments.localDate('2027-01-08', '10:00'),
  });
  assert.equal(booked.date.toISOString(), '2027-01-08T09:00:00.000Z');
});

test('Documentos TXT, Markdown y DOCX extraen texto, rechazan binarios y usan todas las fuentes activas', async t => {
  assert.equal(await docs.extractText(Buffer.from('Revisión de frenos'), '.txt'), 'Revisión de frenos');
  assert.equal(await docs.extractText(Buffer.from('# Servicios\nCambio de aceite'), '.md'), '# Servicios\nCambio de aceite');
  await assert.rejects(docs.extractText(Buffer.from([0, 1, 2]), '.txt'));
  assert.throws(() => docs.extension({ originalname: 'archivo.exe', buffer: Buffer.from('XX') }));
  assert.throws(() => docs.extension({ originalname: 'falso.pdf', buffer: Buffer.from('XX') }));
  const JSZip = require('jszip');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Servicios del taller</w:t></w:r></w:p></w:body></w:document>');
  assert.match(await docs.extractText(await zip.generateAsync({ type: 'nodebuffer' }), '.docx'), /Servicios del taller/);
  const user = { ...workshop, activeDocumentIds: ['a', 'b'], pdfs: ['a', 'b', 'old'].map(id => ({ id, name: id + '.txt', status: 'ready' })) };
  const queried = [];
  t.mock.method(Chunk, 'find', query => { queried.push(query); return { lean: async () => [{ text: 'Servicio ' + query.pdfId, embedding: [1, 0] }] }; });
  const client = { embeddings: { create: async () => ({ data: [{ embedding: [1, 0] }] }) }, chat: { completions: { create: async request => {
    const now = appointments.localParts(new Date(), workshop.calendar.timeZone);
    assert.ok(request.messages[0].content.includes('Fecha actual del servidor: ' + now.year + '-' + now.month + '-' + now.day));
    assert.ok(request.messages[0].content.includes('año actual ' + now.year));
    assert.match(request.messages[0].content, /Servicio a/);
    assert.match(request.messages[0].content, /Servicio b/);
    assert.doesNotMatch(request.messages[0].content, /Servicio old/);
    return { choices: [{ message: { content: 'Servicios consultados.' } }] };
  } } } };
  await answer({ user, text: 'Servicios', history: [], contactId: 'panel', client });
  assert.deepEqual(queried.map(q => q.pdfId), ['a', 'b']);
  assert.ok(queried.every(q => q.userId === user.id));
  const before = docs.documentVersion(user);
  user.activeDocumentIds = ['b'];
  assert.notEqual(docs.documentVersion(user), before);
});

test('El recordatorio usa el día civil anterior incluso con cambio de hora y métricas semanales locales', () => {
  const appointment = appointments.localDate('2030-03-31', '10:00');
  const due = reminder.reminderDueAt(appointment, 'Europe/Madrid');
  assert.equal(due.toISOString(), '2030-03-30T09:00:00.000Z');
  assert.equal(+appointment - +due, 23 * 3600000);
  const ranges = dashboard.periods(new Date('2030-01-06T23:30:00Z'), 'Europe/Madrid');
  assert.equal(ranges.today.toISOString(), '2030-01-06T23:00:00.000Z');
  assert.equal(ranges.weekStart.toISOString(), ranges.today.toISOString());
  assert.equal(ranges.weekEnd.toISOString(), '2030-01-13T23:00:00.000Z');
});

test('Recordatorios recuperados no se duplican y un resultado incierto exige revisión', async t => {
  const row = { _id: 'appt', userId: workshop.id, date: new Date(Date.now() + 2 * 3600000), updatedAt: new Date(), clientPhone: '34600000000', clientName: 'Cliente', service: 'Revisión', status: 'confirmed' };
  const deliveries = new Map(); let sends = 0;
  t.mock.method(Record, 'updateOne', async () => ({ matchedCount: 1 }));
  t.mock.method(Appointment, 'find', async query => { assert.equal(query.status, 'confirmed'); return row.reminderSent ? [] : [row]; });
  t.mock.method(Appointment, 'findOneAndUpdate', async (_, update) => { Object.assign(row, update.$set); return row; });
  t.mock.method(Appointment, 'updateOne', async (_, update) => { Object.assign(row, update.$set); });
  t.mock.method(User, 'findOne', async () => workshop);
  t.mock.method(Delivery, 'findById', async id => deliveries.get(id));
  t.mock.method(Delivery, 'create', async data => { if (deliveries.has(data._id)) throw Object.assign(new Error(), { code: 11000 }); deliveries.set(data._id, { ...data, createdAt: new Date() }); });
  t.mock.method(Delivery, 'updateOne', async (key, update) => Object.assign(deliveries.get(key._id), update.$set));
  t.mock.method(whatsapp, 'canSend', () => true);
  t.mock.method(whatsapp, 'sendWhatsAppMessage', async () => { sends++; return 'provider-id'; });
  await Promise.all([reminder.sendReminders(), reminder.sendReminders()]);
  assert.equal(sends, 1);
  assert.equal(row.reminderState, 'sent');
  // Simula un reinicio después de registrar el envío pero antes de actualizar la cita.
  row.reminderSent = false;
  await reminder.sendReminders();
  assert.equal(sends, 1);
  assert.equal(row.reminderSent, true);
  row.date = new Date(+row.date + 60000); row.reminderSent = false;
  t.mock.method(whatsapp, 'sendWhatsAppMessage', async () => { sends++; throw new Error('timeout'); });
  await reminder.sendReminders(); await reminder.sendReminders();
  assert.equal(sends, 2);
  assert.equal(row.reminderState, 'uncertain');
});

test('Los indicadores se limitan a la cuenta autenticada y excluyen el chat de pruebas', async t => {
  t.mock.method(User, 'findOne', async query => { assert.equal(query.id, workshop.id); return workshop; });
  t.mock.method(Record, 'countDocuments', async query => { assert.equal(query.clientId, workshop.id); assert.deepEqual(query.userId, { $ne: 'panel' }); return 3; });
  t.mock.method(Appointment, 'countDocuments', async query => { assert.equal(query.userId, workshop.id); assert.equal(query.status, 'confirmed'); return 4; });
  t.mock.method(Delivery, 'countDocuments', async query => { assert.equal(query.userId, workshop.id); return query.status === 'sent' ? 5 : 1; });
  await dashboard.get({ identity: { id: workshop.id } }, { json: result => assert.deepEqual(result, { conversations: 3, appointments: 4, reminders: 5, uncertainReminders: 1, timeZone: 'Europe/Madrid' }) });
});
