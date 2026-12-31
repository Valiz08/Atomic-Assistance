const Record = require('../models/record');
const Incoming = require('../models/whatsappEvent');
const Conversation = require('../models/conversation');
const User = require('../models/user');
const { receiveText, saveReply } = require('./ai');
const { sendWhatsAppMessage, providerFor } = require('./whatsapp');

async function reportFailures(businessId, changes, io) {
  for (const change of changes) {
    for (const status of change.value?.statuses || []) {
      if (status.status !== 'failed' || typeof status.id !== 'string' || !status.id) continue;
      const result = await Record.findOneAndUpdate(
        { clientId: businessId, messages: { $elemMatch: { providerId: status.id, deliveryFailed: { $ne: true } } } },
        { $set: { 'messages.$.deliveryFailed': true, needsAttention: true } },
        { returnDocument: 'after', projection: { userId: 1 } }
      );
      if (result) io?.to(businessId).emit('record_changed', { contactId: result.userId, sendFailed: true });
    }
  }
}

function collectEvents(user, body) {
  const events = new Map();
  for (const entry of body?.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value;
      if (value?.metadata?.phone_number_id !== user.whatsappPhoneNumberId) continue;
      for (const message of value.messages || []) {
        if (message?.type !== 'text') continue;
        const { id, from, text } = message;
        if (typeof id !== 'string' || !id || typeof from !== 'string' || !from ||
            typeof text?.body !== 'string' || !text.body.trim()) continue;
        const contact = value.contacts?.find(c => c.wa_id === from);
        const key = JSON.stringify([user.id, user.whatsappPhoneNumberId, id]);
        events.set(key, {
          _id: key, businessId: user.id, provider: 'meta', phoneId: user.whatsappPhoneNumberId,
          contactId: from, contactName: contact?.profile?.name || from, body: text.body,
        });
      }
    }
  }
  return [...events.values()];
}

async function enqueue(events) {
  for (const event of events) {
    try {
      await Incoming.updateOne({ _id: event._id }, {
        $setOnInsert: { ...event, state: 'pending', receivedAt: new Date() },
      }, { upsert: true });
    } catch (error) {
      // Dos entregas simultáneas pueden intentar insertar el mismo _id.
      if (error.code !== 11000) throw error;
    }
  }
}

async function handle(event, io) {
  const { businessId, phoneId, contactId, contactName, body } = event;
  const provider = event.provider || 'meta';
  const account = provider === 'web' ? { whatsappWebAccountId: phoneId, whatsappWebEnabled: true } : { whatsappPhoneNumberId: phoneId };
  const user = await User.findOne({ accountStatus: { $nin: ['suspended', 'deleted'] }, id: businessId, ...account });
  if (!user || providerFor(user) !== provider || (provider === 'meta' && !user.whatsappToken)) throw new Error('WhatsApp desconectado');
  if (provider === 'web' && !require('./whatsappWeb').permitted(user, contactId)) return;
  await Conversation.findOneAndUpdate(
    { businessId, id: contactId },
    { $set: { number: contactId, name: contactName } },
    { upsert: true }
  );
  const { reply, appointment, pdfId } = await receiveText(user, contactId, body, io, contactName, event._id);
  if (appointment) io?.to(businessId).emit('appointment_created', appointment);
  if (!reply) return;
  const current = await User.findOne({ accountStatus: { $nin: ['suspended', 'deleted'] }, id: businessId, ...account });
  if (!current || providerFor(current) !== provider) throw new Error('El proveedor ha cambiado durante la consulta');
  const providerId = await sendWhatsAppMessage(current, contactId, reply);
  await saveReply(businessId, contactId, reply, pdfId, providerId);
  io?.to(businessId).emit('ia_reply', { to: contactId, message: reply });

}

async function alertOperator(event, io) {
  const key = { userId: event.contactId, clientId: event.businessId };
  await Record.updateOne(key, { $set: { needsAttention: true } });
  io?.to(event.businessId).emit('record_changed', { contactId: event.contactId, sendFailed: true });
}

async function processEvent(id, io) {
  const event = await Incoming.findOneAndUpdate(
    { _id: id, state: 'pending' },
    { $set: { state: 'processing', startedAt: new Date() } },
    { returnDocument: 'after' }
  );
  if (!event) return;
  let state = 'done';
  try {
    await handle(event, io);
  } catch (error) {
    state = 'failed';
    await alertOperator(event, io);
    console.error('WhatsApp: error al procesar el mensaje', error.name);
  }
  // No reenviar automáticamente si se desconoce si Meta aceptó el mensaje.
  await Incoming.updateOne({ _id: id, state: 'processing' }, {
    $set: { state, expiresAt: new Date(Date.now() + 30 * 86400000) },
    $unset: { body: 1, contactName: 1 },
  });
}

// Serializar solo el mismo chat para que los mensajes consecutivos vean la respuesta previa.
const queues = new Map();
const scheduled = new Set();
function schedule(events, io) {
  for (const event of events) {
    if (scheduled.has(event._id)) continue;
    scheduled.add(event._id);
    const key = JSON.stringify([event.businessId, event.contactId]);
    const work = (queues.get(key) || Promise.resolve())
      .then(() => processEvent(event._id, io))
      .catch(error => console.error('WhatsApp: evento pendiente de revisión', error.name))
      .finally(() => {
        scheduled.delete(event._id);
        if (queues.get(key) === work) queues.delete(key);
      });
    queues.set(key, work);
  }
}

async function recover(io) {
  // Volver a recoger las entradas guardadas antes de una interrupción.
  // Si el proceso cae durante el envío, no se puede asumir si llegó a WhatsApp.
  const stale = { state: 'processing', startedAt: { $lt: new Date(Date.now() - 15 * 60000) } };
  const interrupted = await Incoming.find(stale).limit(100).lean();
  for (const event of interrupted) {
    if (scheduled.has(event._id)) continue;
    const changed = await Incoming.updateOne({ _id: event._id, ...stale }, {
      $set: { state: 'failed', expiresAt: new Date(Date.now() + 30 * 86400000) },
      $unset: { body: 1, contactName: 1 },
    });
    if (changed.modifiedCount) await alertOperator(event, io);
  }
  const pending = await Incoming.find({ state: 'pending', $or: [
    { provider: { $ne: 'web' } },
    { provider: 'web', businessId: { $in: require('./whatsappWeb').readyBusinesses() } },
  ] })
    .select('businessId contactId').sort({ receivedAt: 1 }).limit(200).lean();
  schedule(pending, io);
}

module.exports = { reportFailures, collectEvents, enqueue, schedule, recover };
