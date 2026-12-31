require('dotenv').config();
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { randomUUID } = require('node:crypto');
const User = require('../models/user');
const Notification = require('../models/businessNotification');
const { capture } = require('../services/businessNotifications');
const { server, io } = require('../index');
const password = randomUUID(); let browser;
(async () => {
 await mongoose.connect(process.env.MONGO_URI, { dbName: 'atomic_notices_verify_' + Date.now() });
 try {
  const pass = await bcrypt.hash(password, 4);
  const a = await User.create({ id: 'a', user: 'a', pass, businessType: 'restaurante', businessName: 'Restaurante de pruebas' });
  const b = await User.create({ id: 'b', user: 'b', pass, businessType: 'restaurante' });
  const w = await User.create({ id: 'w', user: 'w', pass, businessType: 'taller' });
  await Notification.init();
  await capture(a, '123', 'Quiero reservar una mesa para cuatro', 'Ana', 'msg1');
  await capture(a, '123', 'Quiero reservar una mesa para cuatro', 'Ana', 'msg1');
  await capture(a, '123', 'Un pedido para llevar', 'Ana', 'msg2');
  await capture(b, '123', 'Un pedido para llevar', 'Ana', 'msg2');
  await capture(a, 'panel', 'Quiero reservar', 'Test', 'panel');
  await capture(w, '123', 'Quiero reservar', 'Test', 'workshop');
  assert.equal(await Notification.countDocuments({ businessId: 'a' }), 2);
  assert.equal(await Notification.countDocuments({ businessId: 'w' }), 0);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  async function login(username) { const r = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) }); assert.equal(r.status, 200); return r.headers.get('set-cookie').split(';')[0]; }
  const ca = await login('a'), cb = await login('b'), cw = await login('w');
  const get = cookie => fetch(base + '/api/notifications', { headers: { cookie } });
  assert.equal((await get(cw)).status, 403); assert.equal((await get('')).status, 401);
  const data = await (await get(ca)).json(); assert.equal(data.unread, 2);
  assert.equal((await fetch(base + '/api/notifications/' + data.items[0]._id + '/read', { method: 'PATCH', headers: { cookie: cb } })).status, 404);
  browser = await require('puppeteer').launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(base + '/login'); await page.waitForSelector('#username'); await page.type('#username','a'); await page.type('#password',password); await page.click('button[type="submit"]'); await page.waitForSelector('nav');
  await page.waitForFunction(() => document.querySelector('h1')?.textContent === 'Restaurante de pruebas');
  await page.waitForFunction(() => document.querySelector('a[href="/notifications"]')?.textContent.includes('2'));
  await page.click('a[href="/notifications"]'); await page.waitForSelector('li button');
  for (const width of [1440,390]) { await page.setViewport({ width, height: 1000 }); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await page.screenshot({path: require('node:path').join(require('node:os').tmpdir(), `atomic-notices-${width}.png`), fullPage:true}); }
  await page.click('li button'); await page.waitForFunction(() => document.querySelector('main [role="status"]')?.textContent === '1 sin leer');
  await page.reload(); await page.waitForFunction(() => document.querySelector('main [role="status"]')?.textContent === '1 sin leer');
  assert.deepEqual(errors, []);
  console.log('PASS notifications: deduplication, tenant isolation, restaurant-only access, badge, read persistence, business name and mobile/desktop');
 } finally { await browser?.close(); await mongoose.connection.dropDatabase(); io.close(); server.closeAllConnections(); await mongoose.disconnect(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
