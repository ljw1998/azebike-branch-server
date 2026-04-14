const crypto = require('crypto');

const ErrorCodes = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  INVALID_INPUT: 'INVALID_INPUT',
  MISSING_REQUIRED_FIELD: 'MISSING_REQUIRED_FIELD',
  UNAUTHORIZED: 'UNAUTHORIZED',
  INVALID_TOKEN: 'INVALID_TOKEN',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  FORBIDDEN: 'FORBIDDEN',
  ACCESS_DENIED: 'ACCESS_DENIED',
  NOT_FOUND: 'NOT_FOUND',
  RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND',
  ROUTE_NOT_FOUND: 'ROUTE_NOT_FOUND',
  CONFLICT: 'CONFLICT',
  DUPLICATE_ENTRY: 'DUPLICATE_ENTRY',
  ALREADY_EXISTS: 'ALREADY_EXISTS',
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
  DATABASE_ERROR: 'DATABASE_ERROR',
  EXTERNAL_SERVICE_ERROR: 'EXTERNAL_SERVICE_ERROR',
};

const SuccessMessages = {
  OPERATION_COMPLETED: 'Operation completed successfully',
  CREATED: 'Created successfully',
  UPDATED: 'Updated successfully',
  DELETED: 'Deleted successfully',
  FETCHED: 'Fetched successfully',
  LOGIN_SUCCESS: 'Login successful',
  LOGOUT_SUCCESS: 'Logout successful',
  PASSWORD_CHANGED: 'Password changed successfully',
  PASSWORD_RESET_SENT: 'Password reset link sent',
  PASSWORD_RESET_SUCCESS: 'Password reset successful',
};

function formatSuccessResponse({ message, data, pagination }) {
  const response = {
    success: true,
    message: message || SuccessMessages.OPERATION_COMPLETED,
  };
  if (data !== undefined) response.data = data;
  if (pagination !== undefined) response.pagination = pagination;
  return response;
}

function formatErrorResponse({ code, message, details }) {
  return {
    success: false,
    error: {
      code: code || ErrorCodes.INTERNAL_ERROR,
      message: message || 'An error occurred',
      details: details || null,
    },
  };
}

function generateRandomToken(length = 32) {
  return crypto.randomBytes(length).toString('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function calculateExpiry(hours) {
  return new Date(Date.now() + hours * 60 * 60 * 1000);
}

function sanitizeUser(user) {
  if (!user) return null;
  const { password_hash, ...safe } = user;
  return safe;
}

module.exports = {
  ErrorCodes,
  SuccessMessages,
  formatSuccessResponse,
  formatErrorResponse,
  generateRandomToken,
  hashToken,
  calculateExpiry,
  sanitizeUser,
};
