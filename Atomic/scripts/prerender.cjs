const fs = require('node:fs/promises');
const path = require('node:path');

(async () => {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', ssr: { noExternal: ['react-router-dom', 'react-router'], resolve: { conditions: ['module-sync', 'node'] } }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const { render } = await vite.ssrLoadModule('/src/prerender.tsx');
    const file = path.resolve(__dirname, '../../service/public/index.html');
    const html = await fs.readFile(file, 'utf8');
    if (!html.includes('<div id="root"></div>')) throw new Error('Falta el contenedor para el prerenderizado.');
    await fs.writeFile(file, html.replace('<div id="root"></div>', () => `<div id="root">${render()}</div>`));
    console.log('Portada prerenderizada para buscadores y navegadores sin JavaScript.');
  } finally { await vite.close(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
