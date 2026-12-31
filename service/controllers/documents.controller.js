const Chunk = require("../models/chuncks");
const ftp = require('../services/ftp');
const User = require('../models/user');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const docs = require('../services/documents');
const menu = require('../services/menu');

const directory = path.join(__dirname, '../uploads');
const filePath = (userId, pdfId, ext = '.pdf') => path.join(directory, userId + '_' + pdfId + ext);

async function processPdf(userId, pdfId, startedAt, restaurant, ext, replacesId) {
  const owner = { id: userId, pdfs: { $elemMatch: { id: pdfId, status: 'processing', startedAt } } };
  try {
    const buffer = await fs.readFile(filePath(userId, pdfId, ext));
    const { products, chunks } = await docs.indexDocument(buffer, ext, restaurant);
    if (!await User.exists(owner)) return;
    // Mantener separados los intentos cuando caduca un procesamiento que sigue en curso.
    await Chunk.deleteMany({ userId, pdfId, indexedAt: { $lt: startedAt } });
    await Chunk.insertMany(chunks.map(chunk => ({ ...chunk, userId, pdfId, indexedAt: startedAt })));
    const result = await User.updateOne(owner, restaurant ? {
      $set: { 'pdfs.$.status': 'ready', 'pdfs.$.products': products, 'pdfs.$.pricesVerified': restaurant },
      $unset: { 'pdfs.$.error': 1 },
    } : [{ $set: {
      pdfs: { $map: { input: '$pdfs', as: 'pdf', in: { $cond: [
        { $eq: ['$$pdf.id', { $literal: pdfId }] },
        { $mergeObjects: ['$$pdf', { status: 'ready', products: [], error: null }] }, '$$pdf',
      ] } } },
      activeDocumentIds: docs.activationExpression(pdfId, replacesId),
    } }], { updatePipeline: !restaurant });
    if (!result.matchedCount) {
      await Chunk.deleteMany({ userId, pdfId, indexedAt: startedAt });
    }
  } catch (error) {
    const reason = /^(El PDF|Revisa la carta|El documento)/.test(error.message) ? error.message
      : 'No se pudo procesar el documento. Comprueba el archivo y vuelve a intentarlo.';
    await User.updateOne(owner, { $set: { 'pdfs.$.status': 'error', 'pdfs.$.error': reason } });
    console.error('Error de indexación', pdfId, error.name);
  }
}

function startProcessing(user, pdfId, startedAt) {
  const entry = user.pdfs.find(p => p.id === pdfId);
  processPdf(user.id, pdfId, startedAt, user.businessType === 'restaurante', entry?.extension || '.pdf', entry?.replacesId)
    .catch(error => console.error('Error al registrar el estado del PDF', pdfId, error.name));
}

exports.getPdf = async (req, res) => {
  const { userId, pdfId } = req.params;
  res.set('Cache-Control', 'private, no-store');
  const user = await User.findOne({ id: userId });
  const document = user?.pdfs.find(p => p.id === pdfId);
  if (!document) return res.sendStatus(404);
  const ext = document.extension || '.pdf';
  res.set('X-Content-Type-Options', 'nosniff');
  if (ext !== '.pdf') return res.download(filePath(userId, pdfId, ext), document.name);
  res.type('pdf').sendFile(filePath(userId, pdfId));
};

exports.uploadFile = async (req, res) => {
  const userId = req.identity.id;
  const file = req.file;
  if (!file || file.buffer.length < 2) return res.status(400).json({ message: 'Selecciona un documento válido.' });
  let ext;
  try { ext = docs.extension(file); } catch (error) { return res.status(400).json({ message: error.message }); }
  const replacesId = typeof req.body?.replacesId === 'string' ? req.body.replacesId : undefined;
  if (replacesId && !await User.exists({ id: userId, 'pdfs.id': replacesId })) return res.status(400).json({ message: 'El documento que se quiere sustituir ya no existe.' });
  const pdfId = randomUUID();
  const startedAt = new Date();
  const entry = { id: pdfId, name: file.originalname, extension: ext, replacesId, uploadedAt: startedAt, startedAt, status: 'processing' };
  await fs.mkdir(directory, { recursive: true });
  await fs.writeFile(filePath(userId, pdfId, ext), file.buffer);
  let user;
  try {
    user = await User.findOneAndUpdate({ id: userId }, { $push: { pdfs: entry } }, { returnDocument: 'after' });
  } finally {
    if (!user) await fs.rm(filePath(userId, pdfId, ext), { force: true });
  }
  if (!user) return res.sendStatus(404);
  res.status(202).json({ message: 'Procesando documento', pdfId, name: entry.name, status: entry.status });
  startProcessing(user, pdfId, startedAt);
  ftp.subirArchivoSFTP(file.buffer, userId + '_' + pdfId, ext).catch(error =>
    console.error('SFTP', pdfId, error.name)
  );
};

exports.retry = async (req, res) => {
  const { userId, pdfId } = req.params;
  const user = await User.findOne({ id: userId });
  const pdf = user?.pdfs.find(entry => entry.id === pdfId);
  if (!pdf) return res.sendStatus(404);
  const state = menu.describePdf(pdf, docs.activeDocuments(user).some(d => d.id === pdfId) ? pdfId : null, user.businessType);
  if (state.active || !['legacy', 'error'].includes(state.status)) return res.sendStatus(409);

  // La fecha identifica el intento. Solo quien lo inicia puede publicar su resultado.
  const startedAt = new Date();
  const changes = { 'pdfs.$.status': 'processing', 'pdfs.$.startedAt': startedAt };
  if (user.activePdfId === pdfId) changes.activePdfId = null;
  const result = await User.updateOne({
    id: userId, activePdfId: user.activePdfId || null,
    pdfs: { $elemMatch: { id: pdfId, status: pdf.status || null, startedAt: pdf.startedAt || null } },
  }, { $set: changes, $unset: { 'pdfs.$.error': 1 } });
  if (!result.matchedCount) return res.status(409).json({ message: 'El documento ya cambió. Actualiza la lista.' });
  res.sendStatus(202);
  startProcessing(user, pdfId, startedAt);
};

exports.publish = async (req, res) => {
  const { userId, pdfId } = req.params;
  const user = await User.findOne({ id: userId });
  const pdf = user?.pdfs.find(p => p.id === pdfId);
  if (!pdf) return res.sendStatus(404);
  if (user.businessType === 'restaurante' && pdf.status === 'ready' && !pdf.pricesVerified) {
    return res.status(409).json({ message: 'Vuelve a procesar la carta para verificar cada precio antes de publicarla.' });
  }
  if (pdf.status !== 'ready') return res.status(409).json({ message: 'Espera a que termine el procesamiento.' });
  if (user.businessType === 'restaurante' && (!menu.validateMenu(pdf.products) || req.body?.reviewed !== true)) {
    return res.status(400).json({ message: 'Revisa los productos y precios antes de publicar la carta.' });
  }
  const result = await User.updateOne({
    id: userId, businessType: user.businessType === 'taller' ? { $in: ['taller', null] } : user.businessType,
    pdfs: { $elemMatch: { id: pdfId, status: 'ready', ...(user.businessType === 'restaurante' && { pricesVerified: true }) } },
  }, user.businessType === 'restaurante' ? { $set: { activePdfId: pdfId } } : [{ $set: { activeDocumentIds: docs.activationExpression(pdfId, pdf.replacesId) } }], { updatePipeline: user.businessType !== 'restaurante' });
  if (!result.matchedCount) return res.status(409).json({ message: 'El documento o la configuración del taller han cambiado. Actualiza la lista y vuelve a intentarlo.' });
  res.json({ activePdfId: pdfId });
};

exports.deletePdf = async (req, res) => {
  const { userId, pdfId } = req.params;
  const user = await User.findOne({ id: userId });
  const ext = user?.pdfs.find(d => d.id === pdfId)?.extension || '.pdf';
  // Eliminar la referencia y retirar la versión publicada en la misma escritura.
  const result = await User.updateOne({ id: userId, 'pdfs.id': pdfId }, [{
    $set: {
      activeDocumentIds: { $setDifference: [{ $ifNull: ['$activeDocumentIds', { $cond: ['$activePdfId', ['$activePdfId'], []] }] }, [{ $literal: pdfId }]] },
      pdfs: { $filter: { input: '$pdfs', as: 'pdf', cond: { $ne: ['$$pdf.id', { $literal: pdfId }] } } },
      activePdfId: { $cond: [{ $eq: ['$activePdfId', { $literal: pdfId }] }, null, '$activePdfId'] },
    },
  }], { updatePipeline: true });
  if (!result.matchedCount) return res.sendStatus(404);
  await Chunk.deleteMany({ userId, pdfId });
  await fs.rm(filePath(userId, pdfId, ext), { force: true });
  res.sendStatus(204);
};

exports.deactivate = async (req, res) => {
  const { userId, pdfId } = req.params;
  const result = await User.updateOne({ id: userId, 'pdfs.id': pdfId }, [{ $set: {
    activeDocumentIds: { $setDifference: [{ $ifNull: ['$activeDocumentIds', { $cond: ['$activePdfId', ['$activePdfId'], []] }] }, [{ $literal: pdfId }]] },
    activePdfId: { $cond: [{ $eq: ['$activePdfId', { $literal: pdfId }] }, null, '$activePdfId'] },
  } }], { updatePipeline: true });
  res.sendStatus(result.matchedCount ? 204 : 404);
};
