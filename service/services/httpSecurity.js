const MUTATIONS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function publicOrigin() {
  if (!process.env.PUBLIC_BASE_URL) return null;
  const url = new URL(process.env.PUBLIC_BASE_URL);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('PUBLIC_BASE_URL debe ser un origen HTTPS, sin rutas ni credenciales.');
  }
  return url.origin;
}

function headers(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  });
  if (process.env.NODE_ENV === 'production') res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
}

function originAllowed(req) {
  if (!req.headers.origin) return true; // Non-browser clients still require authentication.
  const configured = publicOrigin();
  const local = process.env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.origin);
  if (local) return true;
  const expected = configured || `${req.protocol}://${req.get('host')}`;
  return req.headers.origin === expected;
}

function protectApi(req, res, next) {
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
  if (req.headers['sec-fetch-site'] === 'cross-site' || (MUTATIONS.has(req.method) && !originAllowed(req))) return res.sendStatus(403);
  next();
}

// Bounded process-local throttles. Deploy a shared store when running multiple instances.
function rateLimit({ max, windowMs, key = req => req.ip, maxKeys = 10000 }) {
  const entries = new Map();
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [id, entry] of entries) if (entry.until <= now) entries.delete(id);
  }, Math.min(windowMs, 60000));
  timer.unref();
  return (req, res, next) => {
    const id = key(req);
    const now = Date.now();
    let entry = entries.get(id);
    if (!entry || entry.until <= now) {
      if (!entry && entries.size >= maxKeys) { res.set('Retry-After', '60'); return res.sendStatus(429); }
      entry = { count: 0, until: now + windowMs };
      entries.set(id, entry);
    }
    if (++entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.until - now) / 1000)));
      return res.status(429).json({ message: 'Demasiadas solicitudes. Espera y vuelve a intentarlo.' });
    }
    next();
  };
}

module.exports = { headers, protectApi, rateLimit, publicOrigin, originAllowed };
