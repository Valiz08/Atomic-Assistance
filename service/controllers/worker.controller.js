const User = require('../models/user');
const { v4: uuidv4 } = require('uuid');

const DEFAULT_HOURS = [
  { day: 1, enabled: true, open: 8, close: 19 },
  { day: 2, enabled: true, open: 8, close: 19 },
  { day: 3, enabled: true, open: 8, close: 19 },
  { day: 4, enabled: true, open: 8, close: 19 },
  { day: 5, enabled: true, open: 8, close: 19 },
  { day: 6, enabled: true, open: 8, close: 14 },
  { day: 0, enabled: false, open: 8, close: 14 },
];

exports.getWorkers = async (req, res, next) => {
  const { userId } = req.params;
  try {
    const user = await User.findOne({ id: userId });
    if (!user) return res.status(404).json({ message: 'Usuario no encontrado' });
    res.status(200).json(user.workers || []);
  } catch (error) {
    next(error);
  }
};

exports.addWorker = async (req, res, next) => {
  const { userId } = req.params;
  const { name, specialty } = req.body;
  if (typeof name !== 'string' || !name.trim() || name.length > 100 || (specialty !== undefined && (typeof specialty !== 'string' || specialty.length > 300))) return res.status(400).json({ message: 'Revisa el nombre y la especialidad.' });
  try {
    const worker = { id: uuidv4(), name: name.trim(), specialty: specialty?.trim() || '' };
    await User.findOneAndUpdate({ id: userId }, { $push: { workers: worker } });
    res.status(201).json(worker);
  } catch (error) {
    next(error);
  }
};

exports.updateWorker = async (req, res, next) => {
  const { userId, workerId } = req.params;
  const { specialty } = req.body;
  if (specialty !== undefined && (typeof specialty !== 'string' || specialty.length > 300)) return res.sendStatus(400);
  try {
    await User.findOneAndUpdate(
      { id: userId, 'workers.id': workerId },
      { $set: { 'workers.$.specialty': specialty?.trim() || '' } }
    );
    res.status(200).json({ message: 'Actualizado' });
  } catch (error) {
    next(error);
  }
};

exports.removeWorker = async (req, res, next) => {
  const { userId, workerId } = req.params;
  try {
    const Appointment = require('../models/appointment');
    await Promise.all([
      User.findOneAndUpdate({ id: userId }, { $pull: { workers: { id: workerId } } }),
      Appointment.deleteMany({ userId, workerId }),
    ]);
    res.status(200).json({ message: 'Trabajador y sus citas eliminados' });
  } catch (error) {
    next(error);
  }
};

exports.getBusinessHours = async (req, res, next) => {
  const { userId } = req.params;
  try {
    const user = await User.findOne({ id: userId });
    if (!user) return res.status(404).json({ message: 'Usuario no encontrado' });
    res.status(200).json(user.businessHours?.length ? user.businessHours : DEFAULT_HOURS);
  } catch (error) {
    next(error);
  }
};

exports.saveBusinessHours = async (req, res, next) => {
  const { userId } = req.params;
  const { hours } = req.body;
  if (!Array.isArray(hours) || hours.length !== 7 || new Set(hours.map(h => h?.day)).size !== 7 || hours.some(h => !h || !Number.isInteger(h.day) || h.day < 0 || h.day > 6 || typeof h.enabled !== 'boolean' || !Number.isInteger(h.open) || !Number.isInteger(h.close) || h.open < 0 || h.close > 24 || h.open >= h.close)) return res.status(400).json({ message: 'Revisa los siete días y las horas de apertura y cierre.' });
  try {
    await User.findOneAndUpdate({ id: userId }, { businessHours: hours });
    res.status(200).json({ message: 'Horario guardado' });
  } catch (error) {
    next(error);
  }
};
