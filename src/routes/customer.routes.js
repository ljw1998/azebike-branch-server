const express = require('express');
const router = express.Router();
const customerController = require('../controllers/customer.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permission');
const { validate } = require('../middleware/validation');
const { createCustomerValidation, updateCustomerValidation } = require('../validators/customer.validator');

router.get('/branch-customers', authenticate, customerController.branchCustomers);
router.get('/', authenticate, requirePermission('customers.manage'), customerController.list);
router.get('/:id', authenticate, requirePermission('customers.manage'), customerController.get);
router.post('/', authenticate, requirePermission('customers.manage'), createCustomerValidation, validate, customerController.create);
router.put('/:id', authenticate, requirePermission('customers.manage'), updateCustomerValidation, validate, customerController.update);

module.exports = router;
