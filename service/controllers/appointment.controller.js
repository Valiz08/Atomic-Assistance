const Appointment = require('../models/appointment');
const User = require('../models/user');
const { zone } = require('../services/calendar');
const { validateAppointment, reservationKeys, notifyDecision, fail, localDate } = require('../services/appointments');

exports.getAppointments = async (req, res, next) => {
  try {
    const { start, end, status } = req.query;
    const query = { userId: req.identity.id };
    if (status === 'pending') query.status = status;
    else if (req.query.startDay && req.query.endDay) {
      const user = await User.findOne({ id: req.identity.id });
      if (!user) return res.sendStatus(404);
      query.date = { $gte: localDate(req.query.startDay, '00:00', zone(user)), $lt: localDate(req.query.endDay, '00:00', zone(user)) };
    } else if (start && end) {
      if (!Number.isFinite(+new Date(start)) || !Number.isFinite(+new Date(end))) fail('Intervalo inválido.');
      query.date = { $gte: new Date(start), $lte: new Date(end) };
    }
    res.json(await Appointment.find(query).sort({ date: 1 }));
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Ese horario acaba de ocuparse.' });
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  }
};

exports.createAppointment = async (req, res, next) => {
  try {
    const user = await User.findOne({ id: req.identity.id });
    if (!user) return res.sendStatus(404);
    await Appointment.init();
    const valid = await reservationKeys(user, req.body.day ? { ...req.body, date: localDate(req.body.day, req.body.time, zone(user)) } : req.body);
    const { clientName, clientPhone, service, notes, vehicle } = req.body;
    const appt = await Appointment.create({
      userId: user.id, ...valid, clientName, clientPhone, service, notes, vehicle,
      status: 'confirmed', source: 'manual',
    });
    req.app.get('io')?.to(user.id).emit('appointment_created', appt);
    res.status(201).json(appt);
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Ese horario acaba de ocuparse.' });
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  }
};

exports.updateAppointment = async (req, res, next) => {
  try {
    const key = { _id: req.params.id, userId: req.identity.id };
    const previous = await Appointment.findOne(key);
    if (!previous) return res.status(404).json({ message: 'Cita no encontrada.' });
    if (req.body.expectedStatus && req.body.expectedStatus !== previous.status) fail('La solicitud ya fue revisada. Actualiza la agenda.', 409);
    if (previous.notification === 'pending' && Date.now() - new Date(previous.decidedAt || previous.updatedAt).getTime() < 120000) fail('La decisión se está notificando. Actualiza la lista antes de continuar.', 409);
    const changes = {};
    for (const field of ['clientName', 'clientPhone', 'service', 'date', 'duration', 'notes', 'vehicle', 'workerId', 'status']) {
      if (Object.hasOwn(req.body, field)) changes[field] = req.body[field];
    }

    const status = changes.status || (previous.status === 'pending' ? 'confirmed' : previous.status);
    if (!['confirmed', 'cancelled'].includes(status)) fail('Estado inválido.');
    const user = await User.findOne({ id: req.identity.id });
    if (!user) return res.sendStatus(404);
    changes.status = status;
    if (req.body.day) changes.date = localDate(req.body.day, req.body.time, zone(user));
    const decision = status !== previous.status;
    const schedulingChanged = Object.keys(changes).some(k => k !== 'status');
    if (!decision && !schedulingChanged) return res.json(previous);
    if (previous.reminderState === 'sending' && Date.now() - new Date(previous.reminderAttemptAt).getTime() < 120000) fail('Se está enviando el recordatorio. Inténtalo en un momento.', 409);
    if (schedulingChanged || decision) Object.assign(changes, { reminderSent: false, reminderState: 'pending', reminderSentAt: null, reminderDueAt: null });
    if (status !== 'cancelled') Object.assign(changes, validateAppointment(user, { ...previous.toObject(), ...changes }));
    if (status === 'confirmed') {
      await Appointment.init();
      Object.assign(changes, await reservationKeys(user, { ...previous.toObject(), ...changes }, previous._id));
    }
    if (decision) Object.assign(changes, { decidedBy: req.identity.id, decidedAt: new Date() });
    const shouldNotify = (decision || schedulingChanged) && status !== 'pending' && previous.source === 'whatsapp';
    if (shouldNotify) changes.notification = 'pending';
    const appt = await Appointment.findOneAndUpdate(
      { ...key, status: previous.status, updatedAt: previous.updatedAt },
      {
        $set: changes,
        ...(decision && { $push: { decisions: { status, by: req.identity.id, at: changes.decidedAt } } }),
        ...(status !== 'confirmed' && { $unset: { reservationKeys: 1, ...(status === 'pending' && { notification: 1 }) } }),
      },
      { returnDocument: 'after', runValidators: true }
    );
    if (!appt) fail('La cita cambió. Actualiza la lista.', 409);
    if (shouldNotify) await notifyDecision(user, appt, req.app.get('io'));
    req.app.get('io')?.to(user.id).emit('appointment_created', appt);
    res.json(appt);
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'El mecánico ya tiene una cita que coincide con ese horario.' });
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  }
};

exports.deleteAppointment = async (req, res, next) => {
  try {
    const deleted = await Appointment.findOneAndDelete({
      _id: req.params.id, userId: req.identity.id,
      source: { $ne: 'whatsapp' }, status: { $ne: 'confirmed' },
    });
    if (!deleted) return res.status(404).json({ message: 'Cita inexistente o protegida. Usa la cancelación para conservar su historial.' });
    res.json({ message: 'Cita eliminada.' });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    next(error);
  }
};
