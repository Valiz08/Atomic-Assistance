const mongoose = require('mongoose');

// El _id compuesto usa el índice único de Mongo incluso con varias instancias.
const eventSchema = new mongoose.Schema({
  _id: String,
  businessId: { type: String, required: true },
  provider: { type: String, enum: ['web', 'meta'], default: 'meta' },
  phoneId: { type: String, required: true },
  contactId: { type: String, required: true },
  contactName: String,
  body: String,
  state: { type: String, enum: ['pending', 'processing', 'done', 'failed'], required: true },
  receivedAt: { type: Date, required: true },
  startedAt: Date,
  expiresAt: { type: Date, expires: 0 },
});

eventSchema.index({ state: 1, receivedAt: 1 });
module.exports = mongoose.model('whatsappEvent', eventSchema, 'whatsappEvents');
