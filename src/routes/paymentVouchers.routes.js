const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const controller = require('../controllers/paymentVouchers.controller');

// All branch users can view their branch's payment vouchers (rebates)
router.use(authenticate);

router.get('/', controller.list);
router.get('/:id', controller.getById);

module.exports = router;
