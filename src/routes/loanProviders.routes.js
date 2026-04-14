const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permission');
const loanProvidersController = require('../controllers/loanProviders.controller');

// Branch can only read loan providers (for loan application form)
router.use(authenticate, requirePermission('loan_applications.create'));

router.get('/', loanProvidersController.list);
router.get('/:id', loanProvidersController.getById);

module.exports = router;
