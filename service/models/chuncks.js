const mongoose = require('mongoose');

const ChunkSchema = new mongoose.Schema({
  userId: String,
  pdfId: String,
  indexedAt: Date,
  chunkId: Number,
  text: String,
  embedding: [Number],
});

module.exports = mongoose.model('chunk', ChunkSchema, 'chunks');
