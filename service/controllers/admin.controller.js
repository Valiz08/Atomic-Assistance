const bcrypt = require('bcryptjs');
const { randomUUID } = require('node:crypto');
const User = require('../models/user');
const Billing = require('../models/billingEntry');
const { revokeSessions } = require('../services/session');
const { fields, active, validate, statistics, day, bad } = require('../services/adminClients');
const validPassword = p => typeof p === 'string' && p.length >= 12 && Buffer.byteLength(p) <= 72;
const handler = fn => async (req, res, next) => {
  try { await fn(req, res); } catch (e) {
    if (e.status === 400) return res.status(400).json({ message: e.message });
    next(e);
  }
};
exports.getClients = handler(async (req, res) => {
  const clients = await User.find(active).select(fields).lean();
  const stats = await statistics(clients.map(c => c.id), req.query);
  res.json(clients.map(c => ({ ...c, stats: stats[c.id] })));
});
exports.createClient = handler(async (req, res) => {
  const { username, password } = req.body;
  if (typeof username !== 'string' || !username.trim() || username.length > 100 || !validPassword(password)) bad('Usuario obligatorio y contraseña de entre 12 caracteres y 72 bytes.');
  const data = validate(req.body);
  if (!data.businessName || !data.businessType) bad('Indica el nombre y el tipo de negocio');
  if (await User.exists({ user: username.trim() })) return res.status(409).json({ message: 'Ese usuario ya existe' });
  const client = await User.create({ ...data, id: randomUUID(), user: username.trim(), pass: await bcrypt.hash(password, 10), role: 'user', ia: true });
  res.status(201).json(await User.findOne({ id: client.id }).select(fields).lean());
});
exports.updateClient = handler(async (req, res) => {
  const update = validate(req.body);
  if (req.body.password) {
    if (!validPassword(req.body.password)) bad('La contraseña requiere al menos 12 caracteres y un máximo de 72 bytes');
    update.pass = await bcrypt.hash(req.body.password, 10);
  }
  if (update.accountStatus === 'suspended') Object.assign(update, { ia: false, whatsappWebEnabled: false });
  const client = await User.findOneAndUpdate({ ...active, id: req.params.clientId }, { $set: update }, { returnDocument: 'after', runValidators: true }).select(fields);
  if (!client) return res.sendStatus(404);
  if (update.pass || update.accountStatus === 'suspended') await revokeSessions(req, client.id);
  if (update.accountStatus === 'suspended') await require('../services/whatsappWeb').stop(client.id, false);
  res.json(client);
});
exports.deleteClient = handler(async (req, res) => {
  // Logical deletion preserves the payment ledger and prevents orphaned operational data.
  const client = await User.findOneAndUpdate({ ...active, id: req.params.clientId }, { $set: { accountStatus: 'deleted', ia: false, whatsappWebEnabled: false, whatsappProvider: 'disabled', logo: '' } });
  if (!client) return res.sendStatus(404);
  await revokeSessions(req, client.id);
  await require('../services/whatsappWeb').stop(client.id, true);
  res.json({ message: 'Cliente dado de baja' });
});
exports.branding = handler(async (req, res) => {
  const client = await User.findOne({ ...active, id: req.params.clientId, accountStatus: { $nin: ['suspended', 'deleted'] } }).select('businessName logo').lean();
  res.set('Cache-Control', 'no-store');
  if (!client) return res.sendStatus(404);
  res.json({ businessName: client.businessName, logo: client.logo || '' });
});
exports.getBills = handler(async (req, res) => {
  if (!await User.exists({ ...active, id: req.params.clientId })) return res.sendStatus(404);
  res.json(await Billing.find({ clientId: req.params.clientId }).sort({ dueDate: -1 }).lean());
});
exports.createBill = handler(async (req, res) => {
  if (!await User.exists({ ...active, id: req.params.clientId })) return res.sendStatus(404);
  const { reference, amountCents, dueDate } = req.body;
  if (typeof reference !== 'string' || !reference.trim() || reference.length > 150 || !Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > 100000000 || !day(dueDate)) bad('Revisa el concepto, importe y vencimiento');
  res.status(201).json(await Billing.create({ clientId: req.params.clientId, reference: reference.trim(), amountCents, dueDate }));
});
exports.updateBill = handler(async (req, res) => {
  if (!await User.exists({ ...active, id: req.params.clientId })) return res.sendStatus(404);
  if (!['pending', 'paid'].includes(req.body.status) || !/^[a-f0-9]{24}$/.test(req.params.billId)) bad('Estado de pago inválido');
  const bill = await Billing.findOneAndUpdate({ _id: req.params.billId, clientId: req.params.clientId }, { $set: { status: req.body.status, paidAt: req.body.status === 'paid' ? new Date() : null } }, { returnDocument: 'after' });
  if (!bill) return res.sendStatus(404);
  res.json(bill);
});
