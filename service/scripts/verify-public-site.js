// Isolated HTTP/browser verification. Does not connect to MongoDB or WhatsApp.
const assert = require('node:assert/strict');
const { app, server, io } = require('../index');
const puppeteer = require('puppeteer');
let browser;
let phase = 'HTTP';
(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const root = await fetch(base);
  const html = await root.text();
  assert.match(html, /Tu negocio en marcha/);
  assert.match(html, /lang="es"/);
  assert.match(root.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal((await fetch(base + '/not-a-page')).status, 404);
  const login = await fetch(base + '/login');
  assert.equal(login.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.doesNotMatch(await login.text(), /Tu negocio en marcha/);
  assert.equal((await fetch(base + '/favicon.svg')).status, 200);
  phase = 'inicio de Edge';
  browser = await puppeteer.launch({ executablePath: process.env.WHATSAPP_WEB_EXECUTABLE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, timeout: 10000 });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.evaluateOnNewDocument(() => document.addEventListener('securitypolicyviolation', event => { window.__cspErrors = [...(window.__cspErrors || []), event.violatedDirective]; }));
  phase = 'portada';
  await page.goto(base, { waitUntil: 'networkidle2' });
  await page.waitForSelector('h1');
  assert.equal(await page.$eval('html', element => element.lang), 'es');
  for (const width of [390, 1440]) {
    await page.setViewport({ width, height: 1000 });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Overflow at ${width}px`);
    await page.screenshot({ path: require('node:path').join(require('node:os').tmpdir(), `atomic-landing-${width}.png`), fullPage: true });
  }
  phase = 'acceso';
  await page.click('a[href="/login"]');
  await page.waitForSelector('#username');
  assert.equal(await page.title(), 'Acceder | Atomic Assistance');
  assert.deepEqual(await page.evaluate(() => window.__cspErrors || []), []);
  assert.deepEqual(errors, []);
  console.log('PASS prerender, favicon, privacy headers, real 404, lazy login and CSP in browser');
})().catch(error => { console.error(`${phase}: ${error.message}`); process.exitCode = 1; }).finally(async () => {
  if (browser) await browser.close();
  server.closeAllConnections();
  io.close();
});
