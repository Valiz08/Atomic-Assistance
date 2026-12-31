const Appointment = require('../models/appointment');
const { sendWhatsAppMessage } = require('./whatsapp');
const { closureReason, zone } = require('./calendar');
const Record = require('../models/record');

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function localParts(date, timeZone = 'Europe/Madrid') {
  const values = new Intl.DateTimeFormat('sv-SE', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(values.map(p => [p.type, p.value]));
}

function localDate(day, time, timeZone = 'Europe/Madrid') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) fail('Indica una fecha y una hora válidas.');
  const target = new Date(day + 'T' + time + ':00Z');
  if (!Number.isFinite(+target)) fail('Fecha inválida.');
  let date = target;
  for (let i = 0; i < 3; i++) {
    const p = localParts(date, timeZone);
    const represented = new Date(p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':00Z');
    date = new Date(+date + (+target - +represented));
  }
  const p = localParts(date, timeZone);
  if (p.year + '-' + p.month + '-' + p.day !== day || p.hour + ':' + p.minute !== time) fail('Esa hora no existe. Elige otra.');
  return date;
}

function validateAppointment(user, data) {
  const date = new Date(data.date);
  const duration = Number(data.duration ?? 60);
  if (!Number.isFinite(+date) || date <= new Date() || date.getUTCSeconds() || date.getUTCMilliseconds()) fail('Selecciona una fecha futura válida.');
  if (!Number.isInteger(duration) || duration < 15 || duration > 240) fail('La duración debe estar entre 15 y 240 minutos.');
  if (typeof data.clientName !== 'string' || !data.clientName.trim() || typeof data.service !== 'string' || !data.service.trim()) fail('Indica el cliente y el servicio.');
  const workers = user.workers || [];
  if (!workers.length && data.workerId === 'default') data = { ...data, workerId: null };
  const worker = workers.find(w => w.id === data.workerId);
  if (data.workerId && !worker) fail('El mecánico ya no pertenece al taller.');
  if (workers.length && !worker) fail('Asigna un mecánico antes de guardar la cita.');
  const p = localParts(date, zone(user));
  const closed = closureReason(user, p.year + '-' + p.month + '-' + p.day);
  if (closed) fail(closed);
  const weekday = new Date(p.year + '-' + p.month + '-' + p.day + 'T12:00:00Z').getUTCDay();
  const configured = user.businessHours?.length ? user.businessHours : [
    ...[1, 2, 3, 4, 5].map(day => ({ day, enabled: true, open: 8, close: 19 })),
    { day: 6, enabled: true, open: 8, close: 14 },
  ];
  const schedule = configured.find(s => s.day === weekday && s.enabled);
  const minute = Number(p.hour) * 60 + Number(p.minute);
  if (!schedule || minute < schedule.open * 60 || minute + duration > schedule.close * 60) fail('La cita queda fuera del horario del taller.');
  return { date, duration, workerId: worker?.id || null, workerName: worker?.name || null };
}

async function reservationKeys(user, data, excluding) {
  const valid = validateAppointment(user, data);
  const end = new Date(+valid.date + valid.duration * 60000);
  const booked = await Appointment.find({
    userId: user.id, status: 'confirmed', date: { $lt: end },
    ...(excluding && { _id: { $ne: excluding } }),
  }).lean();
  if (booked.some(a => (!a.workerId || !valid.workerId || a.workerId === valid.workerId) &&
      +new Date(a.date) + (a.duration || 60) * 60000 > +valid.date)) fail('Ese horario ya está ocupado.', 409);
  const keys = Array.from({ length: valid.duration }, (_, i) =>
    JSON.stringify([user.id, valid.workerId, +valid.date + i * 60000]));
  return { ...valid, reservationKeys: keys };
}

async function createRequest(user, contactId, name, data, sourceMessageId) {
  if (!sourceMessageId) fail('Falta el identificador del mensaje.');
  const existing = await Appointment.findOne({ userId: user.id, sourceMessageId });
  if (existing) return existing;
  if (user.businessType !== 'clinica' && (typeof data.vehicle !== 'string' || !data.vehicle.trim())) fail('Indica la marca y el modelo del vehículo.');
  const normalize = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  const terms = normalize(data.service).split(/[^a-z0-9]+/).filter(t => t.length > 2);
  const workers = [...(user.workers || [])];
  const score = w => (w.id === data.workerId ? 100 : 0) + terms.filter(t => normalize(w.specialty).includes(t)).length;
  workers.sort((a, b) => score(b) - score(a));
  const candidates = workers.length ? workers : [{ id: null }];
  await Appointment.init();
  for (const worker of candidates) {
    try {
      const valid = await reservationKeys(user, {
        ...data, workerId: worker.id, clientName: name || contactId, date: localDate(data.day, data.time, zone(user)),
      });
      return await Appointment.create({
        ...valid, userId: user.id, clientName: name || contactId, clientPhone: contactId,
        service: data.service.slice(0, 300), vehicle: typeof data.vehicle === 'string' ? data.vehicle.slice(0, 200) : '',
        notes: typeof data.notes === 'string' ? data.notes.slice(0, 1000) : '',
        source: 'whatsapp', sourceMessageId, status: 'confirmed', decidedBy: 'automation', decidedAt: new Date(),
        decisions: [{ status: 'confirmed', by: 'automation', at: new Date() }],
      });
    } catch (error) {
      if (error.code === 11000) {
        const duplicate = await Appointment.findOne({ userId: user.id, sourceMessageId });
        if (duplicate) return duplicate;
      } else if (error.status !== 409) throw error;
    }
  }
  fail('No queda un hueco libre a esa hora. Podemos buscar otra hora.', 409);

}

async function notifyDecision(user, appointment, io) {
  if (appointment.source !== 'whatsapp') return;
  const business = user.businessType === 'clinica' ? 'El centro' : 'El taller';
  const when = new Date(appointment.date).toLocaleString('es-ES', { timeZone: zone(user) });
  const text = appointment.status === 'confirmed'
    ? business + ' ha guardado tu cita para ' + appointment.service + ' el ' + when + '.'
    : business + ' ha cancelado tu cita para ' + when + '. Puedes responder para solicitar otra fecha.';
  try {
    const providerId = await sendWhatsAppMessage(user, appointment.clientPhone, text, { notification: true });
    await Record.updateOne({ clientId: user.id, userId: appointment.clientPhone }, {
      $push: { messages: { from: 'operator', text, providerId } },
      $set: { updateDate: new Date() },
    });
    await Appointment.updateOne({ _id: appointment._id, userId: user.id }, { $set: { notification: 'accepted' } });
    appointment.notification = 'accepted';
  } catch {
    await Appointment.updateOne({ _id: appointment._id, userId: user.id }, { $set: { notification: 'failed' } });
    appointment.notification = 'failed';
  }
  io?.to(user.id).emit('record_changed', { contactId: appointment.clientPhone });
}
module.exports = { localDate, localParts, validateAppointment, reservationKeys, createRequest, notifyDecision, fail };
