const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  businessId: { type: String, required: true },
  sourceMessageId: { type: String, required: true },
  kind: { type: String, enum: ['reservation', 'order'], required: true },
  contactId: String, contactName: String, text: String,
  readAt: { type: Date, default: null },
}, { timestamps: true });
schema.index({ businessId: 1, sourceMessageId: 1 }, { unique: true });
schema.index({ businessId: 1, readAt: 1, createdAt: -1 });
module.exports = mongoose.model('BusinessNotification', schema);
