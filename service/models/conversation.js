const mongoose = require('mongoose');

const ConversationSchema = new mongoose.Schema({
  businessId: String,
  id: String,
  number: String,
  name: String,
}, { strict: false });

module.exports = mongoose.model('conversation', ConversationSchema, 'conversations');
