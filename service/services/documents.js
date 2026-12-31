const path = require('node:path');
const parseDocument = require('./documentParser');
const menu = require('./menu');

function activationExpression(pdfId, replacesId) {
  return { $setUnion: [{ $setDifference: [
    { $ifNull: ['$activeDocumentIds', { $cond: ['$activePdfId', ['$activePdfId'], []] }] },
    replacesId ? [replacesId] : [],
  ] }, [pdfId]] };
}

function activeDocuments(user) {
  const ids = user.businessType === 'restaurante' || !Array.isArray(user.activeDocumentIds)
    ? [user.activePdfId].filter(Boolean) : user.activeDocumentIds;
  return (user.pdfs || []).filter(d => ids.includes(d.id) && d.status === 'ready');
}
function documentVersion(user) {
  if (!Array.isArray(user.activeDocumentIds) || user.businessType === 'restaurante') return user.activePdfId || null;
  return JSON.stringify(activeDocuments(user).map(d => [d.id, d.startedAt]).sort());
}
function extension(file) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (!['.pdf', '.docx', '.txt', '.md'].includes(ext)) throw Object.assign(new Error('Formatos admitidos: PDF, DOCX, TXT y Markdown.'), { status: 400 });
  if ((ext === '.pdf' && !file.buffer.subarray(0, 1024).includes('%PDF-')) || (ext === '.docx' && file.buffer.readUInt16LE(0) !== 0x4b50)) throw Object.assign(new Error('El contenido no coincide con el tipo de archivo.'), { status: 400 });
  return ext;
}
async function extractText(buffer, ext) {
  if (ext === '.docx') return parseDocument(buffer, ext);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  if (text.includes('\0')) throw new Error('El documento debe contener texto UTF-8.');
  return text;
}
async function indexDocument(buffer, ext, restaurant, client) {
  if (ext === '.pdf') return menu.indexPdf(buffer, restaurant, client);
  return menu.indexText(await extractText(buffer, ext), restaurant, client);
}
module.exports = { activationExpression, activeDocuments, documentVersion, extension, extractText, indexDocument };
