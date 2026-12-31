const mongoose = require('mongoose');

const AppointmentSchema = new mongoose.Schema({
  userId: { type: String, required: true },
  clientName: { type: String, required: true },
  clientPhone: { type: String, default: '' },
  service: { type: String, default: 'Revisión general' },
  date: { type: Date, required: true },
  duration: { type: Number, default: 60 }, // minutes
  status: { type: String, enum: ['pending', 'confirmed', 'cancelled'], default: 'confirmed' },
  notes: { type: String, default: '' },
  source: { type: String, enum: ['manual', 'whatsapp'], default: 'manual' },
  workerId: { type: String, default: null },
  workerName: { type: String, default: null },
  vehicle: { type: String, default: '' },
  sourceMessageId: String,
  decidedBy: String,
  decidedAt: Date,
  decisions: [{ _id: false, status: String, by: String, at: Date }],
  notification: { type: String, enum: ['pending', 'accepted', 'failed'] },
  reservationKeys: { type: [String], default: undefined },
  reminderDueAt: Date,
  reminderSentAt: Date,
  reminderState: { type: String, enum: ['pending', 'sending', 'sent', 'uncertain'] },
  reminderAttemptAt: Date,
  reminderProviderId: String,
  reminderSent: { type: Boolean, default: false },
}, { timestamps: true });

AppointmentSchema.index({ userId: 1, sourceMessageId: 1 }, { unique: true, partialFilterExpression: { sourceMessageId: { $type: 'string' } } });
AppointmentSchema.index({ reservationKeys: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('Appointment', AppointmentSchema, 'appointments');
