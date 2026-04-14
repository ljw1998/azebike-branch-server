const express = require('express');
const router = express.Router();
const catalogueController = require('../controllers/catalogue.controller');
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permission');

router.get(
  '/categories',
  authenticate,
  requirePermission('catalogue.view'),
  catalogueController.listCategories
);

router.get(
  '/products',
  authenticate,
  requirePermission('catalogue.view'),
  catalogueController.listProducts
);

router.get(
  '/products/stock-details',
  authenticate,
  requirePermission('catalogue.view'),
  catalogueController.getStockDetails
);

router.get(
  '/products/:id',
  authenticate,
  requirePermission('catalogue.view'),
  catalogueController.getProduct
);

module.exports = router;
