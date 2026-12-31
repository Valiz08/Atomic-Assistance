const fs = require('node:fs/promises');
const path = require('node:path');
const { publicOrigin } = require('./httpSecurity');
const privateRoutes = ['/login', '/dashboard', '/chat', '/calendar', '/settings', '/admin', '/notifications'];
const escape = value => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

function installSite(app, directory) {
  const origin = publicOrigin();
  app.get('/robots.txt', (req, res) => {
    res.type('text/plain').send(origin
      ? `User-agent: *\nAllow: /\nDisallow: /api/\n${privateRoutes.map(route => `Disallow: ${route}`).join('\n')}\nSitemap: ${origin}/sitemap.xml\n`
      : 'User-agent: *\nDisallow: /\n');
  });
  app.get('/sitemap.xml', (req, res) => {
    if (!origin) return res.status(503).type('text/plain').send('Dominio público pendiente de configuración.');
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${escape(origin)}/</loc></url></urlset>`);
  });
  app.get(['/', ...privateRoutes], async (req, res, next) => {
    try {
      let html = await fs.readFile(path.join(directory, 'index.html'), 'utf8');
      const indexable = req.path === '/' && !!origin;
      res.set('Cache-Control', 'no-cache');
      if (!indexable) {
        res.set('X-Robots-Tag', 'noindex, nofollow');
        html = html.replace('content="index, follow"', 'content="noindex, nofollow"');
      }
      if (req.path !== '/') {
        // The prerendered marketing page must never appear under private URLs.
        html = html.replace(/<div id="root">[\s\S]*<\/div>\s*<\/body>/, '<div id="root"></div></body>');
        html = html.replace(/<title>.*?<\/title>/, '<title>Acceso privado | Atomic Assistance</title>');
        html = html.replace(/\s*<meta property="og:[^"]+"[^>]*>/g, '');
        html = html.replace(/<meta name="description"[^>]*>/, '<meta name="description" content="Acceso privado al panel de Atomic Assistance." />');
      } else if (origin) {
        html = html.replace('</head>', `<link rel="canonical" href="${escape(origin)}/" /><meta property="og:url" content="${escape(origin)}/" /><meta property="og:image" content="${escape(origin)}/icon-192.png" /><meta property="og:image:alt" content="Atomic Assistance" /></head>`);
      }
      res.type('html').send(html);
    } catch (error) { next(error); }
  });
}
module.exports = { installSite };
