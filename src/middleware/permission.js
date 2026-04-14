const { ForbiddenError } = require('../utils/errors');

/**
 * Require a specific permission. Branch Owner (is_system_role) bypasses.
 */
function requirePermission(permission) {
  return (req, res, next) => {
    const user = req.user;

    // Branch Owner (system role) bypasses permission checks
    if (user.isSystemRole) {
      return next();
    }

    if (!user.permissions || !user.permissions.includes(permission)) {
      return next(
        new ForbiddenError(`Missing required permission: ${permission}`)
      );
    }

    next();
  };
}

/**
 * Require ALL of the specified permissions.
 */
function requireAllPermissions(permissions) {
  return (req, res, next) => {
    const user = req.user;

    if (user.isSystemRole) {
      return next();
    }

    const missing = permissions.filter(
      (p) => !user.permissions || !user.permissions.includes(p)
    );

    if (missing.length > 0) {
      return next(
        new ForbiddenError(`Missing required permissions: ${missing.join(', ')}`)
      );
    }

    next();
  };
}

/**
 * Require ANY of the specified permissions.
 */
function requireAnyPermission(permissions) {
  return (req, res, next) => {
    const user = req.user;

    if (user.isSystemRole) {
      return next();
    }

    const hasAny = permissions.some(
      (p) => user.permissions && user.permissions.includes(p)
    );

    if (!hasAny) {
      return next(
        new ForbiddenError(
          `Requires one of: ${permissions.join(', ')}`
        )
      );
    }

    next();
  };
}

/**
 * Enforce branch access — the requested branch_id must be in the user's assigned branches.
 * Extracts branch_id from req.params, req.body, or req.query (in that order).
 */
function requireBranchAccess(req, res, next) {
  const user = req.user;

  // Branch Owner (system role) with multiple branches — still validate if branch_id provided
  const branchId =
    req.params.branch_id || req.params.branchId ||
    req.body.branch_id || req.body.branchId ||
    req.query.branch_id || req.query.branchId;

  if (!branchId) {
    // No branch_id in request — controller should use user's primary branch
    return next();
  }

  if (!user.branchIds || !user.branchIds.includes(branchId)) {
    return next(
      new ForbiddenError('You do not have access to this branch')
    );
  }

  next();
}

module.exports = {
  requirePermission,
  requireAllPermissions,
  requireAnyPermission,
  requireBranchAccess,
};
