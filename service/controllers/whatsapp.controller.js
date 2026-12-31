const User = require('../models/user');
const inbox = require('../services/whatsappInbox');
const web = require('../services/whatsappWeb');
const { providerFor, graphVersion, checkMeta } = require('../services/whatsapp');
const { createHmac, timingSafeEqual } = require('node:crypto');

// GET /api/webhook/:userId — verificación de Meta
exports.verifyWebhook = async (req, res) => {
  const { userId } = req.params;
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  try {
    const user = await User.findOne({ accountStatus: { $nin: ['suspended', 'deleted'] }, id: userId });
    if (!user) return res.sendStatus(404);
    if (mode === 'subscribe' && token && token === user.whatsappVerifyToken) {
      return res.status(200).send(challenge);
    }
    res.sendStatus(403);
  } catch (error) {
    res.sendStatus(500);
  }
};

// POST /api/webhook/:userId — recibe mensajes de WhatsApp
exports.receiveMessage = async (req, res) => {
  const { userId } = req.params;
  const secret = process.env.META_APP_SECRET;
  const signature = req.get('x-hub-signature-256');
  if (!secret) return res.sendStatus(503);
  if (!req.rawBody || !/^sha256=[a-f0-9]{64}$/.test(signature)) return res.sendStatus(403);
  const expected = createHmac('sha256', secret).update(req.rawBody).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature.slice(7), 'hex'))) return res.sendStatus(403);

  const user = await User.findOne({ accountStatus: { $nin: ['suspended', 'deleted'] }, id: userId });
  if (!user?.whatsappToken || !user.whatsappPhoneNumberId || providerFor(user) !== 'meta') return res.sendStatus(403);
  const entries = req.body?.entry;
  if (!Array.isArray(entries) || !entries.length) return res.sendStatus(400);
  if (entries.some(entry => !Array.isArray(entry?.changes))) return res.sendStatus(400);
  const changes = entries.flatMap(entry => entry.changes);
  if (!changes.length) return res.sendStatus(400);
  for (const change of changes) {
    const phoneNumberId = change?.value?.metadata?.phone_number_id;
    if (typeof phoneNumberId !== 'string' || !phoneNumberId) return res.sendStatus(400);
    if (phoneNumberId !== user.whatsappPhoneNumberId) return res.sendStatus(403);
    const { messages = [], statuses = [] } = change.value;
    if (!Array.isArray(messages) || !Array.isArray(statuses)) return res.sendStatus(400);
    if (messages.some(message => message?.type === 'text' && (typeof message.id !== 'string' || !message.id))) {
      return res.status(400).json({ message: 'Falta el identificador de un mensaje.' });
    }
  }
  const events = inbox.collectEvents(user, req.body);
  const io = req.app.get('io');
  await inbox.enqueue(events);
  await inbox.reportFailures(userId, changes, io);
  res.sendStatus(200);
  inbox.schedule(events, io);
};

// Configuración y sesiones del negocio autenticado.
exports.getConfig = async (req, res) => {
  const user = await User.findOne({ accountStatus: { $nin: ['suspended', 'deleted'] }, id: req.identity.id });
  if (!user) return res.sendStatus(404);
  res.set('Cache-Control', 'private, no-store');
  const publicBase = (process.env.PUBLIC_BASE_URL || '').replace(/\/$/, '');
  res.json({
    provider: providerFor(user),
    phoneNumberId: user.whatsappPhoneNumberId || '',
    hasToken: !!user.whatsappToken,
    hasVerifyToken: !!user.whatsappVerifyToken,
    appSecretConfigured: !!process.env.META_APP_SECRET,
    graphVersion: graphVersion(),
    webhookUrl: (publicBase || req.protocol + '://' + req.get('host')) + '/api/webhook/' + encodeURIComponent(user.id),
    publicUrlConfigured: !!publicBase,
    metaStatus: user.whatsappMetaStatus || 'unchecked',
    metaCheckedAt: user.whatsappMetaCheckedAt || null,
    notificationTemplate: user.whatsappNotificationTemplate || '',
    templateLanguage: user.whatsappTemplateLanguage || 'es',
    webEnabled: user.whatsappWebEnabled === true,
    testMode: user.whatsappWebTestMode !== false,
    testNumber: user.whatsappWebTestNumber || '',
    web: web.status(user.id),
  });
};

exports.saveConfig = async (req, res) => {
  const user = await User.findOne({ accountStatus: { $nin: ['suspended', 'deleted'] }, id: req.identity.id });
  if (!user) return res.sendStatus(404);
  const body = req.body || {};
  const provider = body.provider || providerFor(user);
  if (!['web', 'meta', 'disabled'].includes(provider)) return res.sendStatus(400);
  const fields = ['phoneNumberId', 'token', 'verifyToken', 'testNumber', 'notificationTemplate', 'templateLanguage'];
  if (fields.some(field => body[field] !== undefined && (typeof body[field] !== 'string' || body[field].length > 8192))) {
    return res.status(400).json({ message: 'Revisa los campos de conexión.' });
  }
  if (body.testMode !== undefined && typeof body.testMode !== 'boolean') return res.sendStatus(400);
  if (body.phoneNumberId && !/^\d{1,30}$/.test(body.phoneNumberId.trim())) {
    return res.status(400).json({ message: 'El identificador de número de Meta debe contener solo dígitos.' });
  }
  const testNumber = body.testNumber ? web.phoneNumber(body.testNumber) : '';
  if (body.testNumber && !testNumber) return res.status(400).json({ message: 'Introduce el número de prueba con prefijo internacional.' });
  if (body.notificationTemplate && !/^[a-z0-9_]{1,512}$/.test(body.notificationTemplate)) return res.sendStatus(400);
  if (body.templateLanguage && !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(body.templateLanguage)) return res.sendStatus(400);
  const changes = { whatsappProvider: provider };
  const names = {
    phoneNumberId: 'whatsappPhoneNumberId', notificationTemplate: 'whatsappNotificationTemplate',
    templateLanguage: 'whatsappTemplateLanguage', testMode: 'whatsappWebTestMode',
  };
  for (const [input, stored] of Object.entries(names)) if (body[input] !== undefined) changes[stored] = body[input];
  if (body.testNumber !== undefined) changes.whatsappWebTestNumber = testNumber;
  if (body.token?.trim()) changes.whatsappToken = body.token.trim();
  if (body.verifyToken?.trim()) changes.whatsappVerifyToken = body.verifyToken.trim();
  if (body.token || body.phoneNumberId !== undefined && body.phoneNumberId !== user.whatsappPhoneNumberId) {
    changes.whatsappMetaStatus = 'unchecked';
    changes.whatsappMetaCheckedAt = null;
  }
  if (provider !== 'web') changes.whatsappWebEnabled = false;
  await User.updateOne({ id: user.id }, { $set: changes });
  if (provider !== 'web') await web.stop(user.id);
  res.json({ message: 'Configuración guardada.' });
};

exports.connectWeb = async (req, res) => {
  const user = await User.findOne({ accountStatus: { $nin: ['suspended', 'deleted'] }, id: req.identity.id });
  if (!user) return res.sendStatus(404);
  if (providerFor(user) !== 'web') return res.status(409).json({ message: 'Selecciona WhatsApp Web y guarda la configuración.' });
  if (user.whatsappWebTestMode !== false && !web.phoneNumber(user.whatsappWebTestNumber)) {
    return res.status(400).json({ message: 'Guarda primero el número autorizado para la prueba.' });
  }
  const since = user.whatsappWebEnabled && user.whatsappWebSince ? user.whatsappWebSince : new Date();
  await User.updateOne({ id: user.id }, { $set: {
    whatsappProvider: 'web', whatsappWebEnabled: true, whatsappWebSince: since,
  } });
  user.whatsappWebEnabled = true;
  user.whatsappProvider = 'web';
  user.whatsappWebSince = since;
  res.status(202).json(await web.start(user, req.app.get('io')));
};

exports.disconnect = async (req, res) => {
  const user = await User.findOne({ accountStatus: { $nin: ['suspended', 'deleted'] }, id: req.identity.id });
  if (!user) return res.sendStatus(404);
  const changes = providerFor(user) === 'web' ? { whatsappWebEnabled: false } : { whatsappProvider: 'disabled' };
  await User.updateOne({ id: user.id }, { $set: changes });
  await web.stop(user.id, req.body?.logout === true);
  res.json({ message: req.body?.logout ? 'Sesión local eliminada.' : 'Conexión detenida.' });
};

exports.checkConnection = async (req, res) => {
  const user = await User.findOne({ accountStatus: { $nin: ['suspended', 'deleted'] }, id: req.identity.id });
  if (!user) return res.sendStatus(404);
  if (providerFor(user) !== 'meta') return res.status(409).json({ message: 'Selecciona Meta para comprobar sus credenciales.' });
  try {
    await checkMeta(user);
    await User.updateOne({ id: user.id }, { $set: { whatsappMetaStatus: 'verified', whatsappMetaCheckedAt: new Date() } });
    res.json({ message: 'Meta ha validado el identificador de número y el token.' });
  } catch (error) {
    await User.updateOne({ id: user.id }, { $set: { whatsappMetaStatus: 'error', whatsappMetaCheckedAt: new Date() } });
    res.status(error.status === 400 ? 400 : 502).json({
      message: error.status === 400 ? error.message : 'Meta no ha validado la conexión. Revisa las credenciales y los permisos del número.',
    });
  }
};
