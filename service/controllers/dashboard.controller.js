const User = require('../models/user');
const Record = require('../models/record');
const Appointment = require('../models/appointment');
const Delivery = require('../models/reminderDelivery');
const { localParts, localDate } = require('../services/appointments');
const { zone } = require('../services/calendar');
function periods(now, timeZone) {
  const p = localParts(now, timeZone);
  const civil = new Date(p.year + '-' + p.month + '-' + p.day + 'T12:00:00Z');
  const at = delta => { const d = new Date(+civil + delta * 86400000); return localDate(d.toISOString().slice(0, 10), '00:00', timeZone); };
  const monday = -((civil.getUTCDay() + 6) % 7);
  return { today: at(0), tomorrow: at(1), weekStart: at(monday), weekEnd: at(monday + 7), sevenDays: at(-6) };
}
exports.periods = periods;
exports.get = async (req, res) => {
  const user = await User.findOne({ id: req.identity.id });
  if (!user) return res.sendStatus(404);
  const range = periods(new Date(), zone(user));
  const [conversations, appointments, reminders, uncertainReminders] = await Promise.all([
    Record.countDocuments({ clientId: user.id, userId: { $ne: 'panel' }, updateDate: { $gte: range.today, $lt: range.tomorrow } }),
    Appointment.countDocuments({ userId: user.id, status: 'confirmed', date: { $gte: range.weekStart, $lt: range.weekEnd } }),
    Delivery.countDocuments({ userId: user.id, status: 'sent', sentAt: { $gte: range.sevenDays, $lt: range.tomorrow } }),
    Delivery.countDocuments({ userId: user.id, status: 'uncertain', createdAt: { $gte: range.sevenDays } }),
  ]);
  res.json({ conversations, appointments, reminders, uncertainReminders, timeZone: zone(user) });
};
