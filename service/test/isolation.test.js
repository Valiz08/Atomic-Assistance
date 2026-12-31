const { createHmac } = require('node:crypto');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { server, io } = require('../index');
const User = require('../models/user');
const Record = require('../models/record');
const Conversation = require('../models/conversation');
const Appointment = require('../models/appointment');
const Session = mongoose.model('session');

test('Dos restaurantes con el mismo contacto mantienen sesiones, historial y salas independientes', async t => {
  const pass = await bcrypt.hash('prueba', 4);
  const users = ['atomic', 'segunda'].map(id => ({
    id, user: id, pass, businessType: 'restaurante', role: 'user',
  }));
  for (const user of users) await new User(user).validate();
  users.push({ id: 'admin', user: 'admin', pass, role: 'superroot' });
  const sessions = new Map();
  process.env.META_APP_SECRET = 'solo-para-prueba';
  users[0].whatsappPhoneNumberId = '123';
  users[0].whatsappToken = 'test';
  t.mock.method(Session.collection, 'insertOne', async doc => {
    sessions.set(doc._id, doc);
    return { insertedId: doc._id };
  });
  t.mock.method(Session.collection, 'findOne', async filter => {
    const session = sessions.get(filter._id);
    return session?.expiresAt > filter.expiresAt.$gt ? session : null;
  });
  t.mock.method(Session.collection, 'deleteOne', async filter => {
    sessions.delete(filter._id);
    return { deletedCount: 1 };
  });
  t.mock.method(User.collection, 'findOne', async filter =>
    users.find(user => Object.entries(filter).every(([key, value]) => value?.$nin ? !value.$nin.includes(user[key]) : value?.$ne !== undefined ? user[key] !== value.$ne : user[key] === value)) || null
  );
  t.mock.method(Record.collection, 'findOne', async ({ userId, clientId }) => {
    const key = clientId + '/' + userId;
    return { userId, clientId, messages: [{ from: 'user', text: 'Carta de ' + clientId }], ...paused.get(key) };
  });
  t.mock.method(Conversation.collection, 'findOne', async ({ businessId, id }) =>
    ({ number: id, name: 'Contacto de ' + businessId })
  );
  t.mock.method(Appointment.collection, 'findOneAndDelete', async filter => {
    assert.equal(filter.userId, 'atomic');
    return null;
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    io.close();
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  const request = (path, cookie = '', body, method = body ? 'POST' : 'GET') =>
    fetch(base + '/api' + path, {
      method,
      headers: { cookie, 'Content-Type': 'application/json', requesterid: 'admin' },
      body: JSON.stringify(body),
    });

  async function login(username) {
    const res = await request('/login', '', { username, password: 'prueba' });
    assert.equal(res.status, 200);
    const cookie = res.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    const profile = await res.json();
    if (username !== 'admin') assert.equal(profile.businessType, 'restaurante');
    assert.ok(!('pass' in profile || 'password' in profile));
    return cookie.split(';')[0];
  }

  assert.equal((await request('/records/atomic')).status, 401);
  assert.equal((await request('/login', '', { username: { $ne: null }, password: 'prueba' })).status, 400);
  assert.equal((await request('/login', '', { username: 'atomic', password: 'x'.repeat(73) })).status, 400);
  assert.equal((await request('/login', '', { username: 'atomic', password: 'incorrecta' })).status, 401);
  const admin = await login('admin');
  assert.equal((await request('/admin/clients', admin, { username: { $ne: null }, password: 'password-seguro', businessType: 'taller' })).status, 400);
  assert.equal((await request('/admin/clients', admin, { username: 'weak-user', password: 'short', businessType: 'taller' })).status, 400);
  t.mock.method(User.collection, 'insertOne', async doc => {
    users.push(doc);
    return { insertedId: doc._id };
  });
  const register = businessType => request('/admin/clients', admin, {
    username: 'pizzeria', password: 'prueba-segura-2026', businessType, businessName: 'Pizzería Atomic',
  });
  assert.equal((await register('invalido')).status, 400);
  const created = await register('restaurante');
  assert.equal(created.status, 201);
  assert.equal((await created.json()).businessType, 'restaurante');
  assert.equal((await register('restaurante')).status, 409);
  const a = await login('atomic');
  const form = new FormData();
  form.set('userId', 'segunda');
  form.set('archivo', new Blob(['carta ficticia'], { type: 'application/pdf' }), 'carta.pdf');
  const upload = await fetch(base + '/api/uploadFile', { method: 'POST', headers: { cookie: a }, body: form });
  assert.equal(upload.status, 403);
  const event = { entry: [{ changes: [{ value: { metadata: { phone_number_id: '123' } } }] }] };
  assert.equal((await request('/webhook/atomic', '', event)).status, 403);
  const payload = JSON.stringify(event);
  const signature = createHmac('sha256', process.env.META_APP_SECRET).update(payload).digest('hex');
  const webhook = id => fetch(base + '/api/webhook/' + id, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': 'sha256=' + signature },
    body: payload,
  });
  assert.equal((await webhook('atomic')).status, 200);
  assert.equal((await webhook('segunda')).status, 403);
  assert.equal((await request('/whatsapp-config/segunda', a)).status, 403);
  for (const action of ['connect', 'disconnect', 'check']) {
    assert.equal((await request('/whatsapp/segunda/' + action, a, {})).status, 403);
  }
  assert.equal((await request('/whatsapp-config/atomic')).status, 401);
  const ownConfig = await (await request('/whatsapp-config/atomic', a)).json();
  assert.ok(!('token' in ownConfig || 'verifyToken' in ownConfig));
  const restored = await (await request('/session', a)).json();
  assert.equal(restored.id, 'atomic');
  assert.equal(restored.role, 'user');
  assert.ok(!('sessionId' in restored));
  const restaurant = users[0];
  const version = (id, price) => ({ id, status: 'ready', products: [
    { name: 'Carbonara', ingredients: 'bacon', priceCents: price },
  ] });
  restaurant.pdfs = [version('anterior', 1100), version('nueva', 1300)];
  restaurant.activePdfId = 'anterior';
  const Incoming = require('../models/whatsappEvent');
  const inbox = new Map();
  t.mock.method(Incoming.collection, 'updateOne', async (filter, update) => {
    if (update.$setOnInsert && !inbox.has(filter._id)) inbox.set(filter._id, update.$setOnInsert);
    const event = inbox.get(filter._id);
    if (update.$set && event?.state === filter.state) Object.assign(event, update.$set);
    return { matchedCount: 1 };
  });
  t.mock.method(Incoming.collection, 'findOneAndUpdate', async filter => {
    const event = inbox.get(filter._id);
    if (!event || event.state !== filter.state) return null;
    event.state = 'processing';
    return event;
  });
  const waitForInbox = async () => {
    for (let i = 0; i < 100; i++) {
      if ([...inbox.values()].every(row => ['done', 'failed'].includes(row.state))) return;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.fail('Tiempo de espera agotado al procesar el webhook');
  };
  const history = new Map();
  const paused = new Map();
  const chatKey = key => key.clientId + '/' + key.userId;
  const append = (key, update) => {
    if (key.messages?.$elemMatch) {
      const id = key.messages.$elemMatch.providerId;
      for (const [chat, messages] of history) {
        if (!chat.startsWith(key.clientId + '/')) continue;
        const affected = messages.find(m => m.providerId === id && !m.deliveryFailed);
        if (!affected) continue;
        affected.deliveryFailed = true;
        paused.set(chat, { ...paused.get(chat), needsAttention: true });
        return { userId: chat.split('/')[1] };
      }
      return null;
    }
    const chat = chatKey(key);
    const messages = history.get(chat) || [];
    if (update.$set?.needsAttention) paused.set(chat, { ...paused.get(chat), needsAttention: true });
    const previous = { messages: [...messages], ...paused.get(chat) };
    if (update.$inc?.automationRevision) {
      if (!messages.length) return null;
      paused.set(chat, { ...update.$set, automationRevision: (previous.automationRevision || 0) + 1 });
    }
    if (update.$push?.messages) history.set(chat, [...messages, update.$push.messages]);
    return { ...key, ...previous, ...paused.get(chat) };
  };
  t.mock.method(Record.collection, 'findOneAndUpdate', async (key, update) => append(key, update));
  t.mock.method(Record.collection, 'updateOne', async (key, update) => {
    append(key, update);
    return { matchedCount: 1 };
  });
  t.mock.method(Conversation.collection, 'findOneAndUpdate', async () => null);
  const axios = require('axios');
  const outgoing = [];
  let rejected = false;
  t.mock.method(axios, 'post', async (url, body) => {
    assert.match(url, /\/123\/messages$/);
    if (rejected) throw Object.assign(new Error('Meta'), { response: { status: 400 } });
    outgoing.push(body.text.body);
    return { data: { messages: [{ id: 'out-' + outgoing.length }] } };
  });
  const ask = async () => {
    const response = await request('/ask', a, { message: 'Precio de la Carbonara' });
    assert.equal(response.status, 200);
    return (await response.json()).reply;
  };
  const text = (id, from = '34600000000', body = 'Precio de la Carbonara') => ({ id, type: 'text', from, text: { body } });
  const change = messages => ({ value: { metadata: { phone_number_id: '123' }, messages } });
  const deliver = async entries => {
    const body = JSON.stringify({ entry: entries });
    const mac = createHmac('sha256', process.env.META_APP_SECRET).update(body).digest('hex');
    return fetch(base + '/api/webhook/atomic', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': 'sha256=' + mac }, body,
    });
  };
  let serial = 0;
  const whatsapp = async () => {
    const expected = outgoing.length + 1;
    const response = await deliver([{ changes: [change([text('in-' + ++serial)])] }]);
    assert.equal(response.status, 200);
    await waitForInbox();
    await t.test('Panel y WhatsApp coinciden con la versión ' + (restaurant.activePdfId || 'retirada'), async () => {
      assert.equal(outgoing.length, expected);
      assert.equal(outgoing.at(-1), await ask());
    });
    return outgoing.at(-1);
  };
  assert.match(await whatsapp(), /11,00/);
  restaurant.activePdfId = 'nueva';
  assert.match(await whatsapp(), /13,00/);
  assert.equal(history.get(restaurant.id + '/34600000000').length, 4);
  assert.equal(history.get(restaurant.id + '/panel').length, 4);
  restaurant.activePdfId = null;
  assert.doesNotMatch(await whatsapp(), /13,00|11,00/);

  await t.test('Reintentos concurrentes y lotes de mensajes, cambios y entradas', async () => {
    restaurant.activePdfId = 'anterior';
    const count = outgoing.length;
    const batch = [
      { changes: [change([text('a'), text('b'), text('a')]), change([text('c')])] },
      { changes: [change([text('d')])] },
    ];
    const results = await Promise.all([deliver(batch), deliver(batch)]);
    assert.ok(results.every(response => response.status === 200));
    await waitForInbox();
    assert.equal(outgoing.length, count + 4);
    assert.equal((await deliver(batch)).status, 200);
    await waitForInbox();
    assert.equal(outgoing.length, count + 4);
  });

  await t.test('La pausa afecta al chat elegido y se conserva el historial sin respuestas falsas', async () => {
    const pause = paused => request('/record/pause', a, { clientId: '34600000000', paused });
    const manual = () => request('/record/message', a, { clientId: '34600000000', message: 'Te atiendo yo' });
    const total = outgoing.length;
    assert.equal((await manual()).status, 409);
    assert.equal((await pause(true)).status, 200);
    const chat = restaurant.id + '/34600000000';
    const before = history.get(chat).length;
    const res = await deliver([{ changes: [change([text('silencio'), text('activo', '34666666666')])] }]);
    assert.equal(res.status, 200);
    await waitForInbox();
    assert.equal(outgoing.length, total + 1);
    assert.equal(history.get(chat).length, before + 1);
    assert.equal(history.get(restaurant.id + '/34666666666').length, 2);
    rejected = true;
    const refused = await manual();
    assert.equal(refused.status, 502);
    assert.match((await refused.json()).message, /rechaz/);
    assert.equal(history.get(chat).length, before + 1);
    rejected = false;
    assert.equal((await manual()).status, 200);
    assert.equal(history.get(chat).at(-1).from, 'operator');
    assert.ok(history.get(chat).at(-1).providerId);
    assert.equal((await pause(false)).status, 200);
    const count = outgoing.length;
    assert.equal((await deliver([{ changes: [change([text('tras-pausa')])] }])).status, 200);
    await waitForInbox();
    assert.equal(outgoing.length, count + 1);
  });

  await t.test('El fallo de la respuesta automática avisa en el chat del negocio correspondiente', async () => {
    const from = '34655555555';
    const chat = restaurant.id + '/' + from;
    rejected = true;
    try {
      assert.equal((await deliver([{ changes: [change([text('fallo-automatico', from)])] }])).status, 200);
      await waitForInbox();
      assert.equal(paused.get(chat)?.needsAttention, true);
      assert.deepEqual(history.get(chat).map(m => m.from), ['user']);
    } finally {
      rejected = false;
    }
  });

  await t.test('Ante una duda alimentaria se ofrece confirmación humana y se respeta el sí', async () => {
    const before = outgoing.length;
    const human = [text('celiaco', '34611111111', '¿Puedo comer la Carbonara si soy celíaco?'),
      text('acepta', '34611111111', 'Sí, por favor'), text('sigue', '34611111111')];
    assert.equal((await deliver([{ changes: [change(human)] }])).status, 200);
    await waitForInbox();
    assert.equal(outgoing.length, before + 1);
    assert.match(outgoing.at(-1), /trazas/);
    assert.equal(paused.get(restaurant.id + '/34611111111').aiPaused, true);
  });

  await t.test('La aceptación inicial de WhatsApp se distingue del rechazo posterior de entrega', async () => {
    const chat = restaurant.id + '/34600000000';
    const id = history.get(chat).at(-1).providerId;
    const status = { value: { metadata: { phone_number_id: '123' }, statuses: [{ status: 'failed', id }] } };
    const before = outgoing.length;
    assert.equal((await deliver([{ changes: [status] }])).status, 200);
    assert.equal((await deliver([{ changes: [status] }])).status, 200);
    assert.equal(outgoing.length, before);
    assert.equal(history.get(chat).filter(m => m.deliveryFailed).length, 1);
    assert.equal(paused.get(chat).needsAttention, true);
  });

  await t.test('Rechazo de un lote de otro número antes de encolar cualquier mensaje', async () => {
    const previous = inbox.size;
    const wrong = change([text('otra-cuenta')]);
    wrong.value.metadata.phone_number_id = '999';
    assert.equal((await deliver([{ changes: [change([text('permitido')]), wrong] }])).status, 403);
    assert.equal(inbox.size, previous);
    assert.equal((await deliver([{ changes: [change([{ type: 'text', from: '34600000000', text: { body: 'sin id' } }])] }])).status, 400);
    assert.equal(inbox.size, previous);
  });

  await t.test('Un fallo del almacenamiento impide confirmar el webhook y permite el reintento', async () => {
    const before = outgoing.length;
    const payload = [{ changes: [change([text('reconciliar')])] }];
    const method = Incoming.collection.updateOne.mock;
    method.mockImplementationOnce(async () => { throw Object.assign(new Error('Base temporalmente inaccesible'), { status: 503 }); });
    assert.equal((await deliver(payload)).status, 503);
    assert.equal(outgoing.length, before);
    assert.equal((await deliver(payload)).status, 200);
    await waitForInbox();
    assert.equal(outgoing.length, before + 1);
  });

  await t.test('El apagado global sigue siendo prioritario y los mensajes entrantes quedan registrados', async () => {
    const before = outgoing.length;
    const chat = restaurant.id + '/34600000000';
    const previous = history.get(chat).length;
    restaurant.ia = false;
    assert.equal((await deliver([{ changes: [change([text('todos-pausados')])] }])).status, 200);
    await waitForInbox();
    assert.equal(outgoing.length, before);
    assert.equal(history.get(chat).length, previous + 1);
    restaurant.ia = true;
  });

  await t.test('La desconexión y los envíos sin identificador conservan el borrador y no añaden respuestas', async () => {
    const target = '34600000000';
    const chat = restaurant.id + '/' + target;
    const length = history.get(chat).length;
    const manual = () => request('/record/message', a, { clientId: target, message: 'Pendiente de enviar' });
    await request('/record/pause', a, { clientId: target, paused: true });
    const previous = restaurant.whatsappToken;
    restaurant.whatsappToken = '';
    assert.equal((await manual()).status, 409);
    restaurant.whatsappToken = previous;
    axios.post.mock.mockImplementationOnce(async () => ({ status: 200, data: {} }));
    assert.equal((await manual()).status, 504);
    axios.post.mock.mockImplementationOnce(async () => { throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }); });
    assert.equal((await manual()).status, 504);
    assert.equal(history.get(chat).length, length);
    await request('/record/pause', a, { clientId: target, paused: false });
  });

  await t.test('Ante un fallo tras la aceptación de Meta se avisa al operador sin forzar un reenvío', async () => {
    const target = '34600000000';
    const before = outgoing.length;
    await request('/record/pause', a, { clientId: target, paused: true });
    Record.collection.findOneAndUpdate.mock.mockImplementationOnce(async () => { throw new Error('Error local'); });
    const result = await request('/record/message', a, { clientId: target, message: 'En camino' });
    assert.equal(result.status, 202);
    assert.match((await result.json()).warning, /historial/);
    assert.equal(outgoing.length, before + 1);
    await request('/record/pause', a, { clientId: target, paused: false });
  });

  await t.test('WhatsApp Web usa el mismo historial, deduplicación y respuesta manual del panel', async () => {
    const web = require('../services/whatsappWeb');
    const pipeline = require('../services/whatsappInbox');
    const client = new (require('node:events').EventEmitter)();
    const sent = [];
    client.info = { wid: { _serialized: '34999999999@c.us', user: '34999999999' } };
    client.initialize = async () => {};
    client.destroy = async () => {};
    client.getNumberId = async number => ({ _serialized: number + '@c.us' });
    client.sendMessage = async (_, body) => {
      sent.push(body);
      return { id: { _serialized: 'web-shared-' + sent.length } };
    };
    t.mock.method(web, 'buildClient', () => client);
    t.mock.method(pipeline, 'recover', async () => {});
    t.mock.method(User.collection, 'updateOne', async (filter, update) => {
      assert.equal(filter.id, restaurant.id);
      Object.assign(restaurant, update.$set);
      return { matchedCount: 1 };
    });
    Object.assign(restaurant, {
      whatsappProvider: 'web', whatsappWebEnabled: true,
      whatsappWebTestMode: true, whatsappWebTestNumber: '34600000000',
    });
    try {
      await web.start(restaurant, io);
      client.emit('ready');
      for (let i = 0; i < 100 && web.status(restaurant.id).state !== 'ready'; i++) {
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      assert.equal(web.status(restaurant.id).state, 'ready');
      const message = {
        id: { _serialized: 'shared-web-event' }, from: '34600000000@c.us',
        body: 'Precio de la Carbonara', type: 'chat', timestamp: Date.now() / 1000,
      };
      client.emit('message', message);
      const eventId = JSON.stringify([restaurant.id, 'web', restaurant.whatsappWebAccountId, message.id._serialized]);
      for (let i = 0; i < 100 && !inbox.has(eventId); i++) await new Promise(resolve => setTimeout(resolve, 10));
      await waitForInbox();
      assert.equal(sent.length, 1);
      assert.match(sent[0], /11,00/);
      assert.equal(history.get(restaurant.id + '/34600000000').at(-1).providerId, 'web-shared-1');
      client.emit('message', message);
      await new Promise(resolve => setTimeout(resolve, 30));
      await waitForInbox();
      assert.equal(sent.length, 1);
      assert.equal((await deliver([{ changes: [change([text('meta-during-web')])] }])).status, 403);
      await request('/record/pause', a, { clientId: '34600000000', paused: true });
      const result = await request('/record/message', a, { clientId: '34600000000', message: 'Te atiende el taller' });
      assert.equal(result.status, 200);
      assert.equal(sent[1], 'Te atiende el taller');
    } finally {
      await web.stop(restaurant.id);
      delete restaurant.whatsappProvider;
      restaurant.whatsappWebEnabled = false;
    }
  });

  const b = await login('segunda');
  assert.equal((await request('/record/pause', b, { userId: restaurant.id, clientId: '34600000000', paused: true })).status, 403);
  assert.equal((await request('/record/pause', b, { clientId: '34600000000', paused: true })).status, 404);
  assert.equal((await request('/session', a)).status, 200);
  assert.equal((await request('/records/segunda', a)).status, 403);
  assert.equal((await request('/admin/clients', a)).status, 403);
  assert.equal((await request('/toggleIA', a, { userId: 'segunda' })).status, 403);
  assert.equal((await request('/user/segunda/pdf/carta', a)).status, 403);
  assert.equal((await request('/appointments/' + new mongoose.Types.ObjectId(), a, undefined, 'DELETE')).status, 404);
  assert.equal((await request('/record/message', a, { clientId: { $ne: null }, message: 'hola' })).status, 400);

  for (const [business, cookie] of [['atomic', a], ['segunda', b]]) {
    const res = await request('/record/' + business + '/34600000000', cookie);
    assert.equal(res.status, 200);
    const record = await res.json();
    assert.equal(record.clientName, 'Contacto de ' + business);
    assert.equal(record.messages[0].text, 'Carta de ' + business);
  }

  const handshake = cookie => fetch(base + '/socket.io/?EIO=4&transport=polling', { headers: { cookie } });
  const open = await handshake(a);
  const { sid } = JSON.parse((await open.text()).slice(1));
  const socketUrl = base + '/socket.io/?EIO=4&transport=polling&sid=' + sid;
  const send = body => fetch(socketUrl, { method: 'POST', headers: { cookie: a }, body });
  await send('40');
  assert.match(await (await fetch(socketUrl)).text(), /^40/);
  await send('42["join_room","segunda"]');
  assert.equal(io.sockets.adapter.rooms.get('atomic')?.size, 1);
  assert.equal(io.sockets.adapter.rooms.has('segunda'), false);
  assert.equal((await request('/logout', a, {}, 'POST')).status, 204);
  assert.equal(io.sockets.adapter.rooms.has('atomic'), false);
  assert.equal((await request('/session', a)).status, 401);
  assert.equal((await request('/session', b)).status, 200);
  for (const session of sessions.values()) session.expiresAt = new Date(0);
  assert.equal((await request('/session', b)).status, 401);
});
