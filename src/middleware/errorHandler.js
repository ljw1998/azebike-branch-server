const { formatErrorResponse, ErrorCodes } = require('../utils/helpers');

const errorNameToCode = {
  ValidationError: ErrorCodes.VALIDATION_ERROR,
  UnauthorizedError: ErrorCodes.UNAUTHORIZED,
  ForbiddenError: ErrorCodes.FORBIDDEN,
  NotFoundError: ErrorCodes.NOT_FOUND,
  ConflictError: ErrorCodes.CONFLICT,
  BadRequestError: ErrorCodes.INVALID_INPUT,
  JsonWebTokenError: ErrorCodes.INVALID_TOKEN,
  TokenExpiredError: ErrorCodes.TOKEN_EXPIRED,
};

function errorHandler(err, req, res, _next) {
  const statusCode = parseInt(err.statusCode, 10) || 500;
  const errorCode = errorNameToCode[err.name] || ErrorCodes.INTERNAL_ERROR;

  if (process.env.NODE_ENV === 'development') {
    console.error('Error:', err.message);
    if (statusCode === 500) {
      console.error(err.stack);
    }
  }

  res.status(statusCode).json(
    formatErrorResponse({
      code: errorCode,
      message: err.message || 'An unexpected error occurred',
      details: err.details || null,
    })
  );
}

module.exports = errorHandler;
