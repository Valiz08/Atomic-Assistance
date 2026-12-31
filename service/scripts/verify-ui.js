// Read-only browser review. Credentials come from the environment, never from this file.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const puppeteer = require('puppeteer');

(async () => {
  const base = process.env.ATOMIC_UI_URL || 'http://localhost:5173';
  const output = await fs.mkdtemp(path.join(os.tmpdir(), 'atomic-design-'));
  const browser = await puppeteer.launch({ executablePath: process.env.WHATSAPP_WEB_EXECUTABLE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage();
  const errors = [];
  const widths = process.env.ATOMIC_UI_WIDTHS ? process.env.ATOMIC_UI_WIDTHS.split(',').map(Number) : [320, 390, 768, 1440];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) console.error(`HTTP ${response.status()} ${new URL(response.url()).pathname}`);
  });
  let loggedIn = false;
  try {
    for (const width of widths) {
      await page.setViewport({ width, height: 1000 });
      for (const route of ['/', '/login']) {
        await page.goto(base + route, { waitUntil: 'networkidle2' });
        await page.waitForSelector(route === '/' ? 'h1' : '#username');
        for (const theme of ['light', 'dark']) {
          await page.evaluate(t => { localStorage.setItem('atomic-theme', t); document.documentElement.dataset.theme = t; }, theme);
          await page.reload({ waitUntil: 'networkidle2' });
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Overflow: ${route}, ${width}, ${theme}`);
          await page.screenshot({ path: path.join(output, `${route === '/' ? 'landing' : 'login'}-${width}-${theme}.png`), fullPage: true });
        }
      }
    }
    assert(process.env.ATOMIC_UI_USER && process.env.ATOMIC_UI_PASSWORD, 'Provide ATOMIC_UI_USER and ATOMIC_UI_PASSWORD to review authenticated pages.');
    await page.type('#username', process.env.ATOMIC_UI_USER);
    await page.type('#password', process.env.ATOMIC_UI_PASSWORD);
    await page.click('[aria-label="Mostrar contraseña"]');
    assert.equal(await page.$eval('#password', el => el.type), 'text');
    await page.click('[aria-label="Ocultar contraseña"]');
    await page.click('button[type="submit"]');
    await page.waitForFunction(() => location.pathname === '/dashboard');
    loggedIn = true;
    for (const width of widths) {
      await page.setViewport({ width, height: 1000 });
      for (const route of ['/dashboard', '/chat', '/calendar', '/settings']) {
        await page.goto(base + route, { waitUntil: 'networkidle2' });
        await page.waitForSelector('nav[aria-label="Navegación principal"]');
        assert(await page.$eval('nav[aria-label="Navegación principal"]', el => el.getBoundingClientRect().height > 0), `Hidden navigation at ${width}`);
        for (const theme of ['light', 'dark']) {
          await page.evaluate(t => { localStorage.setItem('atomic-theme', t); document.documentElement.dataset.theme = t; }, theme);
          await page.reload({ waitUntil: 'networkidle2' });
          const overflow = await page.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }));
          assert(overflow.content <= overflow.viewport + 1, `Overflow: ${route}, ${width}, ${theme}: ${JSON.stringify(overflow)}`);
          await page.screenshot({ path: path.join(output, `${route.slice(1)}-${width}-${theme}.png`), fullPage: true });
        }
        console.log(`PASS ${route} ${width}px, light/dark, navigation and overflow`);
        // Keep this read-only sweep below the normal authenticated API rate limit.
        await new Promise(resolve => setTimeout(resolve, 10000));
      }
    }
    await page.goto(base + '/dashboard', { waitUntil: 'networkidle2' });
    const account = '[aria-label="Opciones de cuenta"]';
    await page.click(account);
    assert.equal(await page.$eval(account, el => el.getAttribute('aria-expanded')), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await page.$eval(account, el => el.getAttribute('aria-expanded')), 'false');
    assert(await page.$eval(account, el => document.activeElement === el));
    await page.click('nav a[href="/calendar"]');
    await page.waitForFunction(() => location.pathname === '/calendar');
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    assert(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches));
    assert.deepEqual(errors, [], 'Browser runtime errors');
    console.log('PASS login, password visibility, navigation, account Escape/focus, reduced motion, no runtime errors');
  } catch (error) {
    console.error(`Failed at ${new URL(page.url()).pathname}; browser errors: ${JSON.stringify(errors)}`);
    await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }).catch(() => {});
    throw error;
  } finally {
    if (loggedIn) await page.evaluate(() => fetch('/api/logout', { method: 'POST' })).catch(() => {});
    await browser.close();
    console.log(`Screenshots: ${output}`);
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
