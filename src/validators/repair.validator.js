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

const createRepairValidation = [
  stripNulls,
  body('customer_id')
    .optional(),
  body('issue_description')
    .notEmpty().withMessage('Issue description is required')
    .trim(),
  body('repair_location_type')
    .optional()
    .isIn(['branch', 'customer_address', 'other']).withMessage('Invalid location type'),
  body('repair_location_address')
    .optional()
    .trim(),
  body('repair_location_postcode')
    .optional()
    .trim()
    .matches(/^\d{5}$/).withMessage('Postcode must be 5 digits'),
  body('repair_location_city')
    .optional()
    .trim(),
  body('repair_location_state')
    .optional()
    .trim(),
  body('return_required')
    .optional()
    .isBoolean().withMessage('return_required must be boolean'),
  body('suggested_appointment_date')
    .optional(),
  body('suggested_appointment_time_slot')
    .optional()
    .trim(),
  body('photos')
    .optional()
    .isArray().withMessage('Photos must be an array'),
  body('repair_path')
    .optional()
    .isIn(['onsite', 'hq']).withMessage('Invalid repair path'),
  body('requires_quotation')
    .optional()
    .isBoolean().withMessage('requires_quotation must be boolean'),
  body('skip_quotation_reason')
    .optional()
    .trim(),
];

const updateRepairValidation = [
  stripNulls,
  param('id')
    .matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    .withMessage('Invalid repair ID'),
  body('customer_id').optional(),
  body('issue_description').optional().trim(),
  body('repair_location_type').optional().isIn(['branch', 'customer_address', 'other']).withMessage('Invalid location type'),
  body('repair_location_address').optional().trim(),
  body('repair_location_gps_lat').optional(),
  body('repair_location_gps_lng').optional(),
  body('repair_location_postcode').optional().trim().matches(/^\d{5}$/).withMessage('Postcode must be 5 digits'),
  body('repair_location_city').optional().trim(),
  body('repair_location_state').optional().trim(),
  body('return_required').optional().isBoolean().withMessage('return_required must be boolean'),
  body('suggested_appointment_date').optional(),
  body('suggested_appointment_time_slot').optional().trim(),
  body('photos').optional().isArray().withMessage('Photos must be an array'),
  body('repair_path').optional().isIn(['onsite', 'hq']).withMessage('Invalid repair path'),
  body('requires_quotation').optional().isBoolean().withMessage('requires_quotation must be boolean'),
  body('skip_quotation_reason').optional().trim(),
];

const cancelRepairValidation = [
  param('id')
    .matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    .withMessage('Invalid repair ID'),
  body('notes').optional().trim(),
];

module.exports = { createRepairValidation, updateRepairValidation, cancelRepairValidation };
