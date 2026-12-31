require('dotenv').config();
const bcrypt = require('bcryptjs');
const User = require("../models/user");
const recordDB = require("../models/record");
const { startSession } = require('../services/session');
const { receiveText, saveReply } = require('../services/ai');
const { activeDocuments } = require('../services/documents');
const { describePdf } = require('../services/menu');

exports.login = async (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || !username.trim() || username.length > 100 || typeof password !== 'string' || !password || Buffer.byteLength(password, 'utf8') > 72) return res.sendStatus(400);
  const user = await User.findOne({ user: username });
  if (!user?.id || ['suspended', 'deleted'].includes(user.accountStatus) || (req.body.clientId && req.body.clientId !== user.id) || !await bcrypt.compare(password, user.pass)) {
    return res.status(401).json({ message: 'Credenciales incorrectas' });
  }
  const session = await startSession(req, res, user);
  res.json({ ...session, userId: session.id, message: 'Login successful' });
};

exports.getUser = async (req, res, next) => {
  const { userId } = req.params;
  try {
    const user = await User.findOne({ id: userId });
    if (!user) return res.status(404).json({ message: "Usuario no encontrado" });
    res.status(200).json({
      ia: user.ia !== false,
      activePdfId: user.activePdfId || null,
      pdfs: (user.pdfs || []).map(pdf => ({ ...describePdf(pdf, activeDocuments(user).some(d => d.id === pdf.id) ? pdf.id : null, user.businessType), extension: pdf.extension || '.pdf' })),
    });
  } catch (error) {
    next(error);
  }
};

exports.toggleIA = async (req, res, next) => {
  const { userId } = req.body;
  try {
    const user = await User.findOne({ id: userId });
    if (!user) return res.status(404).json({ message: "Usuario no encontrado" });
    const newIa = user.ia === false ? true : false;
    await User.findOneAndUpdate({ id: userId }, { $set: { ia: newIa } });
    req.app.get('io')?.to(userId).emit('automation_changed', { enabled: newIa });
    res.status(200).json({ message: "IA toggled", ia: newIa });
  } catch (error) {
    next(error);
  }
};

exports.sendMessage = async (req, res, next) => {
  const { message, userId } = req.body;
  if (typeof message !== 'string' || message.length > 4000) return res.sendStatus(400);
  try {
    await recordDB.updateOne(
      { userId: 'panel', clientId: userId },
      {
        $push: { messages: { from: "user", text: message } },
        $set: { updateDate: new Date() }
      },
      { upsert: true }
    );
    res.status(200).json({ message: "Mensaje registrado" });
  } catch (error) {
    next(error);
  }
};

exports.ask = async (req, res) => {
  const { message } = req.body;
  if (typeof message !== 'string' || !message.trim() || message.length > 4000) return res.sendStatus(400);
  const user = await User.findOne({ id: req.identity.id });
  if (!user) return res.sendStatus(404);
  const { reply, pdfId } = await receiveText(user, 'panel', message.trim(), req.app.get('io'));
  if (reply) await saveReply(user.id, 'panel', reply, pdfId);
  res.json({ reply: reply || 'La IA está pausada. Actívala para probar el asistente.' });
};
