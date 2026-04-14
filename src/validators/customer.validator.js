const { body, param, query } = require('express-validator');

const customerFields = [
  body('name')
    .trim()
    .notEmpty().withMessage('Name is required')
    .isLength({ min: 2, max: 100 }).withMessage('Name must be 2-100 characters'),
  body('phone')
    .optional({ values: 'falsy' })
    .trim()
    .isLength({ min: 8, max: 20 }).withMessage('Phone must be 8-20 characters'),
  body('email')
    .optional({ values: 'falsy' })
    .isEmail().withMessage('Invalid email format')
    .normalizeEmail({ gmail_remove_dots: false }),
  body('address')
    .optional({ values: 'falsy' })
    .trim(),
  body('address_gps_lat')
    .optional({ values: 'falsy' })
    .isDecimal().withMessage('Invalid latitude'),
  body('address_gps_lng')
    .optional({ values: 'falsy' })
    .isDecimal().withMessage('Invalid longitude'),
  body('address_postcode')
    .optional({ values: 'falsy' })
    .trim()
    .matches(/^\d{5}$/).withMessage('Postcode must be 5 digits'),
  body('address_city')
    .optional({ values: 'falsy' })
    .trim(),
  body('address_state')
    .optional({ values: 'falsy' })
    .trim(),
  body('id_number')
    .optional({ values: 'falsy' })
    .trim(),
  body('id_type')
    .optional({ values: 'falsy' })
    .isIn(['ic', 'passport', 'business_reg']).withMessage('Invalid ID type'),
];

const createCustomerValidation = [...customerFields];

const updateCustomerValidation = [
  param('id')
    .matches(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i)
    .withMessage('Invalid customer ID'),
  ...customerFields,
];

module.exports = {
  createCustomerValidation,
  updateCustomerValidation,
};
