const mongoose = require('mongoose');
module.exports = mongoose.model('BillingEntry', new mongoose.Schema({
  clientId: { type: String, required: true, index: true },
  reference: { type: String, required: true },
  amountCents: { type: Number, required: true },
  dueDate: { type: String, required: true },
  status: { type: String, enum: ['pending', 'paid'], default: 'pending' },
  paidAt: Date,
}, { timestamps: true }));
