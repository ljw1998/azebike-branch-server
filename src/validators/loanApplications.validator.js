const { body, param, query } = require('express-validator');
const { LOAN_STATUSES, EMPLOYMENT_TYPES } = require('../config/constants');

const loanStatusValues = Object.values(LOAN_STATUSES);
const employmentTypeValues = Object.values(EMPLOYMENT_TYPES);

const createLoanApplication = [
  body('sales_order_id')
    .notEmpty().withMessage('Sales order ID is required')
    .isUUID().withMessage('Sales order ID must be a valid UUID'),
  body('loan_provider_id')
    .notEmpty().withMessage('Loan provider ID is required')
    .isUUID().withMessage('Loan provider ID must be a valid UUID'),
  body('applicant_name')
    .notEmpty().withMessage('Applicant name is required')
    .trim()
    .isLength({ min: 1, max: 255 }).withMessage('Applicant name must be between 1 and 255 characters'),
  body('applicant_ic_number')
    .notEmpty().withMessage('Applicant IC number is required')
    .trim()
    .isLength({ min: 1, max: 50 }).withMessage('IC number must be between 1 and 50 characters'),
  body('applicant_employment_type')
    .notEmpty().withMessage('Employment type is required')
    .isIn(employmentTypeValues).withMessage(`Employment type must be one of: ${employmentTypeValues.join(', ')}`),
  body('applied_amount')
    .notEmpty().withMessage('Applied amount is required')
    .isDecimal({ decimal_digits: '0,2' }).withMessage('Applied amount must be a valid decimal'),
  body('applicant_office_address')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 500 }).withMessage('Office address must not exceed 500 characters'),
  body('notes')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 2000 }).withMessage('Notes must not exceed 2000 characters'),
  body('references')
    .optional()
    .isArray().withMessage('References must be an array'),
  body('references.*.reference_name')
    .if(body('references').exists())
    .notEmpty().withMessage('Reference name is required')
    .trim()
    .isLength({ max: 255 }).withMessage('Reference name must not exceed 255 characters'),
  body('references.*.reference_phone')
    .if(body('references').exists())
    .notEmpty().withMessage('Reference phone is required')
    .trim()
    .isLength({ max: 20 }).withMessage('Reference phone must not exceed 20 characters'),
  body('references.*.reference_relationship')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 100 }).withMessage('Reference relationship must not exceed 100 characters'),
];

const updateLoanApplication = [
  param('id')
    .isUUID().withMessage('Loan application ID must be a valid UUID'),
  body('loan_provider_id')
    .optional()
    .isUUID().withMessage('Loan provider ID must be a valid UUID'),
  body('applicant_name')
    .optional()
    .trim()
    .isLength({ min: 1, max: 255 }).withMessage('Applicant name must be between 1 and 255 characters'),
  body('applicant_ic_number')
    .optional()
    .trim()
    .isLength({ min: 1, max: 50 }).withMessage('IC number must be between 1 and 50 characters'),
  body('applicant_employment_type')
    .optional()
    .isIn(employmentTypeValues).withMessage(`Employment type must be one of: ${employmentTypeValues.join(', ')}`),
  body('applied_amount')
    .optional()
    .isDecimal({ decimal_digits: '0,2' }).withMessage('Applied amount must be a valid decimal'),
  body('applicant_office_address')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 500 }).withMessage('Office address must not exceed 500 characters'),
  body('notes')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 2000 }).withMessage('Notes must not exceed 2000 characters'),
  body('references')
    .optional()
    .isArray().withMessage('References must be an array'),
  body('references.*.reference_name')
    .if(body('references').exists())
    .notEmpty().withMessage('Reference name is required')
    .trim()
    .isLength({ max: 255 }).withMessage('Reference name must not exceed 255 characters'),
  body('references.*.reference_phone')
    .if(body('references').exists())
    .notEmpty().withMessage('Reference phone is required')
    .trim()
    .isLength({ max: 20 }).withMessage('Reference phone must not exceed 20 characters'),
  body('references.*.reference_relationship')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 100 }).withMessage('Reference relationship must not exceed 100 characters'),
];

const listLoanApplications = [
  query('page')
    .optional()
    .isInt({ min: 1 }).withMessage('Page must be a positive integer'),
  query('limit')
    .optional()
    .isInt({ min: 1, max: 500 }).withMessage('Limit must be between 1 and 500'),
  query('status')
    .optional()
    .custom((value) => {
      const statuses = value.split(',').map(s => s.trim());
      const invalid = statuses.filter(s => !loanStatusValues.includes(s));
      if (invalid.length > 0) throw new Error(`Invalid status: ${invalid.join(', ')}. Must be one of: ${loanStatusValues.join(', ')}`);
      return true;
    }),
  query('loan_provider_id')
    .optional()
    .isUUID().withMessage('Loan provider ID must be a valid UUID'),
  query('branch_id')
    .optional()
    .isUUID().withMessage('Branch ID must be a valid UUID'),
];

const submitApplication = [
  param('id')
    .isUUID().withMessage('Loan application ID must be a valid UUID'),
  body('notes')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 2000 }).withMessage('Notes must not exceed 2000 characters'),
];

const updateStatus = [
  param('id')
    .isUUID().withMessage('Loan application ID must be a valid UUID'),
  body('status')
    .notEmpty().withMessage('Status is required')
    .isIn(loanStatusValues).withMessage(`Status must be one of: ${loanStatusValues.join(', ')}`),
  body('reference_number')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 100 }).withMessage('Reference number must not exceed 100 characters'),
  body('rejection_reason')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 2000 }).withMessage('Rejection reason must not exceed 2000 characters'),
  body('notes')
    .optional({ nullable: true })
    .trim()
    .isLength({ max: 2000 }).withMessage('Notes must not exceed 2000 characters'),
];

const byOrder = [
  param('salesOrderId')
    .isUUID().withMessage('Sales order ID must be a valid UUID'),
];

module.exports = {
  createLoanApplication,
  updateLoanApplication,
  listLoanApplications,
  submitApplication,
  updateStatus,
  byOrder,
};
