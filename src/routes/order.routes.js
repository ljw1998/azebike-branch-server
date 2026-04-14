const express = require('express');
const router = express.Router();
const orderController = require('../controllers/order.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission, requireAnyPermission } = require('../middleware/permission');
const { validate } = require('../middleware/validation');
const { createOrderValidation, approveOrderValidation, cancelOrderValidation, updateOrderValidation } = require('../validators/order.validator');

router.get('/tab-counts', authenticate, requireAnyPermission(['orders.view', 'orders.create']), orderController.tabCounts);
router.get('/', authenticate, requireAnyPermission(['orders.view', 'orders.create']), orderController.list);
router.get('/:id', authenticate, requireAnyPermission(['orders.view', 'orders.create']), orderController.get);
router.post('/', authenticate, requirePermission('orders.create'), createOrderValidation, validate, orderController.create);
router.put('/:id', authenticate, requirePermission('orders.create'), updateOrderValidation, validate, orderController.update);
router.put('/:id/submit', authenticate, requirePermission('orders.create'), approveOrderValidation, validate, orderController.submitForApproval);
router.put('/:id/revert', authenticate, requirePermission('orders.create'), approveOrderValidation, validate, orderController.revertToNewOrder);
router.put('/:id/approve', authenticate, requirePermission('orders.approve_branch'), approveOrderValidation, validate, orderController.branchApprove);
router.put('/:id/cancel', authenticate, requireAnyPermission(['orders.create', 'orders.approve_branch']), cancelOrderValidation, validate, orderController.cancel);
router.put('/:id/on-hold', authenticate, requireAnyPermission(['orders.create', 'orders.approve_branch']), cancelOrderValidation, validate, orderController.setOnHold);

module.exports = router;
