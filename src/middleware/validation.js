const { validationResult } = require('express-validator');
const { formatErrorResponse, ErrorCodes } = require('../utils/helpers');

function validate(req, res, next) {
  const errors = validationResult(req);

  if (!errors.isEmpty()) {
    const details = errors.array().map((err) => ({
      field: err.path,
      message: err.msg,
      value: err.value,
    }));

    return res.status(400).json(
      formatErrorResponse({
        code: ErrorCodes.VALIDATION_ERROR,
        message: 'Validation failed',
        details,
      })
    );
  }

  next();
}

module.exports = { validate };
