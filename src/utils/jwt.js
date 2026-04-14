const jwt = require('jsonwebtoken');
const { JWT_EXPIRY } = require('../config/constants');

function generateTokens(user) {
  const accessPayload = {
    user_id: user.id,
    user_type: 'branch',
    email: user.email,
    full_name: user.full_name,
    permissions: user.permissions || [],
    roles: user.roles || [],
    branch_ids: user.branch_ids || [],
    primary_branch_id: user.primary_branch_id || null,
  };

  const accessToken = jwt.sign(accessPayload, process.env.JWT_SECRET, {
    expiresIn: JWT_EXPIRY.ACCESS_TOKEN,
  });

  const refreshPayload = {
    user_id: user.id,
  };

  const refreshToken = jwt.sign(refreshPayload, process.env.REFRESH_TOKEN_SECRET, {
    expiresIn: JWT_EXPIRY.REFRESH_TOKEN,
  });

  return { accessToken, refreshToken };
}

function verifyAccessToken(token) {
  return jwt.verify(token, process.env.JWT_SECRET);
}

function verifyRefreshToken(token) {
  return jwt.verify(token, process.env.REFRESH_TOKEN_SECRET);
}

function getAccessTokenExpirySeconds() {
  const expiry = JWT_EXPIRY.ACCESS_TOKEN;
  if (typeof expiry === 'number') return expiry;
  const match = expiry.match(/^(\d+)(s|m|h|d)$/);
  if (!match) return 900; // default 15m
  const value = parseInt(match[1], 10);
  const unit = match[2];
  switch (unit) {
    case 's': return value;
    case 'm': return value * 60;
    case 'h': return value * 3600;
    case 'd': return value * 86400;
    default: return 900;
  }
}

module.exports = {
  generateTokens,
  verifyAccessToken,
  verifyRefreshToken,
  getAccessTokenExpirySeconds,
};
