require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const session = require('./services/session');
const path = require('path');
const connectDB = require('./utils/db');
const security = require('./services/httpSecurity');

const app = express();
app.disable('x-powered-by');
// Set explicit trusted proxy addresses only when the deployment actually uses them.
if (process.env.TRUSTED_PROXIES) app.set('trust proxy', process.env.TRUSTED_PROXIES.split(',').map(value => value.trim()));
app.use(security.headers);
const server = http.createServer(app);
const io = new Server(server, {
  allowRequest(req, done) {
    const origin = req.headers.origin;
    done(null, !origin || origin === 'https://' + req.headers.host || origin === 'http://' + req.headers.host);
  }
});

const PORT = process.env.PORT || 3088;

app.use(express.json({
  limit: '100kb',
  inflate: false,
  verify(req, res, buffer) {
    if (req.path.startsWith('/api/webhook/')) req.rawBody = buffer;
  }
}));

// Hacer io accesible en los controllers vía req.app.get('io')
app.set('io', io);

// Rutas API
const { sendReminders } = require('./services/reminder');

const userRoutes = require('./routes/user.routes');
const recordRoutes = require('./routes/record.routes');
const whatsappRoutes = require('./routes/whatsapp.routes');
const appointmentRoutes = require('./routes/appointment.routes');
const workerRoutes = require('./routes/worker.routes');
const adminRoutes = require('./routes/admin.routes');
const { login } = require('./controllers/user.controller');
const { verifyWebhook, receiveMessage } = require('./controllers/whatsapp.controller');
app.get('/api/webhook/:userId', verifyWebhook);
app.post('/api/webhook/:userId', receiveMessage);
app.use('/api', security.protectApi);
app.get('/api/branding/:clientId', security.rateLimit({ max: 60, windowMs: 60000 }), require('./controllers/admin.controller').branding);
app.post('/api/login', security.rateLimit({ max: 20, windowMs: 15 * 60 * 1000 }), login);
app.post('/api/logout', async (req, res) => {
  await session.endSession(req);
  res.clearCookie('atomic_session', { path: '/' });
  res.sendStatus(204);
});
app.use('/api', session.authenticate);
app.use('/api', security.rateLimit({ max: 300, windowMs: 60000, key: req => req.identity.id }));
app.get('/api/session', (req, res) => {
  const { sessionId, ...profile } = req.identity;
  res.json(profile);
});
app.use('/api', session.checkBusiness);
app.use('/api', userRoutes);
app.use('/api', recordRoutes);
app.use('/api', whatsappRoutes);
app.use('/api', appointmentRoutes);
app.use('/api', workerRoutes);
app.use('/api', adminRoutes);
app.use('/api', require('./routes/notification.routes'));

// Servir frontend estático (build de React)
const PUBLIC_DIR = path.join(__dirname, 'public');
require('./services/site').installSite(app, PUBLIC_DIR);
app.use(express.static(PUBLIC_DIR, { index: false, dotfiles: 'deny' }));

// Las rutas desconocidas conservan un estado 404 real.
app.use((req, res) => {
  res.set('X-Robots-Tag', 'noindex, nofollow');
  res.status(404).type('text/plain').send('Página no encontrada');
});

session.connectSockets(io);

app.use((err, req, res, next) => {
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: 'El documento supera el límite de 15 MB.' });
  if (err.name === 'MulterError') return res.status(400).json({ message: 'La subida contiene demasiados archivos o campos no admitidos.' });
  console.error('HTTP error', err.name);
  res.sendStatus(Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500);
});

module.exports = { app, server, io };

if (require.main === module) {
  const inbox = require('./services/whatsappInbox');
  connectDB().then(() => {
    const web = require('./services/whatsappWeb');
    web.restore(io).catch(error => console.error('WhatsApp Web: no se pudo recuperar la sesión', error.name));
    const shutdown = async () => {
      await web.shutdown();
      io.close();
      await require('mongoose').disconnect();
      process.exit(0);
    };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
    server.listen(PORT, () => {
      console.log(`Servidor escuchando en http://localhost:${PORT}`);
    });
    const recover = () => inbox.recover(io).catch(error =>
      console.error('WhatsApp: no se pudo consultar la bandeja de entrada', error.name)
    );
    recover();
    setInterval(recover, 30000).unref();
    sendReminders(io);
    setInterval(() => sendReminders(io), 60 * 1000).unref(); // cada minuto
  });
}
