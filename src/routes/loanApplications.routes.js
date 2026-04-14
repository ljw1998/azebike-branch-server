const express = require('express');
const router = express.Router();
const multer = require('multer');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permission');
const { validate } = require('../middleware/validation');
const loanApplicationsValidator = require('../validators/loanApplications.validator');
const loanApplicationsController = require('../controllers/loanApplications.controller');
const { handleUploadError } = require('../middleware/upload.middleware');

// Loan document upload config (images + PDFs, up to 10MB each, max 10 files)
const loanDocUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 10 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
    if (!allowed.includes(file.mimetype)) {
      return cb(new Error(`Invalid file type. Allowed: JPEG, PNG, WebP, PDF`), false);
    }
    cb(null, true);
  },
});

// All routes require authentication + loan_applications.create permission
router.use(authenticate, requirePermission('loan_applications.create'));

// Special routes before /:id
router.get('/tab-counts', loanApplicationsController.tabCounts);
router.get('/grouped', loanApplicationsController.listGrouped);
router.get('/by-order/:salesOrderId', loanApplicationsValidator.byOrder, validate, loanApplicationsController.listByOrder);
router.post('/download-documents', loanApplicationsController.downloadDocuments);

// CRUD
router.get('/', loanApplicationsValidator.listLoanApplications, validate, loanApplicationsController.list);
router.post('/', loanApplicationsValidator.createLoanApplication, validate, loanApplicationsController.create);

router.get('/:id', loanApplicationsController.getById);
router.put('/:id', loanApplicationsValidator.updateLoanApplication, validate, loanApplicationsController.update);
router.put('/:id/submit', loanApplicationsController.branchSubmit);
router.put('/:id/cancel', loanApplicationsController.branchCancel);
router.put('/:id/reference-number', loanApplicationsController.updateReferenceNumber);

// Document management
router.post('/:id/documents', loanDocUpload.array('documents', 10), handleUploadError, loanApplicationsController.uploadDocuments);
router.delete('/:id/documents/:documentId', loanApplicationsController.deleteDocument);

module.exports = router;
