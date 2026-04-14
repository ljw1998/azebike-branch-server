const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { requirePermission, requireAnyPermission } = require('../middleware/permission');
const controller = require('../controllers/quotations.controller');

router.use(authenticate);

router.get('/tab-counts', requireAnyPermission(['quotations.view', 'quotations.approve']), controller.tabCounts);
router.get('/', requireAnyPermission(['quotations.view', 'quotations.approve']), controller.list);
router.get('/:id', requireAnyPermission(['quotations.view', 'quotations.approve']), controller.getById);
router.put('/:id/approve', requirePermission('quotations.approve'), controller.approve);
router.put('/:id/reject', requirePermission('quotations.approve'), controller.reject);

module.exports = router;
