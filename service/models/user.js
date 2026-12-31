const mongoose = require('mongoose');

const UserSchema = new mongoose.Schema({
  id: String,
  user: String,
  pass: String,
  role: { type: String, enum: ['user', 'superroot'], default: 'user' },
  businessType: { type: String, enum: ['taller', 'clinica', 'restaurante', 'hosteleria', 'otro'], default: 'taller' },
  businessName: { type: String, default: '' },
  address: { type: String, default: '' },
  contactEmail: { type: String, default: '' },
  contactPhone: { type: String, default: '' },
  logo: { type: String, default: '' },
  accountStatus: { type: String, enum: ['active', 'suspended', 'deleted'], default: 'active' },
  billing: {
    legalName: String, taxId: String, address: String, email: String, plan: String,
    feeCents: { type: Number, default: 0 },
    frequency: { type: String, enum: ['monthly', 'yearly'], default: 'monthly' },
  },
  createdAt: { type: Date, default: Date.now },
  calendar: {
    country: String, state: String, municipality: String,
    timeZone: { type: String, default: 'Europe/Madrid' },
    reviewedYears: [Number],
    closures: [{ _id: false, start: String, end: String, name: String }],
  },
  activeDocumentIds: { type: [String], default: undefined },
  ia: Boolean,
  activePdfId: { type: String, default: null },
  pdfs: [{
    id: { type: String },
    name: { type: String },
    extension: String,
    replacesId: String,
    uploadedAt: { type: Date, default: Date.now },
    status: { type: String, enum: ['processing', 'ready', 'error'] },
    startedAt: Date,
    error: String,
    pricesVerified: Boolean,
    products: [{
      _id: false,
      name: String,
      ingredients: String,
      priceCents: Number
    }]
  }],
  whatsappProvider: { type: String, enum: ['web', 'meta', 'disabled'] },
  whatsappWebEnabled: { type: Boolean, default: false },
  whatsappWebTestMode: { type: Boolean, default: true },
  whatsappWebTestNumber: String,
  whatsappWebAccountId: String,
  whatsappWebSince: Date,
  whatsappMetaCheckedAt: Date,
  whatsappMetaStatus: String,
  whatsappNotificationTemplate: String,
  whatsappTemplateLanguage: { type: String, default: 'es' },
  whatsappPhoneNumberId: { type: String, default: null },
  whatsappToken: { type: String, default: null },
  whatsappVerifyToken: { type: String, default: null },
  workers: [{
    id: { type: String },
    name: { type: String },
    specialty: { type: String, default: '' }
  }],
  businessHours: [{
    day: { type: Number },      // 0=Dom 1=Lun ... 6=Sáb
    enabled: { type: Boolean, default: true },
    open: { type: Number, default: 8 },
    close: { type: Number, default: 19 }
  }]
});

module.exports = mongoose.model('user', UserSchema, 'users');
