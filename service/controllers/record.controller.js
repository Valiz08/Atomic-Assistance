const Record = require('../models/record');
const Conversation = require('../models/conversation');
const User = require('../models/user');
const { sendWhatsAppMessage, canSend } = require('../services/whatsapp');

exports.getRecords = async (req, res, next) => {
  const { userId } = req.params;
  try {
    const records = await Record.find({ clientId: userId }).sort({ updateDate: -1 });
    const enriched = await Promise.all(records.map(async (record) => {
      const contact = await Conversation.findOne({ businessId: userId, id: record.userId }).lean();
      const obj = record.toObject();
      obj.clientName = contact?.name || null;
      obj.clientPhone = (contact?.number && contact.number !== '') ? contact.number : (contact?.name || null);
      return obj;
    }));
    res.status(200).json(enriched);
  } catch (error) {
    next(error);
  }
};

exports.getRecord = async (req, res, next) => {
  const { userId, clientId } = req.params;
  try {
    const record = await Record.findOne({ clientId: userId, userId: clientId });
    if (!record) return res.status(404).json({ message: 'Record no encontrado' });
    const contact = await Conversation.findOne({ businessId: userId, id: record.userId }).lean();
    const obj = record.toObject();
    obj.clientName = contact?.name || null;
    obj.clientPhone = (contact?.number && contact.number !== '') ? contact.number : (contact?.name || null);
    res.status(200).json(obj);
  } catch (error) {
    next(error);
  }
};

function notify(req, businessId, contactId) {
  req.app.get('io')?.to(businessId).emit('record_changed', { contactId });
}

exports.setPause = async (req, res) => {
  const userId = req.identity.id;
  const { clientId, paused } = req.body || {};
  if (typeof clientId !== 'string' || !clientId || typeof paused !== 'boolean') return res.sendStatus(400);
  const record = await Record.findOneAndUpdate(
    { clientId: userId, userId: clientId },
    { $set: { aiPaused: paused, humanRequested: false }, $inc: { automationRevision: 1 } },
    { returnDocument: 'after', projection: { aiPaused: 1 } }
  );
  if (!record) return res.sendStatus(404);
  notify(req, userId, clientId);
  return res.json({ paused: record.aiPaused });
};

exports.addMessage = async (req, res) => {
  const userId = req.identity.id;
  const { clientId, message } = req.body || {};
  if (typeof clientId !== 'string' || !clientId || typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ message: 'Selecciona una conversación y escribe un mensaje.' });
  }
  const text = message.trim();
  if (text.length > 4096) return res.status(400).json({ message: 'El mensaje supera los 4096 caracteres.' });
  const key = { clientId: userId, userId: clientId };
  const user = await User.findOne({ id: userId });
  if (!user) return res.sendStatus(404);
  const chat = await Record.findOne(key).select('aiPaused').lean();
  if (!chat) return res.status(404).json({ message: 'La conversación ya no existe.' });
  if (user.ia !== false && !chat.aiPaused) {
    return res.status(409).json({ message: 'Pausa la IA en esta conversación antes de responder.' });
  }
  const local = clientId === 'panel';
  if (!local && !canSend(user)) {
    return res.status(409).json({ message: 'WhatsApp está desconectado. Revisa la configuración del negocio.' });
  }
  let providerId;
  if (!local) {
    try {
      providerId = await sendWhatsAppMessage(user, clientId, text);
    } catch (error) {
      if (error.status) return res.status(error.status).json({ message: error.message });
      const rejected = Boolean(error.response && error.response.status < 500);
      const reason = rejected ? 'WhatsApp ha rechazado el mensaje. Revisa el número y la conexión.'
        : 'No se pudo confirmar el envío. Comprueba WhatsApp antes de repetirlo.';
      return res.status(rejected ? 502 : 504).json({ message: reason });
    }
  }
  try {
    const record = await Record.findOneAndUpdate(key, {
      $push: { messages: { from: 'operator', text, providerId } },
      $set: { updateDate: new Date(), needsAttention: false, humanRequested: false },
    }, { returnDocument: 'after' });
    if (!record) throw new Error('Conversación retirada');
    notify(req, userId, clientId);
    res.json(record);
  } catch (error) {
    if (!providerId) throw error;
    // Meta ya aceptó el mensaje. Evitar que el operador repita el envío por un fallo local.
    res.status(202).json({ warning: 'WhatsApp lo ha aceptado, pero no se pudo actualizar el historial. No lo reenvíes.' });
  }
};
