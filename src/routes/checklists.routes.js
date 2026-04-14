const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permission');
const controller = require('../controllers/checklists.controller');

router.use(authenticate);

router.get('/compliance-dashboard', requirePermission('checklists.complete'), controller.complianceDashboard);
router.get('/templates/:id', requirePermission('checklists.complete'), controller.getTemplate);
router.get('/completions/:id', requirePermission('checklists.complete'), controller.getCompletion);
router.post('/completions', requirePermission('checklists.complete'), controller.complete);
router.put('/completions/:id', requirePermission('checklists.complete'), controller.updateCompletion);

module.exports = router;
