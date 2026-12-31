const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  _id: String, userId: { type: String, required: true }, appointmentId: String,
  date: Date, phone: String, status: { type: String, enum: ['sending', 'sent', 'uncertain'] },
  sentAt: Date, providerId: String,
}, { timestamps: true });
schema.index({ userId: 1, status: 1, sentAt: 1 });
module.exports = mongoose.model('ReminderDelivery', schema, 'reminderDeliveries');
