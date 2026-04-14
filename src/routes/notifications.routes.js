const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const controller = require('../controllers/notifications.controller');

router.use(authenticate);

router.get('/unread-count', controller.unreadCount);
router.get('/', controller.list);
router.put('/read-all', controller.markAllAsRead);
router.put('/:id/read', controller.markAsRead);

module.exports = router;
