const Notification = require('../models/businessNotification');
function classify(text) {
  const t = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  if (/\b(reserv\w*|mesa para|anular la mesa|cancelar la mesa)\b/.test(t)) return 'reservation';
  if (/\b(pedido\w*|pedir|encargar|para llevar|a domicilio|recoger|me traes|quiero comprar)\b/.test(t)) return 'order';
  return null;
}
async function capture(user, contactId, text, contactName, sourceMessageId, io) {
  if (user.businessType !== 'restaurante' || contactId === 'panel' || !sourceMessageId) return;
  const kind = classify(text); if (!kind) return;
  try {
    await Notification.updateOne({ businessId: user.id, sourceMessageId }, { $setOnInsert: { kind, contactId, contactName: contactName || contactId, text: text.slice(0, 4000), readAt: null } }, { upsert: true });
  } catch (e) { if (e.code !== 11000) throw e; }
  io?.to(user.id).emit('notifications_changed');
}
module.exports = { capture, classify };
