const mongoose = require('mongoose');

const MessageSchema = new mongoose.Schema({
  pdfId: String,
  providerId: String,
  deliveryFailed: Boolean,
  from: { type: String, enum: ['user', 'assistant', 'operator'], required: true },
  text: { type: String, required: true }
}, { _id: false });

const RecordSchema = new mongoose.Schema({
  userId: { type: String, required: true },
  clientId: { type: String, default: null },
  clientName: { type: String, default: null },
  clientPhone: { type: String, default: null },
  needsAttention: Boolean,
  humanRequested: Boolean,
  aiPaused: { type: Boolean, default: false },
  automationRevision: { type: Number, default: 0 },
  bookingDraft: {
    service: String, vehicle: String, day: String, time: String, notes: String,
    proposedDay: String, proposedTime: String, appointmentId: String,
    duration: Number, durationUnknown: Boolean,
    services: { type: [{ _id: false, name: String, durationMinutes: Number, durationSource: String }], default: undefined },
  },
  messages: [MessageSchema],
  updateDate: { type: Date, default: Date.now }
});

module.exports = mongoose.model('record', RecordSchema, 'record');
