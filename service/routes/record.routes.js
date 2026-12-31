const express = require('express');
const router = express.Router();
const { checkPath } = require('../services/session');
router.param('userId', checkPath);
const { getRecords, getRecord, addMessage, setPause } = require('../controllers/record.controller');

router.get('/records/:userId', getRecords);
router.get('/record/:userId/:clientId', getRecord);
router.post('/record/pause', setPause);
router.post('/record/message', addMessage);

module.exports = router;
