const { body, param } = require('express-validator');

/**
 * Pre-processing middleware: remove null/undefined values from req.body
 * so express-validator's .optional() works correctly.
 */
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

const createOrderValidation = [
  stripNulls,
  body('customer_id')
    .notEmpty().withMessage('Customer is required'),
  body('order_type')
    .notEmpty().withMessage('Order type is required')
    .isIn(['customer_purchase', 'branch_purchase']).withMessage('Invalid order type'),
  body('is_self_pickup')
    .optional(),
  body('delivery_address')
    .optional()
    .trim(),
  body('delivery_to')
    .optional()
    .isIn(['customer_address', 'branch_address']).withMessage('Invalid delivery_to'),
  body('preferred_delivery_date')
    .optional(),
  body('preferred_delivery_time_slot')
    .optional()
    .trim(),
  body('delivery_remarks')
    .optional()
    .trim(),
  body('delivery_postcode')
    .optional()
    .trim()
    .matches(/^\d{5}$/).withMessage('Postcode must be 5 digits'),
  body('delivery_city')
    .optional()
    .trim(),
  body('delivery_state')
    .optional()
    .trim(),
  body('is_cod')
    .optional()
    .isBoolean().withMessage('is_cod must be boolean'),
  body('cod_amount')
    .optional(),
  body('requires_loan_application')
    .optional(),
  body('discount_voucher_amount')
    .optional(),
  body('customer_deposit_amount')
    .optional(),
  body('deposit_handling')
    .optional()
    .isIn(['deduct_from_loan', 'refund_to_customer']).withMessage('Invalid deposit handling'),
  body('notes')
    .optional()
    .trim(),
  body('items')
    .isArray({ min: 1 }).withMessage('At least one item is required'),
  body('items.*.product_variant_id')
    .notEmpty().withMessage('Product variant is required'),
  body('items.*.quantity')
    .notEmpty().withMessage('Quantity is required'),
  body('items.*.is_free_gift')
    .optional(),
];

const approveOrderValidation = [
  param('id')
    .matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    .withMessage('Invalid order ID'),
];

const cancelOrderValidation = [
  param('id')
    .matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    .withMessage('Invalid order ID'),
  body('notes')
    .notEmpty().withMessage('Cancellation reason is required')
    .trim(),
];

const updateOrderValidation = [
  stripNulls,
  param('id')
    .matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    .withMessage('Invalid order ID'),
  body('delivery_address').optional().trim(),
  body('delivery_gps_lat').optional(),
  body('delivery_gps_lng').optional(),
  body('delivery_to').optional().isIn(['customer_address', 'branch_address']).withMessage('Invalid delivery_to'),
  body('delivery_postcode').optional().trim().matches(/^\d{5}$/).withMessage('Postcode must be 5 digits'),
  body('delivery_city').optional().trim(),
  body('delivery_state').optional().trim(),
  body('is_cod').optional().isBoolean().withMessage('is_cod must be boolean'),
  body('cod_amount').optional(),
  body('preferred_delivery_date').optional(),
  body('preferred_delivery_time_slot').optional().trim(),
  body('delivery_remarks').optional().trim(),
  body('is_self_pickup').optional(),
  body('discount_voucher_amount').optional(),
  body('customer_deposit_amount').optional(),
  body('deposit_handling').optional().isIn(['deduct_from_loan', 'refund_to_customer']).withMessage('Invalid deposit handling'),
  body('requires_loan_application').optional(),
  body('notes').optional().trim(),
  body('items').optional().isArray({ min: 1 }).withMessage('Items must have at least one entry'),
  body('items.*.product_variant_id').optional().notEmpty().withMessage('Product variant is required'),
  body('items.*.quantity').optional().notEmpty().withMessage('Quantity is required'),
  body('items.*.is_free_gift').optional(),
];

module.exports = {
  createOrderValidation,
  approveOrderValidation,
  cancelOrderValidation,
  updateOrderValidation,
};
