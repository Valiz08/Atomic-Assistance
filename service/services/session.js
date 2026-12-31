const { randomBytes, createHash } = require('node:crypto');
const mongoose = require('mongoose');
const User = require('../models/user');

const Session = mongoose.model('session', new mongoose.Schema({
  _id: String,
  userId: { type: String, required: true, index: true },
  expiresAt: { type: Date, required: true, expires: 0 },
}));

const lifetime = 2 * 60 * 60 * 1000;
const cookie = {
  httpOnly: true,
  sameSite: 'strict',
  secure: process.env.NODE_ENV === 'production',
  path: '/',
};

function digest(token) {
  return createHash('sha256').update(token).digest('hex');
}

function sessionId(req) {
  const match = req.headers.cookie?.match(/(?:^|;\s*)atomic_session=([a-f0-9]{64})(?:;|$)/);
  return match && digest(match[1]);
}

function profile(user, expiresAt) {
  return {
    id: user.id,
    username: user.user,
    role: user.role || 'user',
    businessType: user.businessType || 'taller',
    businessName: user.businessName || '',
    expiresAt: expiresAt.getTime(),
  };
}

async function startSession(req, res, user) {
  await endSession(req);
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + lifetime);
  await Session.create({ _id: digest(token), userId: user.id, expiresAt });
  res.cookie('atomic_session', token, { ...cookie, maxAge: lifetime });
  return profile(user, expiresAt);
}

async function endSession(req) {
  const id = sessionId(req);
  if (!id) return;
  await Session.deleteOne({ _id: id });
  req.app.get('io').in('session:' + id).disconnectSockets(true);
}

async function revokeSessions(req, userId) {
  await Session.deleteMany({ userId });
  req.app.get('io').in(userId).disconnectSockets(true);
}

async function identify(req) {
  const id = sessionId(req);
  if (!id) return null;
  const session = await Session.findOne({ _id: id, expiresAt: { $gt: new Date() } }).lean();
  if (!session) return null;
  const user = await User.findOne({ id: session.userId, accountStatus: { $nin: ['suspended', 'deleted'] } }).select('id user role businessType businessName').lean();
  return user && { ...profile(user, session.expiresAt), sessionId: id };
}

async function authenticate(req, res, next) {
  const identity = await identify(req);
  if (!identity) return res.sendStatus(401);
  req.identity = identity;
  next();
}

function checkBusiness(req, res, next) {
  const { userId, clientId } = req.body || {};
  if (userId !== undefined && userId !== req.identity.id) return res.sendStatus(403);
  if (clientId !== undefined && typeof clientId !== 'string') return res.sendStatus(400);
  if (req.body !== undefined) {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return res.sendStatus(400);
    req.body.userId = req.identity.id;
  }
  next();
}

function checkPath(req, res, next, userId) {
  if (userId !== req.identity.id) return res.sendStatus(403);
  next();
}

function connectSockets(io) {
  io.use(async (socket, next) => {
    try {
      const identity = await identify(socket.request);
      if (!identity) return next(new Error('Sesión inválida'));
      socket.data.identity = identity;
      next();
    } catch {
      next(new Error('No se pudo validar la sesión'));
    }
  });
  io.on('connection', socket => {
    const { id, sessionId, expiresAt } = socket.data.identity;
    socket.join(id);
    socket.join('session:' + sessionId);
    const timer = setTimeout(() => socket.disconnect(true), expiresAt - Date.now());
    socket.once('disconnect', () => clearTimeout(timer));
  });
}

module.exports = { startSession, endSession, revokeSessions, authenticate, checkBusiness, checkPath, connectSockets };
