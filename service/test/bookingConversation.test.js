const { test } = require('node:test');
const assert = require('node:assert/strict');
const { respond, mergeDraft } = require('../services/bookingConversation');
const { workshopHistory, getAvailableSlots } = require('../services/ai');
const Appointment = require('../models/appointment');
const User = require('../models/user');
const { localDate, createRequest } = require('../services/appointments');
const user = {
  id: 'memory-test', businessType: 'taller', workers: [{ id: 'm1', name: 'Ana' }, { id: 'm2', name: 'Luis' }],
  calendar: { country: 'ES', state: 'VC', municipality: 'Alicante', timeZone: 'Europe/Madrid', reviewedYears: [], closures: [] },
  businessHours: [0, 1, 2, 3, 4, 5, 6].map(day => ({ day, enabled: true, open: 8, close: 14 })),
};
const slots = { '2030-01-08': { Ana: { id: 'm1', hours: [8, 9, 10, 11, 12, 13] } } };

test('El historial de taller conserva datos anteriores a diez mensajes y a cambios de documentos', () => {
  const messages = [{ from: 'user', text: 'Pre ITV para Volkswagen Polo', pdfId: 'old' }, { from: 'assistant', text: 'Precio antiguo', pdfId: 'old' }, ...Array.from({ length: 20 }, () => ({ from: 'user', text: 'Mensaje', pdfId: 'new' }))];
  const history = workshopHistory(messages, 'new');
  assert.equal(history[0].content, 'Pre ITV para Volkswagen Polo');
  assert.ok(!history.some(m => m.content === 'Precio antiguo'));
});

test('La petición mantiene servicio, vehículo y fecha, pregunta solo lo pendiente y no ofrece la hora de cierre', async () => {
  const previous = { service: 'Pre ITV', vehicle: 'Volkswagen Polo', day: '2030-01-08' };
  const result = await respond({ decision: { intent: 'booking', preference: 'afternoon' }, previous, slots, user });
  assert.match(result.reply, /No hay un hueco por la tarde/);
  assert.doesNotMatch(result.reply, /14:00|marca|modelo|servicio necesitas|mecánico/);
  assert.equal(result.bookingDraft.service, previous.service);
  assert.equal(result.bookingDraft.vehicle, previous.vehicle);
  assert.equal(result.bookingDraft.day, previous.day);
  assert.equal(result.bookingDraft.proposedDay, previous.day);
  assert.deepEqual(mergeDraft({ ...previous, time: '13:00' }, { updates: { day: '2030-01-09' } }).time, undefined);
});

test('Aceptar el día preguntando por la tarde no acepta la hora de la mañana aunque el modelo lo interprete así', async () => {
  const result = await respond({
    decision: { intent: 'booking', acceptProposal: true, updates: { day: '2030-01-08', time: '08:00' } },
    previous: { service: 'Pre ITV', vehicle: 'Volkswagen Polo', proposedDay: '2030-01-08', proposedTime: '08:00' },
    text: 'El 8 bien, ¿puede ser por la tarde?', slots, user,
  });
  assert.match(result.reply, /No hay un hueco por la tarde/);
  assert.equal(result.appointment, undefined);
  assert.equal(result.bookingDraft.time, undefined);
});

test('Solo se confirma tras guardar y se asigna un mecánico sin pedirlo al cliente', async t => {
  let saved;
  t.mock.method(Appointment, 'init', async () => {});
  t.mock.method(Appointment, 'findOne', async () => null);
  t.mock.method(Appointment, 'find', () => ({ lean: async () => [] }));
  t.mock.method(Appointment, 'create', async data => { saved = { ...data, _id: 'stored-id' }; return saved; });
  const previous = { service: 'Pre ITV', vehicle: 'Volkswagen Polo', day: '2030-01-08', proposedDay: '2030-01-08', proposedTime: '13:00' };
  const result = await respond({ decision: { intent: 'booking', acceptProposal: true }, previous, slots, user, contactId: 'contact', sourceMessageId: 'source' });
  assert.equal(saved.workerId, 'm1');
  assert.equal(saved.status, 'confirmed');
  assert.equal(result.bookingDraft.appointmentId, 'stored-id');
  assert.match(result.reply, /confirmada/);
  assert.match(result.reply, /Pre ITV.*Volkswagen Polo/);
  t.mock.method(Appointment, 'create', async () => { throw new Error('Database offline'); });
  const failure = await respond({ decision: { intent: 'booking', acceptProposal: true }, previous, slots, user, contactId: 'contact', sourceMessageId: 'source-2' });
  assert.doesNotMatch(failure.reply, /confirmada|he reservado/);
  assert.match(failure.reply, /Tus datos siguen anotados/);
});

test('Una confirmación libre del modelo se bloquea y los errores internos no llegan al cliente', async t => {
  const fake = await respond({ decision: { intent: 'chat', reply: 'He reservado tu cita.' }, user, slots });
  assert.doesNotMatch(fake.reply, /He reservado/);
  t.mock.method(Appointment, 'findOne', async () => null);
  t.mock.method(Appointment, 'init', async () => {});
  const response = await respond({ decision: { intent: 'booking', updates: { service: 'Pre ITV', vehicle: 'Volkswagen Polo', day: '2030-01-08', time: '14:00' } }, user, slots, contactId: 'contact', sourceMessageId: 'source' });
  assert.match(response.reply, /13:00/);
  assert.doesNotMatch(response.reply, /Asigna|corregidos|confirmada/);
  assert.equal(response.bookingDraft.vehicle, 'Volkswagen Polo');
  assert.equal(response.bookingDraft.time, undefined);
});

test('Una colisión al guardar prueba otro mecánico y conserva la deduplicación', async t => {
  let attempts = 0;
  t.mock.method(Appointment, 'init', async () => {});
  t.mock.method(Appointment, 'findOne', async () => null);
  t.mock.method(Appointment, 'find', () => ({ lean: async () => [] }));
  t.mock.method(Appointment, 'create', async data => {
    attempts++;
    if (data.workerId === 'm1') throw Object.assign(new Error('race'), { code: 11000 });
    return { ...data, _id: 'appointment-2' };
  });
  const result = await createRequest(user, 'contact', 'Cliente', { service: 'Pre ITV', vehicle: 'Volkswagen Polo', day: '2030-01-08', time: '13:00' }, 'source');
  assert.equal(attempts, 2);
  assert.equal(result.workerId, 'm2');
});

test('La disponibilidad alcanza la reapertura después de vacaciones de más de siete días', async t => {
  const now = new Date();
  const end = new Date(+now + 10 * 86400000).toISOString().slice(0, 10);
  const configured = { ...user, calendar: { ...user.calendar, closures: [{ start: now.toISOString().slice(0, 10), end, name: 'Vacaciones' }] } };
  t.mock.method(User, 'findOne', () => ({ select: async () => configured }));
  t.mock.method(Appointment, 'find', () => ({ lean: async () => [] }));
  const available = await getAvailableSlots(user.id, user.workers);
  const firstDay = Object.keys(available).find(day => Object.values(available[day]).some(w => w.hours.length));
  assert.ok(firstDay > end);
  assert.ok(localDate(firstDay, '08:00') > now);
});
