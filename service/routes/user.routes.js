const express = require('express');
const multer = require('multer');
const router = express.Router();
const { checkPath, checkBusiness } = require('../services/session');
router.param('userId', checkPath);
const { ask, toggleIA, sendMessage, getUser } = require('../controllers/user.controller');

const { rateLimit } = require('../services/httpSecurity');
const upload = multer({ limits: { fileSize: 15 * 1024 * 1024, files: 1, fields: 4, parts: 5, fieldSize: 4096, fieldNameSize: 100 } });
const documents = require('../controllers/documents.controller');

router.get('/user/:userId', getUser);
router.get('/calendar-settings', require('../controllers/calendar.controller').get);
router.put('/calendar-settings', require('../controllers/calendar.controller').save);
router.get('/dashboard', require('../controllers/dashboard.controller').get);
router.get('/user/:userId/pdf/:pdfId', documents.getPdf);
router.post('/user/:userId/pdf/:pdfId/retry', documents.retry);
router.post('/user/:userId/pdf/:pdfId/publish', documents.publish);
router.post('/user/:userId/pdf/:pdfId/deactivate', documents.deactivate);
router.delete('/user/:userId/pdf/:pdfId', documents.deletePdf);
router.post('/ask', rateLimit({ max: 20, windowMs: 60000, key: req => req.identity.id }), ask);
router.post('/uploadFile', rateLimit({ max: 20, windowMs: 15 * 60000, key: req => req.identity.id }), upload.single('archivo'), checkBusiness, documents.uploadFile);
router.post('/toggleIA', toggleIA);
router.post('/sendMessage', sendMessage);

module.exports = router;
