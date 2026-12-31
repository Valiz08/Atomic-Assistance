const router = require('express').Router();
const Notification = require('../models/businessNotification');
router.use('/notifications', (req, res, next) => req.identity.businessType === 'restaurante' && req.identity.role !== 'superroot' ? next() : res.sendStatus(403));
router.get('/notifications', async (req, res, next) => {
  try {
    const base = { businessId: req.identity.id };
    const [items, unread] = await Promise.all([
      Notification.find({ ...base, ...(req.query.unread === 'true' && { readAt: null }) }).sort({ createdAt: -1 }).limit(100).select('kind contactId contactName text readAt createdAt').lean(),
      Notification.countDocuments({ ...base, readAt: null }),
    ]);
    res.json({ items, unread });
  } catch (e) { next(e); }
});
router.patch('/notifications/:id/read', async (req, res, next) => {
  try {
    if (!/^[a-f0-9]{24}$/.test(req.params.id)) return res.sendStatus(400);
    const item = await Notification.findOneAndUpdate({ _id: req.params.id, businessId: req.identity.id }, { $set: { readAt: new Date() } }, { returnDocument: 'after' });
    if (!item) return res.sendStatus(404);
    req.app.get('io')?.to(req.identity.id).emit('notifications_changed');
    res.sendStatus(204);
  } catch (e) { next(e); }
});
module.exports = router;
