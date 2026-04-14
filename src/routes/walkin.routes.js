const express = require('express');
const router = express.Router();
const walkinController = require('../controllers/walkin.controller');
const { authenticate } = require('../middleware/auth');
const { requireAnyPermission, requirePermission } = require('../middleware/permission');
const { validate } = require('../middleware/validation');
const { uploadMultipleImages, handleUploadError } = require('../middleware/upload.middleware');
const { createWalkinValidation, updateWalkinValidation, updateFollowupValidation } = require('../validators/walkin.validator');

const walkinPerms = ['walkins.create', 'walkins.view'];

router.get('/channels', authenticate, requireAnyPermission(walkinPerms), walkinController.channels);
router.get('/analytics', authenticate, requirePermission('walkins.view'), walkinController.analytics);
router.get('/dashboard', authenticate, requirePermission('walkins.view'), walkinController.dashboard);
router.get('/', authenticate, requireAnyPermission(walkinPerms), walkinController.list);
router.get('/:id', authenticate, requireAnyPermission(walkinPerms), walkinController.get);

// Create/update with inline multi-photo upload (matches admin pattern)
router.post('/', authenticate, requireAnyPermission(['walkins.create']),
  uploadMultipleImages('photos', 10, 5 * 1024 * 1024), handleUploadError,
  createWalkinValidation, validate, walkinController.create);

router.put('/:id', authenticate, requireAnyPermission(['walkins.create']),
  uploadMultipleImages('photos', 10, 5 * 1024 * 1024), handleUploadError,
  updateWalkinValidation, validate, walkinController.update);

router.put('/:id/followup', authenticate, requireAnyPermission(['walkins.create']), updateFollowupValidation, validate, walkinController.updateFollowup);

module.exports = router;
