const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const User = require('../models/user');
const web = require('../services/whatsappWeb');
const inbox = require('../services/whatsappInbox');
const transport = require('../services/whatsapp');
const axios = require('axios');
const controller = require('../controllers/whatsapp.controller');

async function waitFor(check) {
  for (let i = 0; i < 100; i++) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('La operación no terminó');
}

test('WhatsApp Web genera QR privado, normaliza contactos, filtra la prueba y usa la bandeja compartida', async t => {
  const user = {
    id: 'web-workshop', whatsappProvider: 'web', whatsappWebEnabled: true,
    whatsappWebTestMode: true, whatsappWebTestNumber: '34600000000',
    whatsappWebSince: new Date(Date.now() - 10000),
  };
  const clients = [];
  const enqueued = [];
  const scheduled = [];
  const sent = [];
  const failures = [];
  t.mock.method(User, 'findOne', async filter => filter.id === user.id ? user : null);
  t.mock.method(User, 'updateOne', async (filter, update) => {
    assert.equal(filter.id, user.id);
    Object.assign(user, update.$set);
    return { matchedCount: 1 };
  });
  t.mock.method(inbox, 'recover', async () => {});
  t.mock.method(inbox, 'enqueue', async events => {
    await new Promise(resolve => setTimeout(resolve, 20));
    enqueued.push(...events);
  });
  t.mock.method(inbox, 'schedule', events => scheduled.push(...events));
  t.mock.method(inbox, 'reportFailures', async (id, changes) => failures.push({ id, changes }));
  t.mock.method(web, 'buildClient', (_, signal) => {
    const client = new EventEmitter();
    client.info = { wid: { _serialized: '34999999999@c.us', user: '34999999999' } };
    client.initialize = async () => {};
    client.destroy = async () => { client.destroyed = true; };
    client.logout = async () => { client.loggedOut = true; };
    client.getContactLidAndPhone = async () => [{ lid: '123456@lid', pn: '34600000000@c.us' }];
    client.getNumberId = async number => ({ _serialized: number + '@c.us' });
    client.sendMessage = async (id, text) => { sent.push({ id, text }); return { id: { _serialized: 'web-out' } }; };
    client.signal = signal;
    clients.push(client);
    return client;
  });
  t.after(() => web.shutdown());
  assert.equal((await web.start(user)).state, 'connecting');
  await web.start(user);
  assert.equal(clients.length, 1);
  const client = clients[0];
  client.emit('qr', 'fixture-qr');
  await waitFor(() => web.status(user.id).state === 'qr');
  assert.match(web.status(user.id).qr, /^data:image\/png;base64,/);
  assert.equal(web.status('other-workshop').qr, null);
  client.emit('authenticated');
  assert.equal(web.status(user.id).qr, null);
  client.emit('ready');
  await waitFor(() => web.status(user.id).state === 'ready');
  assert.equal(user.whatsappWebAccountId, '34999999999@c.us');
  const message = (id, from = '34600000000@c.us', extra = {}) => ({
    id: { _serialized: id }, from, body: 'Cambio de aceite', type: 'chat',
    timestamp: Math.floor(Date.now() / 1000), ...extra,
  });
  client.emit('message', message('a'));
  client.emit('message', message('b', '123456@lid'));
  client.emit('message', message('blocked', '34611111111@c.us'));
  client.emit('message', message('group', '123@g.us'));
  client.emit('message', message('self', undefined, { fromMe: true }));
  client.emit('message', message('attachment', undefined, { hasMedia: true }));
  client.emit('message', message('history', undefined, { timestamp: 1 }));
  await waitFor(() => scheduled.length === 2);
  assert.equal(enqueued.length, 2);
  assert.equal(enqueued[1].contactId, '34600000000');
  assert.equal(enqueued[0].provider, 'web');
  assert.equal(enqueued[0].phoneId, user.whatsappWebAccountId);
  assert.notEqual(enqueued[0]._id, enqueued[1]._id);
  assert.equal(transport.canSend(user), true);
  assert.equal(await transport.sendWhatsAppMessage(user, '34600000000', 'Pendiente del taller'), 'web-out');
  assert.equal(sent.length, 1);
  await assert.rejects(transport.sendWhatsAppMessage(user, '34611111111', 'Fuera de prueba'), /autorizado/);
  client.emit('message_ack', { id: { _serialized: 'web-out' } }, -1);
  await waitFor(() => failures.length === 1);
  assert.equal(failures[0].id, user.id);
  user.whatsappProvider = 'meta';
  await assert.rejects(web.send(user, '34600000000', 'Cambio de proveedor'), /desconectado/);
  await web.stop(user.id);
  assert.equal(client.destroyed, true);
  assert.equal(client.signal.aborted, true);
  assert.equal(web.status(user.id).state, 'disconnected');
  client.emit('qr', 'stale-qr');
  assert.equal(web.status(user.id).qr, null);
});

test('El proveedor Meta mantiene compatibilidad y admite plantilla de avisos y versión configurable', async t => {
  const user = { id: 'legacy', whatsappPhoneNumberId: '123', whatsappToken: 'fixture' };
  const requests = [];
  t.mock.method(axios, 'post', async (url, body) => {
    requests.push({ url, body });
    return { data: { messages: [{ id: 'meta-id' }] } };
  });
  const old = process.env.META_GRAPH_VERSION;
  process.env.META_GRAPH_VERSION = 'v27.0';
  t.after(() => { if (old === undefined) delete process.env.META_GRAPH_VERSION; else process.env.META_GRAPH_VERSION = old; });
  assert.equal(transport.providerFor(user), 'meta');
  assert.equal(transport.providerFor({}), 'web');
  assert.equal(await transport.sendWhatsAppMessage(user, '34600000000', 'Hola'), 'meta-id');
  assert.match(requests[0].url, /\/v27\.0\/123\/messages$/);
  assert.equal(requests[0].body.type, 'text');
  user.whatsappNotificationTemplate = 'aviso_taller';
  user.whatsappTemplateLanguage = 'es';
  await transport.sendWhatsAppMessage(user, '34600000000', 'Cita aceptada', { notification: true });
  assert.equal(requests[1].body.template.name, 'aviso_taller');
  assert.equal(requests[1].body.template.components[0].parameters[0].text, 'Cita aceptada');
  user.whatsappProvider = 'disabled';
  await assert.rejects(transport.sendWhatsAppMessage(user, '34600000000', 'Hola'), /configurar/);
  assert.equal(requests.length, 2);
});

test('Guardar datos de Meta conserva secretos vacíos y cambiar de proveedor detiene WhatsApp Web', async t => {
  const user = {
    id: 'taller-config', whatsappProvider: 'web', whatsappWebEnabled: true,
    whatsappToken: 'saved-token', whatsappVerifyToken: 'saved-verify',
  };
  const stops = [];
  t.mock.method(User, 'findOne', async () => user);
  t.mock.method(User, 'updateOne', async (filter, update) => {
    assert.equal(filter.id, user.id);
    Object.assign(user, update.$set);
  });
  t.mock.method(web, 'stop', async id => stops.push(id));
  const req = {
    identity: { id: user.id }, params: { userId: 'ignored' }, body: {},
    protocol: 'http', get: () => 'localhost:3088',
  };
  const res = {
    code: 200, status(code) { this.code = code; return this; },
    set() {}, sendStatus(code) { this.code = code; }, json(data) { this.data = data; },
  };
  req.body = { provider: 'meta', phoneNumberId: '123', token: '', verifyToken: '' };
  await controller.saveConfig(req, res);
  assert.equal(user.whatsappToken, 'saved-token');
  assert.equal(user.whatsappVerifyToken, 'saved-verify');
  assert.equal(user.whatsappWebEnabled, false);
  assert.deepEqual(stops, [user.id]);
  await controller.getConfig(req, res);
  assert.equal(res.data.hasToken, true);
  assert.equal(res.data.hasVerifyToken, true);
  assert.ok(!JSON.stringify(res.data).includes('saved-token'));
  assert.ok(!JSON.stringify(res.data).includes('saved-verify'));
  assert.match(res.data.webhookUrl, /taller-config$/);
  req.body = { provider: 'web', testNumber: 'invalid' };
  await controller.saveConfig(req, res);
  assert.equal(res.code, 400);
});

test('Arrancar durante una desconexión espera el cierre de la sesión anterior', async t => {
  const user = { id: 'restart', whatsappProvider: 'web' };
  const clients = [];
  let release;
  t.mock.method(web, 'buildClient', (_, signal) => {
    const client = new EventEmitter();
    client.initialize = async () => {};
    client.destroy = () => clients.length === 1 ? new Promise(resolve => { release = resolve; }) : Promise.resolve();
    client.signal = signal;
    clients.push(client);
    return client;
  });
  await web.start(user);
  const stopping = web.stop(user.id);
  const starting = web.start(user);
  await waitFor(() => !!release);
  assert.equal(clients.length, 1);
  release();
  await stopping;
  await starting;
  assert.equal(clients.length, 2);
  assert.equal(clients[0].signal.aborted, true);
  await web.stop(user.id);
});
