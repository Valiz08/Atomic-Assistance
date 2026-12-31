const { test } = require('node:test');
const assert = require('node:assert/strict');
const Appointment = require('../models/appointment');
const User = require('../models/user');
const Record = require('../models/record');
const axios = require('axios');
const service = require('../services/appointments');
const controller = require('../controllers/appointment.controller');
const { generateReply } = require('../services/ai');

const future = new Date(Date.now() + 14 * 86400000);
future.setUTCDate(future.getUTCDate() + (8 - future.getUTCDay()) % 7);
const day = future.toISOString().slice(0, 10);
const workshop = {
  calendar: { country: 'ES', state: 'MD', municipality: 'Madrid', timeZone: 'Europe/Madrid', reviewedYears: [future.getUTCFullYear(), new Date().getFullYear()], closures: [] },
  id: 'taller-a', businessType: 'taller', ia: true,
  workers: [{ id: 'm1', name: 'Ana' }, { id: 'm2', name: 'Luis' }],
  businessHours: [1, 2, 3, 4, 5].map(day => ({ day, enabled: true, open: 8, close: 19 })),
  whatsappPhoneNumberId: '123', whatsappToken: 'test',
};
const details = {
  day, time: '10:00', vehicle: 'Seat Ibiza', service: 'Cambio de aceite', workerId: 'm1',
};
const data = extra => ({
  ...details, userId: workshop.id, clientName: 'Cliente', clientPhone: '34600000000',
  date: service.localDate(day, '10:00'), duration: 60, ...extra,
});

test('Horario de Madrid, vehículo, mecánico y duración se validan en el servidor', async t => {
  assert.equal(service.localDate('2030-01-07', '10:00').toISOString(), '2030-01-07T09:00:00.000Z');
  assert.equal(service.localDate('2030-07-01', '10:00').toISOString(), '2030-07-01T08:00:00.000Z');
  assert.throws(() => service.localDate('2030-02-31', '10:00'));
  assert.throws(() => service.localDate('2030-03-31', '02:30'));
  assert.equal(service.validateAppointment(workshop, data()).workerName, 'Ana');
  for (const changes of [
    { date: new Date(0) }, { duration: 0 }, { duration: 241 }, { duration: -1 },
    { date: service.localDate(day, '18:30'), duration: 60 }, { workerId: 'otro' },
    { clientName: '' }, { service: '' },
  ]) assert.throws(() => service.validateAppointment(workshop, data(changes)));
  t.mock.method(Appointment, 'findOne', async () => null);
  await assert.rejects(service.createRequest(workshop, '123', 'Cliente', { ...details, vehicle: '' }, 'message'));
  assert.throws(() => service.validateAppointment({ ...workshop, businessHours: [{ day: 1, enabled: false }] }, data()));
});

test('Las citas antiguas y las duraciones completas impiden solapamientos, con independencia por mecánico', async t => {
  t.mock.method(Appointment, 'find', query => {
    assert.equal(query.userId, workshop.id);
    assert.equal(query.status, 'confirmed');
    return { lean: async () => [data({ date: service.localDate(day, '09:30'), duration: 90 })] };
  });
  await assert.rejects(service.reservationKeys(workshop, data()), /ocupado/);
  const other = await service.reservationKeys(workshop, data({ workerId: 'm2' }));
  assert.equal(other.reservationKeys.length, 60);
  const next = await service.reservationKeys(workshop, data({ date: service.localDate(day, '11:00') }));
  assert.equal(next.reservationKeys.length, 60);
});

test('Solicitudes, decisiones concurrentes y notificaciones conservan la identidad y el estado', async t => {
  const rows = new Map();
  const messages = [];
  const sent = [];
  let reject = false;
  t.mock.method(Appointment, 'init', async () => {});
  t.mock.method(User.collection, 'findOne', async filter => filter.id === workshop.id ? workshop : null);
  t.mock.method(Record.collection, 'findOne', async () => ({ aiPaused: false, automationRevision: 0 }));
  t.mock.method(Appointment, 'findOne', async filter => {
    const row = [...rows.values()].find(a => Object.entries(filter).every(([k, v]) => String(a[k]) === String(v)));
    return row ? new Appointment(row) : null;
  });
  t.mock.method(Appointment, 'create', async values => {
    if ([...rows.values()].some(a => a.userId === values.userId && a.sourceMessageId === values.sourceMessageId)) {
      throw Object.assign(new Error('Duplicado'), { code: 11000 });
    }
    const appt = new Appointment(values);
    appt.updatedAt = new Date();
    rows.set(String(appt._id), appt.toObject());
    return appt;
  });
  t.mock.method(Appointment, 'find', query => ({
    lean: async () => [...rows.values()].filter(a =>
      a.userId === query.userId && a.status === 'confirmed' &&
      (!query._id || String(a._id) !== String(query._id.$ne))),
  }));
  t.mock.method(Appointment, 'findOneAndUpdate', async (key, update) => {
    const old = rows.get(String(key._id));
    if (!old || old.userId !== key.userId || old.status !== key.status || +old.updatedAt !== +key.updatedAt) return null;
    const keys = update.$set.reservationKeys || [];
    if ([...rows.values()].some(a => String(a._id) !== String(old._id) && a.reservationKeys?.some(k => keys.includes(k)))) {
      throw Object.assign(new Error('Hueco ocupado'), { code: 11000 });
    }
    const row = { ...old, ...update.$set, updatedAt: new Date(+old.updatedAt + 1) };
    if (update.$push?.decisions) row.decisions = [...(old.decisions || []), update.$push.decisions];
    for (const field of Object.keys(update.$unset || {})) delete row[field];
    rows.set(String(row._id), row);
    return new Appointment(row);
  });
  t.mock.method(Appointment, 'updateOne', async (key, update) => {
    const row = rows.get(String(key._id));
    assert.equal(row.userId, key.userId);
    Object.assign(row, update.$set);
    return { matchedCount: 1 };
  });
  t.mock.method(Record, 'updateOne', async (key, update) => {
    assert.equal(key.clientId, workshop.id);
    if (update.$push?.messages) messages.push(update.$push.messages);
    return { matchedCount: 1 };
  });
  t.mock.method(axios, 'post', async (_, body) => {
    if (reject) throw new Error('Fallo del proveedor');
    sent.push(body.text.body);
    return { data: { messages: [{ id: 'sent-' + sent.length }] } };
  });
  const call = async (id, body, businessId = workshop.id) => {
    const response = {
      code: 200, status(value) { this.code = value; return this; },
      sendStatus(value) { this.code = value; return this; },
      json(value) { this.data = value; return this; },
    };
    await controller.updateAppointment({
      identity: { id: businessId }, params: { id }, body, app: { get: () => undefined },
    }, response, error => { throw error; });
    return response;
  };

  const mockAI = { chat: { completions: { create: async ({ messages }) => {
    assert.match(messages[0].content, /confirma automáticamente/);
    assert.match(messages[0].content, /JSON/);
    return { choices: [{ message: { content: JSON.stringify({ intent: 'booking', updates: details }) } }] };
  } } } };
  const ai = await generateReply(workshop.id, '34600000000', 'Sí, solicítala', 'Cliente', workshop, mockAI, '', [], 0, 'event-a');
  assert.match(ai.reply, /confirmada/);
  assert.equal(ai.appointment.status, 'confirmed');
  assert.equal(ai.appointment.vehicle, 'Seat Ibiza');
  assert.equal(sent.length, 0);
  const again = await service.createRequest(workshop, '34600000000', 'Cliente', details, 'event-a');
  assert.equal(String(again._id), String(ai.appointment._id));
  assert.equal(rows.size, 1);
  // Dos mensajes simultáneos para otro mecánico se deduplican por origen.
  const concurrent = await Promise.all([
    service.createRequest(workshop, 'otro', 'Otro', { ...details, workerId: 'm2' }, 'event-b'),
    service.createRequest(workshop, 'otro', 'Otro', { ...details, workerId: 'm2' }, 'event-b'),
  ]);
  assert.equal(String(concurrent[0]._id), String(concurrent[1]._id));
  assert.equal(rows.size, 2);
  await assert.rejects(service.createRequest(workshop, 'otro', 'Otro', details, 'event-c'), /hueco libre/);
  assert.equal((await call(ai.appointment._id, { status: 'cancelled' }, 'otro-taller')).code, 404);
  assert.equal((await call(ai.appointment._id, { status: 'confirmed', expectedStatus: 'pending' })).code, 409);
  assert.equal((await call(ai.appointment._id, { status: 'confirmed' })).code, 200);
  assert.equal(sent.length, 0);
  // El cambio de hora conserva la confirmación y libera la reserva anterior.
  const edited = await call(ai.appointment._id, { date: service.localDate(day, '12:00') });
  assert.equal(edited.code, 200);
  assert.equal(edited.data.status, 'confirmed');
  assert.equal(edited.data.reminderSent, false);
  assert.equal(edited.data.notification, 'accepted');
  assert.equal(sent.length, 1);
  assert.equal((await call(edited.data._id, { workerId: 'm2', date: service.localDate(day, '10:00') })).code, 409);
  reject = true;
  const cancelled = await call(edited.data._id, { status: 'cancelled', expectedStatus: 'confirmed' });
  assert.equal(cancelled.code, 200);
  assert.equal(cancelled.data.status, 'cancelled');
  assert.equal(cancelled.data.reservationKeys, undefined);
  assert.equal(cancelled.data.notification, 'failed');
  assert.equal(cancelled.data.decisions.at(-1).status, 'cancelled');
  reject = false;
  const foreign = await service.createRequest({ ...workshop, id: 'taller-b' }, '123', 'Otro', details, 'event-a');
  assert.notEqual(String(foreign._id), String(ai.appointment._id));

});

test('Los índices protegen el mensaje de origen y los minutos reservados', () => {
  const indexes = Appointment.schema.indexes();
  assert.ok(indexes.some(([keys, options]) => keys.sourceMessageId && keys.userId && options.unique));
  assert.ok(indexes.some(([keys, options]) => keys.reservationKeys && options.unique && options.sparse));
  assert.equal(new Appointment(data()).reservationKeys, undefined);
});

test('Las solicitudes pendientes quedan excluidas de los recordatorios', async t => {
  t.mock.method(Appointment, 'find', async query => {
    assert.equal(query.status, 'confirmed');
    return [];
  });
  await require('../services/reminder').sendReminders();
});
