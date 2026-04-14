const express = require('express');
const router = express.Router();
const repairController = require('../controllers/repair.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permission');
const { validate } = require('../middleware/validation');
const { createRepairValidation, updateRepairValidation, cancelRepairValidation } = require('../validators/repair.validator');

router.get('/tab-counts', authenticate, requirePermission('repair_orders.create'), repairController.tabCounts);
router.get('/', authenticate, requirePermission('repair_orders.create'), repairController.list);
router.get('/:id', authenticate, requirePermission('repair_orders.create'), repairController.get);
router.post('/', authenticate, requirePermission('repair_orders.create'), createRepairValidation, validate, repairController.create);
router.put('/:id', authenticate, requirePermission('repair_orders.create'), updateRepairValidation, validate, repairController.update);
router.put('/:id/cancel', authenticate, requirePermission('repair_orders.create'), cancelRepairValidation, validate, repairController.cancel);

module.exports = router;
