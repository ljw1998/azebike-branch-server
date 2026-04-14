const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permission');
const controller = require('../controllers/receiptVouchers.controller');

router.use(authenticate, requirePermission('receipt_vouchers.create'));

router.get('/', controller.list);
router.get('/:id', controller.getById);

module.exports = router;
