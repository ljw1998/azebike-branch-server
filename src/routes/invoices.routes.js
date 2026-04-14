const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permission');
const invoicesController = require('../controllers/invoices.controller');

// Branch can only view invoices (read-only)
router.use(authenticate, requirePermission('invoices.view'));

router.get('/', invoicesController.list);
router.get('/:id', invoicesController.getById);

module.exports = router;
