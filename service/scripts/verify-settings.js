// Read-only regression: both Vite and the compiled server must render the PDF viewer.
const assert = require('node:assert/strict');
const puppeteer = require('puppeteer');
(async () => {
  assert(process.env.ATOMIC_UI_USER && process.env.ATOMIC_UI_PASSWORD, 'Missing test credentials');
  const browser = await puppeteer.launch({ executablePath: process.env.WHATSAPP_WEB_EXECUTABLE_PATH || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  try {
    for (const base of ['http://localhost:5173', 'http://localhost:3088']) {
      const context = await browser.createBrowserContext();
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      try {
        await page.goto(base + '/login', { waitUntil: 'networkidle2' });
        await page.type('#username', process.env.ATOMIC_UI_USER);
        await page.type('#password', process.env.ATOMIC_UI_PASSWORD);
        await page.click('button[type="submit"]');
        await page.waitForFunction(() => location.pathname === '/dashboard');
        for (const width of [1440, 390]) {
          await page.setViewport({ width, height: 1000 });
          await page.goto(base + '/settings', { waitUntil: 'networkidle2' });
          await page.waitForSelector('nav[aria-label="Navegación principal"]');
          await page.waitForSelector('.react-pdf__Page canvas', { timeout: 20000 });
          assert(await page.$eval('.react-pdf__Page canvas', canvas => canvas.width > 0 && canvas.height > 0));
          assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
          console.log(`PASS settings + PDF canvas: ${base}, ${width}px`);
        }
        assert.deepEqual(errors, []);
      } finally {
        await page.evaluate(() => fetch('/api/logout', { method: 'POST' })).catch(() => {});
        await context.close();
      }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
