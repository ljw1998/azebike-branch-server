const rateLimit = require('express-rate-limit');

const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  message: {
    success: false,
    error: 'TooManyRequestsError',
    message: 'Too many requests, please try again later',
  },
});

const loginLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: {
    success: false,
    error: 'TooManyRequestsError',
    message: 'Too many login attempts, please try again later',
  },
});

const refreshLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: {
    success: false,
    error: 'TooManyRequestsError',
    message: 'Too many refresh attempts, please try again later',
  },
});

const passwordResetLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  message: {
    success: false,
    error: 'TooManyRequestsError',
    message: 'Too many password reset attempts, please try again later',
  },
});

module.exports = {
  generalLimiter,
  loginLimiter,
  refreshLimiter,
  passwordResetLimiter,
};
