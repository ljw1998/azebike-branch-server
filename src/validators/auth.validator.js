const { body } = require('express-validator');

const loginValidation = [
  body('email')
    .notEmpty().withMessage('Email is required')
    .isEmail().withMessage('Invalid email format')
    .normalizeEmail({ gmail_remove_dots: false }),
  body('password')
    .notEmpty().withMessage('Password is required'),
];

const refreshValidation = [
  body('refreshToken')
    .notEmpty().withMessage('Refresh token is required'),
];

const forgotPasswordValidation = [
  body('email')
    .notEmpty().withMessage('Email is required')
    .isEmail().withMessage('Invalid email format')
    .normalizeEmail({ gmail_remove_dots: false }),
];

const resetPasswordValidation = [
  body('token')
    .notEmpty().withMessage('Reset token is required'),
  body('newPassword')
    .notEmpty().withMessage('New password is required')
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
];

const changePasswordValidation = [
  body('currentPassword')
    .notEmpty().withMessage('Current password is required'),
  body('newPassword')
    .notEmpty().withMessage('New password is required')
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
];

const forceChangePasswordValidation = [
  body('newPassword')
    .notEmpty().withMessage('New password is required')
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters'),
];

const updateProfileValidation = [
  body('full_name')
    .optional()
    .isLength({ min: 2, max: 100 }).withMessage('Name must be 2-100 characters')
    .trim(),
  body('phone')
    .optional()
    .isLength({ min: 8, max: 20 }).withMessage('Phone must be 8-20 characters')
    .trim(),
];

const updateLanguageValidation = [
  body('language_pref')
    .notEmpty().withMessage('Language preference is required')
    .isIn(['en', 'ms-MY', 'zh-CN']).withMessage('Invalid language preference'),
];

module.exports = {
  loginValidation,
  refreshValidation,
  forgotPasswordValidation,
  resetPasswordValidation,
  changePasswordValidation,
  forceChangePasswordValidation,
  updateProfileValidation,
  updateLanguageValidation,
};
