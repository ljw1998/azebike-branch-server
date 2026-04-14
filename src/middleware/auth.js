const { verifyAccessToken } = require('../utils/jwt');
const { UnauthorizedError, ForbiddenError, BadRequestError } = require('../utils/errors');
const supabase = require('../config/database');

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function fetchUserWithPermissions(userId) {
  // Fetch user
  const { data: user, error: userError } = await supabase
    .from('users')
    .select('id, email, full_name, phone, status, language_pref, must_change_password')
    .eq('id', userId)
    .single();

  if (userError || !user) {
    throw new UnauthorizedError('User not found');
  }

  if (user.status !== 'active') {
    throw new UnauthorizedError('Account is disabled');
  }

  // Fetch permissions and role info from view
  const { data: permData, error: permError } = await supabase
    .from('v_user_permissions')
    .select('role_id, role_name, role_slug, role_type, is_system_role, permissions, roles')
    .eq('user_id', userId)
    .single();

  if (permError || !permData) {
    throw new UnauthorizedError('Unable to fetch user permissions');
  }

  // Branch server only accepts branch role_type
  if (permData.role_type !== 'branch') {
    throw new ForbiddenError('Please use the correct portal for your role');
  }

  // Fetch branch assignments
  const { data: branches, error: branchError } = await supabase
    .from('user_branch_assignments')
    .select('branch_id, is_primary')
    .eq('user_id', userId);

  if (branchError) {
    throw new UnauthorizedError('Unable to fetch branch assignments');
  }

  const branchIds = (branches || []).map((b) => b.branch_id);
  const primaryBranch = (branches || []).find((b) => b.is_primary);

  return {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    phone: user.phone,
    languagePref: user.language_pref,
    mustChangePassword: user.must_change_password,
    roleId: permData.role_id,
    roleName: permData.role_name,
    roleSlug: permData.role_slug,
    roleType: permData.role_type,
    isSystemRole: permData.is_system_role,
    permissions: permData.permissions || [],
    roles: permData.roles || [],
    branchIds,
    primaryBranchId: primaryBranch ? primaryBranch.branch_id : null,
  };
}

async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
      throw new UnauthorizedError('No authorization token provided');
    }

    let userId;

    // Dev mode: "Dev <user_id>" or "Bearer dev:<user_id>"
    if (authHeader.startsWith('Dev ')) {
      if (process.env.NODE_ENV !== 'development') {
        throw new UnauthorizedError('Dev auth not allowed in production');
      }
      userId = authHeader.substring(4).trim();
    } else if (authHeader.startsWith('Bearer dev:')) {
      if (process.env.NODE_ENV !== 'development') {
        throw new UnauthorizedError('Dev auth not allowed in production');
      }
      userId = authHeader.substring(11).trim();
    } else if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7).trim();

      // In development, a raw UUID is treated as dev auth
      if (process.env.NODE_ENV === 'development' && UUID_REGEX.test(token)) {
        userId = token;
      } else {
        // Verify JWT
        const payload = verifyAccessToken(token);
        if (payload.user_type !== 'branch') {
          throw new ForbiddenError('Invalid token type for branch server');
        }
        userId = payload.user_id;
      }
    } else {
      throw new UnauthorizedError('Invalid authorization format');
    }

    if (!userId || !UUID_REGEX.test(userId)) {
      throw new UnauthorizedError('Invalid user identifier');
    }

    const user = await fetchUserWithPermissions(userId);

    // Allow branch switching via X-Branch-Id header.
    // Reject the literal string "null" (defensive — happens when the front end
    // accidentally serializes a null branchId into the header value).
    const requestedBranchId = req.headers['x-branch-id'];
    if (requestedBranchId && requestedBranchId !== 'null' && requestedBranchId !== 'undefined') {
      if (!user.branchIds.includes(requestedBranchId)) {
        throw new ForbiddenError('You do not have access to the requested branch');
      }
      user.primaryBranchId = requestedBranchId;
    }

    // Reject requests where we still have no branch context, EXCEPT for auth routes
    // which only need the user identity (e.g. /auth/me, /auth/change-password).
    // Without this guard, downstream queries do `.eq('branch_id', null)` which Postgres
    // rejects with `invalid input syntax for type uuid: "null"` and surfaces as a 500.
    const isAuthRoute = req.baseUrl?.endsWith('/auth') || req.originalUrl?.includes('/auth/');
    if (!isAuthRoute && (!user.primaryBranchId || !UUID_REGEX.test(user.primaryBranchId))) {
      throw new BadRequestError('Your account has no branch assignment. Please contact your administrator.');
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return next(new UnauthorizedError('Token expired'));
    }
    if (error.name === 'JsonWebTokenError') {
      return next(new UnauthorizedError('Invalid token'));
    }
    next(error);
  }
}

module.exports = { authenticate };
