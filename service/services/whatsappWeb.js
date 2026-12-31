const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const User = require('../models/user');
const sessions = new Map();

function phoneNumber(value) {
  const number = String(value || '').replace(/@c\.us$/, '').replace(/[+\s().-]/g, '');
  return /^\d{6,20}$/.test(number) ? number : null;
}

function permitted(user, contactId) {
  return user.whatsappWebTestMode === false || phoneNumber(user.whatsappWebTestNumber) === contactId;
}

function status(businessId) {
  const entry = sessions.get(businessId);
  if (!entry) return { state: 'disconnected', qr: null, error: '', number: '' };
  return {
    state: entry.state,
    qr: entry.qrExpires > Date.now() ? entry.qr : null,
    error: entry.error || '',
    number: entry.number || '',
  };
}

function buildClient(user, signal) {
  const { Client, LocalAuth } = require('whatsapp-web.js');
  const dataPath = path.resolve(process.env.WHATSAPP_WEB_DATA_PATH || path.join(__dirname, '../.wwebjs_auth'));
  const clientId = Buffer.from(user.id).toString('base64url');
  const candidates = [
    process.env.WHATSAPP_WEB_EXECUTABLE_PATH,
    process.platform === 'win32' && 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    process.platform === 'win32' && 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  const executablePath = candidates.find(candidate => fs.existsSync(candidate));
  if (process.env.WHATSAPP_WEB_EXECUTABLE_PATH && !fs.existsSync(process.env.WHATSAPP_WEB_EXECUTABLE_PATH)) throw new Error('No se encuentra el navegador configurado.');
  return new Client({
    authStrategy: new LocalAuth({ clientId, dataPath }),
    puppeteer: { headless: true, signal, ...(executablePath && { executablePath }) },
    webVersionCache: { type: 'local', path: path.join(dataPath, 'cache') },
    authTimeoutMs: 60000,
    qrMaxRetries: 5,
    takeoverOnConflict: false,
  });
}

function update(entry, changes) {
  if (entry.closed) return;
  Object.assign(entry, changes);
  entry.io?.to(entry.businessId).emit('whatsapp_status', { state: entry.state });
}

async function flush(entry) {
  if (entry.flushing || entry.closed || !entry.pending.size) return;
  entry.flushing = true;
  clearTimeout(entry.retry);
  entry.retry = null;
  try {
    const inbox = require('./whatsappInbox');
    const events = [...entry.pending.values()];
    await inbox.enqueue(events);
    events.forEach(event => entry.pending.delete(event._id));
    inbox.schedule(events, entry.io);
    update(entry, { error: '' });
  } catch {
    update(entry, { error: 'Hay mensajes pendientes de guardar. Se volverá a intentar.' });
    entry.retry = setTimeout(() => { entry.retry = null; void flush(entry); }, 5000);
    entry.retry.unref();
  } finally {
    entry.flushing = false;
    if (!entry.closed && entry.pending.size && !entry.retry) void flush(entry);
  }
}

async function receive(entry, message) {
  if (entry.closed || entry.state !== 'ready' || message.fromMe || message.type !== 'chat' ||
      message.hasMedia || !message.body?.trim() || !message.id?._serialized ||
      !/^\d+@(c\.us|lid)$/.test(message.from)) return;
  const user = await User.findOne({ accountStatus: { $nin: ['suspended', 'deleted'] }, id: entry.businessId });
  if (!user || user.whatsappProvider !== 'web' || !user.whatsappWebEnabled ||
      user.whatsappWebAccountId !== entry.accountId) return;
  if (user.whatsappWebSince && message.timestamp * 1000 < +user.whatsappWebSince) return;
  let from = message.from;
  if (from.endsWith('@lid')) {
    const mappings = await entry.client.getContactLidAndPhone([from]);
    from = mappings.find(item => item.lid === from)?.pn || '';
  }
  const contactId = phoneNumber(from);
  if (!contactId || !permitted(user, contactId)) return;
  const event = {
    _id: JSON.stringify([user.id, 'web', entry.accountId, message.id._serialized]),
    businessId: user.id, provider: 'web', phoneId: entry.accountId,
    contactId, contactName: message._data?.notifyName || contactId, body: message.body,
  };
  entry.pending.set(event._id, event);
  await flush(entry);
}

async function start(user, io) {
  const previous = sessions.get(user.id);
  if (previous && !previous.closed && ['connecting', 'authenticated', 'qr', 'ready'].includes(previous.state)) return status(user.id);
  if (previous) await stop(user.id);
  const entry = {
    businessId: user.id, io, abort: new AbortController(), state: 'connecting', qr: null, error: '', closed: false,
    pending: new Map(), number: '', qrExpires: 0,
  };
  sessions.set(user.id, entry);
  try {
    entry.client = module.exports.buildClient(user, entry.abort.signal);
    entry.client.on('qr', qr => {
      const currentQr = entry.qrValue = qr;
      QRCode.toDataURL(qr, { width: 280, margin: 2 }).then(data => {
        if (entry.qrValue === currentQr) update(entry, { state: 'qr', qr: data, qrExpires: Date.now() + 55000 });
      }).catch(() => update(entry, { error: 'No se pudo generar el QR.' }));
    });
    entry.client.on('authenticated', () => update(entry, { state: 'authenticated', qr: null }));
    entry.client.on('ready', () => {
      void (async () => {
        const accountId = entry.client.info?.wid?._serialized;
        if (!accountId) throw new Error('Cuenta desconocida');
        const result = await User.updateOne(
          { id: user.id, whatsappProvider: 'web', whatsappWebEnabled: true },
          { $set: { whatsappWebAccountId: accountId } }
        );
        if (entry.closed) return;
        if (!result.matchedCount) return stop(user.id);
        entry.accountId = accountId;
        update(entry, { state: 'ready', qr: null, error: '', number: entry.client.info.wid.user });
        await require('./whatsappInbox').recover(io);
      })().catch(() => update(entry, { state: 'error', qr: null, error: 'No se pudo activar la sesión. Vuelve a conectar.' }));
    });
    entry.client.on('auth_failure', () => update(entry, {
      state: 'error', qr: null, error: 'La sesión ya no es válida. Desvincula y vuelve a escanear el QR.',
    }));
    entry.client.on('disconnected', () => update(entry, {
      state: 'disconnected', qr: null, error: 'La sesión se ha desconectado. Pulsa Conectar para recuperarla.',
    }));
    entry.client.on('message', message => {
      void receive(entry, message).catch(() => update(entry, { error: 'No se pudo leer un mensaje de WhatsApp.' }));
    });
    entry.client.on('message_ack', (message, ack) => {
      if (ack !== -1 || !message.id?._serialized) return;
      void require('./whatsappInbox').reportFailures(user.id, [{
        value: { statuses: [{ status: 'failed', id: message.id._serialized }] },
      }], io).catch(() => update(entry, { error: 'No se pudo registrar un fallo de envío.' }));
    });
    entry.initializing = entry.client.initialize().then(async () => {
      if (entry.closed) await entry.client.destroy().catch(() => {});
    }).catch(() => update(entry, {
      state: 'error', qr: null, error: 'No se pudo iniciar WhatsApp Web. Comprueba el navegador y la conexión.',
    }));
  } catch {
    update(entry, { state: 'error', error: 'No se pudo iniciar el navegador. Revisa WHATSAPP_WEB_EXECUTABLE_PATH.' });
  }
  return status(user.id);
}

async function removeLocalSession(businessId) {
  const root = path.resolve(process.env.WHATSAPP_WEB_DATA_PATH || path.join(__dirname, '../.wwebjs_auth'));
  const directory = path.resolve(root, 'session-' + Buffer.from(businessId).toString('base64url'));
  if (path.dirname(directory) !== root) throw new Error('Ruta de sesión inválida.');
  await fs.promises.rm(directory, { recursive: true, force: true, maxRetries: 4 });
}

async function stop(businessId, logout = false) {
  const entry = sessions.get(businessId);
  if (!entry) {
    if (logout) await removeLocalSession(businessId);
    return;
  }
  if (entry.stopping) {
    await entry.stopping;
    if (logout) await removeLocalSession(businessId);
    return;
  }
  const wasReady = entry.state === 'ready';
  entry.closed = true;
  entry.state = 'disconnected';
  entry.qr = null;
  clearTimeout(entry.retry);
  entry.stopping = (async () => {
    try {
      if (logout && wasReady) await entry.client.logout().catch(() => {});
    } finally {
      entry.abort.abort();
      await entry.client?.destroy().catch(() => {});
      await entry.initializing;
      if (logout) await removeLocalSession(businessId);
      if (sessions.get(businessId) === entry) sessions.delete(businessId);
      entry.io?.to(businessId).emit('whatsapp_status', { state: 'disconnected' });
    }
  })();
  await entry.stopping;
}

async function send(user, to, text) {
  const current = await User.findOne({ accountStatus: { $nin: ['suspended', 'deleted'] }, id: user.id });
  if (!current || current.whatsappProvider !== 'web' || !current.whatsappWebEnabled) {
    throw Object.assign(new Error('WhatsApp Web está desconectado.'), { status: 409 });
  }
  user = current;
  const entry = sessions.get(user.id);
  const number = phoneNumber(to);
  if (!user.whatsappWebEnabled || !entry || entry.state !== 'ready' || entry.closed || entry.accountId !== user.whatsappWebAccountId) {
    throw Object.assign(new Error('WhatsApp Web está desconectado.'), { status: 409 });
  }
  if (!number || !permitted(user, number)) throw Object.assign(new Error('El destinatario no está autorizado en el modo de prueba.'), { status: 400 });
  const attempt = (async () => {
    const destination = await entry.client.getNumberId(number);
    if (!destination?._serialized) throw Object.assign(new Error('El número no está registrado en WhatsApp.'), { status: 400 });
    const result = await entry.client.sendMessage(destination._serialized, text);
    if (!result?.id?._serialized) throw new Error('No se pudo confirmar el envío de WhatsApp Web.');
    return result.id._serialized;
  })();
  let timer;
  try {
    return await Promise.race([
      attempt,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(
          new Error('No se pudo confirmar el envío. Comprueba WhatsApp antes de repetirlo.'),
          { status: 504 }
        )), 15000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function restore(io) {
  const users = await User.find({ accountStatus: { $nin: ['suspended', 'deleted'] }, whatsappProvider: 'web', whatsappWebEnabled: true });
  for (const user of users) await start(user, io);
}

function readyBusinesses() {
  return [...sessions.values()].filter(entry => entry.state === 'ready' && !entry.closed).map(entry => entry.businessId);
}

async function shutdown() {
  await Promise.all([...sessions.keys()].map(id => stop(id)));
}

module.exports = { buildClient, start, stop, send, status, restore, shutdown, readyBusinesses, phoneNumber, permitted };
