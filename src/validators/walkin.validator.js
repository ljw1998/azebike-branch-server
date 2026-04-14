const { body, param } = require('express-validator');

function stripNulls(req, res, next) {
  if (req.body && typeof req.body === 'object') {
    for (const key of Object.keys(req.body)) {
      if (req.body[key] === null || req.body[key] === undefined) {
        delete req.body[key];
      }
    }
  }
  next();
}

const createWalkinValidation = [
  stripNulls,
  body('sales_channel_id')
    .notEmpty().withMessage('Sales channel is required'),
  body('customer_name')
    .optional()
    .trim(),
  body('customer_phone')
    .optional()
    .trim(),
  body('test_drive_product_id')
    .optional(),
  body('test_drive_photo_url')
    .optional()
    .trim(),
  body('outcome')
    .notEmpty().withMessage('Outcome is required')
    .isIn(['sales', 'no_sales', 'followup']).withMessage('Invalid outcome'),
  body('followup_date')
    .optional(),
  body('order_id')
    .optional(),
  body('notes')
    .optional()
    .trim(),
];

const updateWalkinValidation = [
  stripNulls,
  param('id')
    .matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    .withMessage('Invalid walk-in ID'),
  body('customer_name').optional().trim(),
  body('customer_phone').optional().trim(),
  body('sales_channel_id').optional(),
  body('test_drive_product_id').optional(),
  body('test_drive_photo_url').optional().trim(),
  body('outcome').optional().isIn(['sales', 'no_sales', 'followup']).withMessage('Invalid outcome'),
  body('followup_date').optional(),
  body('order_id').optional(),
  body('notes').optional().trim(),
];

const updateFollowupValidation = [
  param('id')
    .matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    .withMessage('Invalid walk-in ID'),
  body('action')
    .notEmpty().withMessage('Action is required')
    .isIn(['done', 'reschedule']).withMessage('Action must be "done" or "reschedule"'),
  body('followup_date').optional(),
];

module.exports = { createWalkinValidation, updateWalkinValidation, updateFollowupValidation };
