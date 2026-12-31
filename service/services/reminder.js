const whatsapp = require('./whatsapp');
const Appointment = require('../models/appointment');
const User = require('../models/user');
const Delivery = require('../models/reminderDelivery');
const Record = require('../models/record');
const { localDate, localParts } = require('./appointments');
const { zone } = require('./calendar');

function reminderDueAt(date, timeZone) {
  const p = localParts(new Date(date), timeZone);
  const previous = new Date(p.year + '-' + p.month + '-' + p.day + 'T12:00:00Z');
  previous.setUTCDate(previous.getUTCDate() - 1);
  try { return localDate(previous.toISOString().slice(0, 10), p.hour + ':' + p.minute, timeZone); }
  catch { return localDate(previous.toISOString().slice(0, 10), '09:00', timeZone); }
}
function buildMessage(appt, user) {
  const when = new Date(appt.date).toLocaleString('es-ES', { timeZone: zone(user), dateStyle: 'full', timeStyle: 'short' });
  return 'Hola ' + appt.clientName + '. Te recordamos tu cita en ' + (user.businessName || 'el taller') + ' el ' + when + ' para ' + appt.service + '. Si necesitas cambiarla o cancelarla, responde a este mensaje.';
}
let running = false;
async function sendReminders(io) {
  if (running) return;
  running = true;
  try {
    const now = new Date();
    const upcoming = await Appointment.find({ status: 'confirmed', date: { $gt: now, $lte: new Date(+now + 49 * 3600000) }, reminderSent: { $ne: true }, clientPhone: { $exists: true, $ne: '' } });
    const users = new Map();
    for (const appt of upcoming) {
      try {
        if (!users.has(appt.userId)) users.set(appt.userId, await User.findOne({ accountStatus: { $nin: ['suspended', 'deleted'] }, id: appt.userId }));
        const user = users.get(appt.userId);
        if (!user || !whatsapp.canSend(user)) continue;
        const due = reminderDueAt(appt.date, zone(user));
        if (due > now) continue;
        const key = JSON.stringify([String(appt._id), +new Date(appt.date), appt.clientPhone]);
        const prior = await Delivery.findById(key);
        if (prior) {
          if (prior.status === 'sent') await Appointment.updateOne({ _id: appt._id, date: appt.date, clientPhone: appt.clientPhone }, { $set: { reminderSent: true, reminderState: 'sent', reminderSentAt: prior.sentAt } });
          else if (Date.now() - new Date(prior.createdAt) > 120000) {
            await Delivery.updateOne({ _id: key, status: 'sending' }, { $set: { status: 'uncertain' } });
            await Appointment.updateOne({ _id: appt._id, date: appt.date, clientPhone: appt.clientPhone }, { $set: { reminderState: 'uncertain' } });
          }
          continue;
        }
        const claimed = await Appointment.findOneAndUpdate({ _id: appt._id, status: 'confirmed', updatedAt: appt.updatedAt, reminderSent: { $ne: true } }, { $set: { reminderState: 'sending', reminderAttemptAt: now, reminderDueAt: due } }, { returnDocument: 'after' });
        if (!claimed) continue;
        try { await Delivery.create({ _id: key, userId: user.id, appointmentId: String(appt._id), date: appt.date, phone: appt.clientPhone, status: 'sending' }); }
        catch (error) { if (error.code === 11000) continue; throw error; }
        try {
          let phone = String(appt.clientPhone).replace(/[+\s().-]/g, '');
          if ((user.calendar?.country || 'ES') === 'ES' && /^[6-9]\d{8}$/.test(phone)) phone = '34' + phone;
          const text = buildMessage(appt, user);
          const providerId = await whatsapp.sendWhatsAppMessage(user, phone, text, { notification: true });
          const sentAt = new Date();
          await Delivery.updateOne({ _id: key }, { $set: { status: 'sent', sentAt, providerId } });
          await Appointment.updateOne({ _id: appt._id, date: appt.date, clientPhone: appt.clientPhone }, { $set: { reminderSent: true, reminderState: 'sent', reminderSentAt: sentAt, reminderProviderId: providerId } });
          await Record.updateOne({ clientId: user.id, userId: phone }, { $set: { updateDate: sentAt }, $push: { messages: { from: 'assistant', text, providerId } } }, { upsert: true }).catch(() => console.error('No se pudo guardar el recordatorio en el historial'));
          io?.to(user.id).emit('record_changed', { contactId: phone });
        } catch {
          // Un timeout puede ocurrir después de aceptar el envío. No reenviar a ciegas.
          await Delivery.updateOne({ _id: key, status: 'sending' }, { $set: { status: 'uncertain' } });
          await Appointment.updateOne({ _id: appt._id, date: appt.date, clientPhone: appt.clientPhone }, { $set: { reminderState: 'uncertain' } });
        }
        io?.to(user.id).emit('dashboard_changed');
        io?.to(user.id).emit('appointment_created');
      } catch (error) { console.error('Recordatorio pendiente de revisión', String(appt._id), error.name); }
    }
  } catch (error) { console.error('No se pudieron consultar los recordatorios', error.name); }
  finally { running = false; }
}
module.exports = { sendReminders, reminderDueAt, buildMessage };
