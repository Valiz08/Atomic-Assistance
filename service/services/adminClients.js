const User = require('../models/user');
const Appointment = require('../models/appointment');
const Record = require('../models/record');
const Delivery = require('../models/reminderDelivery');
const Billing = require('../models/billingEntry');
const fields = 'id user businessType businessName address contactEmail contactPhone logo accountStatus billing createdAt';
const active = { role: { $ne: 'superroot' }, accountStatus: { $ne: 'deleted' } };
function bad(message) { throw Object.assign(new Error(message), { status: 400 }); }
function day(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
function validate(body) {
  const out = {};
  for (const [key, max] of Object.entries({ businessName: 200, address: 500, contactEmail: 200, contactPhone: 40 })) {
    if (body[key] !== undefined) {
      if (typeof body[key] !== 'string' || body[key].length > max) bad('Revisa el campo ' + key);
      out[key] = body[key].trim();
    }
  }
  if (body.businessType !== undefined) {
    if (!User.schema.path('businessType').enumValues.includes(body.businessType)) bad('Tipo de negocio inválido');
    out.businessType = body.businessType;
  }
  if (body.accountStatus !== undefined) {
    if (!['active', 'suspended'].includes(body.accountStatus)) bad('Estado inválido');
    out.accountStatus = body.accountStatus;
  }
  if (body.logo !== undefined) {
    if (typeof body.logo !== 'string' || body.logo.length > 65000) bad('El logo es demasiado grande');
    if (body.logo) {
      const match = body.logo.match(/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/);
      if (!match) bad('Usa un logo PNG o JPEG');
      const bytes = Buffer.from(match[2], 'base64');
      if (match[1] === 'png' ? bytes.subarray(0,8).toString('hex') !== '89504e470d0a1a0a' : bytes.subarray(0,3).toString('hex') !== 'ffd8ff') bad('Imagen inválida');
    }
    out.logo = body.logo;
  }
  if (body.billing !== undefined) {
    const b = body.billing;
    if (!b || typeof b !== 'object' || Array.isArray(b)) bad('Datos fiscales inválidos');
    out.billing = {};
    for (const key of ['legalName', 'taxId', 'address', 'email', 'plan']) {
      if (typeof b[key] !== 'string' || b[key].length > 500) bad('Revisa los datos fiscales');
      out.billing[key] = b[key].trim();
    }
    if (!Number.isSafeInteger(b.feeCents) || b.feeCents < 0 || b.feeCents > 100000000 || !['monthly', 'yearly'].includes(b.frequency)) bad('Cuota o periodicidad inválida');
    out.billing.feeCents = b.feeCents;
    out.billing.frequency = b.frequency;
  }
  return out;
}
async function statistics(ids, query) {
  let range;
  if (query.from || query.to) {
    if (!day(query.from) || !day(query.to) || query.from > query.to) bad('Selecciona un intervalo de fechas válido');
    range = { $gte: new Date(query.from), $lt: new Date(Date.parse(query.to) + 86400000) };
  }
  const base = { userId: { $in: ids } };
  const [conversations, appointments, reminders, bills] = await Promise.all([
    Record.aggregate([{ $match: { clientId: { $in: ids }, userId: { $ne: 'panel' }, ...(range && { updateDate: range }) } }, { $group: { _id: '$clientId', count: { $sum: 1 } } }]),
    Appointment.aggregate([{ $match: { ...base, ...(range && { date: range }) } }, { $group: { _id: '$userId', count: { $sum: 1 }, cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } } } }]),
    Delivery.aggregate([{ $match: { ...base, status: 'sent', ...(range && { sentAt: range }) } }, { $group: { _id: '$userId', count: { $sum: 1 } } }]),
    Billing.aggregate([{ $match: { clientId: { $in: ids } } }, { $group: { _id: '$clientId', pendingCents: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, '$amountCents', 0] } }, paidCents: { $sum: { $cond: [{ $eq: ['$status', 'paid'] }, '$amountCents', 0] } } } }]),
  ]);
  return Object.fromEntries(ids.map(id => [id, {
    conversations: conversations.find(x => x._id === id)?.count || 0,
    appointments: appointments.find(x => x._id === id)?.count || 0,
    cancelled: appointments.find(x => x._id === id)?.cancelled || 0,
    reminders: reminders.find(x => x._id === id)?.count || 0,
    pendingCents: bills.find(x => x._id === id)?.pendingCents || 0,
    paidCents: bills.find(x => x._id === id)?.paidCents || 0,
  }]));
}
module.exports = { fields, active, validate, statistics, day, bad };
