const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth.controller');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validation');
const { loginLimiter, refreshLimiter, passwordResetLimiter } = require('../middleware/rateLimiter');
const {
  loginValidation,
  refreshValidation,
  forgotPasswordValidation,
  resetPasswordValidation,
  changePasswordValidation,
  forceChangePasswordValidation,
  updateProfileValidation,
  updateLanguageValidation,
} = require('../validators/auth.validator');

// Public routes
router.post('/login', loginLimiter, loginValidation, validate, authController.login);
router.post('/refresh', refreshLimiter, refreshValidation, validate, authController.refresh);
router.post('/forgot-password', passwordResetLimiter, forgotPasswordValidation, validate, authController.forgotPassword);
router.post('/reset-password', passwordResetLimiter, resetPasswordValidation, validate, authController.resetPassword);

// Protected routes
router.post('/logout', authenticate, authController.logout);
router.put('/change-password', authenticate, changePasswordValidation, validate, authController.changePassword);
router.put('/force-change-password', authenticate, forceChangePasswordValidation, validate, authController.forceChangePassword);
router.get('/me', authenticate, authController.getMe);
router.put('/me/profile', authenticate, updateProfileValidation, validate, authController.updateProfile);
router.put('/me/language', authenticate, updateLanguageValidation, validate, authController.updateLanguage);

module.exports = router;
