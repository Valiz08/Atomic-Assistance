const express = require('express');
const router = express.Router();
const { checkPath } = require('../services/session');
router.param('userId', checkPath);
const { getAppointments, createAppointment, updateAppointment, deleteAppointment } = require('../controllers/appointment.controller');

router.get('/appointments/:userId', getAppointments);
router.post('/appointments', createAppointment);
router.patch('/appointments/:id', updateAppointment);
router.delete('/appointments/:id', deleteAppointment);

module.exports = router;
