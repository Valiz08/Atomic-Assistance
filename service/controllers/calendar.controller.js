const User = require('../models/user');
const calendar = require('../services/calendar');
exports.get = async (req, res) => {
  const user = await User.findOne({ id: req.identity.id });
  if (!user) return res.sendStatus(404);
  const today = require('../services/appointments').localParts(new Date(), calendar.zone(user));
  const currentYear = Number(today.year);
  const year = Number(req.query.year || currentYear);
  if (!Number.isInteger(year) || year < 2020 || year > 2100) return res.sendStatus(400);
  const country = req.query.country || user.calendar?.country || 'ES';
  res.json({ currentYear, year, calendar: user.calendar || {}, ...calendar.options(country), holidays: calendar.holidays(user, year) });
};
exports.save = async (req, res) => {
  try {
    const value = calendar.validateCalendar(req.body.calendar);
    const user = await User.findOneAndUpdate({ id: req.identity.id }, { $set: { calendar: value } }, { returnDocument: 'after', runValidators: true });
    if (!user) return res.sendStatus(404);
    req.app.get('io')?.to(user.id).emit('calendar_changed');
    res.json({ calendar: user.calendar });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    throw error;
  }
};
