const bcrypt = require('bcrypt');
const supabase = require('../config/database');
const { sendEmail } = require('../config/email');
const { generateTokens, verifyRefreshToken, getAccessTokenExpirySeconds } = require('../utils/jwt');
const { generateRandomToken, hashToken, calculateExpiry, sanitizeUser } = require('../utils/helpers');
const { PASSWORD_RESET_EXPIRY_HOURS } = require('../config/constants');
const {
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  BadRequestError,
  ConflictError,
} = require('../utils/errors');

class AuthService {
  async login(email, password) {
    // Find user by email
    const { data: user, error: userError } = await supabase
      .from('users')
      .select('id, email, password_hash, full_name, phone, status, language_pref, must_change_password, role_id')
      .eq('email', email.toLowerCase())
      .single();

    if (userError || !user) {
      throw new UnauthorizedError('Invalid email or password');
    }

    if (user.status !== 'active') {
      throw new UnauthorizedError('Account is disabled');
    }

    // Check role_type
    const { data: role, error: roleError } = await supabase
      .from('roles')
      .select('id, name, slug, role_type, is_system_role')
      .eq('id', user.role_id)
      .single();

    if (roleError || !role) {
      throw new UnauthorizedError('Invalid user role');
    }

    if (role.role_type !== 'branch') {
      throw new ForbiddenError('Please use the correct portal for your role');
    }

    // Verify password
    const isValid = await bcrypt.compare(password, user.password_hash);
    if (!isValid) {
      throw new UnauthorizedError('Invalid email or password');
    }

    // Fetch permissions
    const { data: permData } = await supabase
      .from('v_user_permissions')
      .select('permissions, roles')
      .eq('user_id', user.id)
      .single();

    // Fetch branch assignments — also pull the branch names so the login response
    // can return a full `branches` array (matching the /auth/me shape) and AppHeader
    // can render the branch label immediately on first login.
    const { data: branches } = await supabase
      .from('user_branch_assignments')
      .select('branch_id, is_primary, branches:branch_id(id, name, code, address, gps_lat, gps_lng)')
      .eq('user_id', user.id);

    const branchList = (branches || []).map((b) => ({
      id: b.branch_id,
      name: b.branches?.name || '',
      code: b.branches?.code || '',
      address: b.branches?.address || '',
      gps_lat: b.branches?.gps_lat || null,
      gps_lng: b.branches?.gps_lng || null,
      isPrimary: b.is_primary,
    }));
    const branchIds = branchList.map((b) => b.id);
    const primaryBranch = branchList.find((b) => b.isPrimary);

    // Generate tokens
    const tokenUser = {
      id: user.id,
      email: user.email,
      full_name: user.full_name,
      permissions: permData?.permissions || [],
      roles: permData?.roles || [],
      branch_ids: branchIds,
      primary_branch_id: primaryBranch ? primaryBranch.id : null,
    };

    const { accessToken, refreshToken } = generateTokens(tokenUser);

    // Store hashed refresh token
    const hashedRefreshToken = hashToken(refreshToken);
    await supabase.from('refresh_tokens').insert({
      user_id: user.id,
      token: hashedRefreshToken,
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      revoked: false,
    });

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        phone: user.phone,
        languagePref: user.language_pref,
        mustChangePassword: user.must_change_password,
        roleName: role.name,
        roleSlug: role.slug,
        permissions: permData?.permissions || [],
        roles: permData?.roles || [],
        branchIds,
        branches: branchList,
        primaryBranchId: primaryBranch ? primaryBranch.id : null,
        primaryBranchName: primaryBranch ? primaryBranch.name : null,
      },
      accessToken,
      refreshToken,
      expiresIn: getAccessTokenExpirySeconds(),
    };
  }

  async logout(userId, refreshToken) {
    if (refreshToken) {
      const hashedToken = hashToken(refreshToken);
      await supabase
        .from('refresh_tokens')
        .update({ revoked: true })
        .eq('user_id', userId)
        .eq('token', hashedToken);
    }
  }

  async refreshToken(token) {
    // Verify the refresh token JWT
    let payload;
    try {
      payload = verifyRefreshToken(token);
    } catch {
      throw new UnauthorizedError('Invalid refresh token');
    }

    // Find the stored token
    const hashedToken = hashToken(token);
    const { data: storedToken, error } = await supabase
      .from('refresh_tokens')
      .select('id, user_id, revoked, expires_at')
      .eq('token', hashedToken)
      .eq('user_id', payload.user_id)
      .single();

    if (error || !storedToken) {
      throw new UnauthorizedError('Refresh token not found');
    }

    if (storedToken.revoked) {
      throw new UnauthorizedError('Refresh token has been revoked');
    }

    if (new Date(storedToken.expires_at) < new Date()) {
      throw new UnauthorizedError('Refresh token has expired');
    }

    // Revoke old token
    await supabase
      .from('refresh_tokens')
      .update({ revoked: true })
      .eq('id', storedToken.id);

    // Fetch user data for new token
    const { data: user } = await supabase
      .from('users')
      .select('id, email, full_name, phone, status, language_pref, must_change_password')
      .eq('id', payload.user_id)
      .single();

    if (!user || user.status !== 'active') {
      throw new UnauthorizedError('User not found or disabled');
    }

    const { data: permData } = await supabase
      .from('v_user_permissions')
      .select('role_name, role_slug, role_type, permissions, roles')
      .eq('user_id', user.id)
      .single();

    if (permData?.role_type !== 'branch') {
      throw new ForbiddenError('Please use the correct portal for your role');
    }

    const { data: branches } = await supabase
      .from('user_branch_assignments')
      .select('branch_id, is_primary')
      .eq('user_id', user.id);

    const branchIds = (branches || []).map((b) => b.branch_id);
    const primaryBranch = (branches || []).find((b) => b.is_primary);

    const tokenUser = {
      id: user.id,
      email: user.email,
      full_name: user.full_name,
      permissions: permData?.permissions || [],
      roles: permData?.roles || [],
      branch_ids: branchIds,
      primary_branch_id: primaryBranch ? primaryBranch.branch_id : null,
    };

    const { accessToken, refreshToken: newRefreshToken } = generateTokens(tokenUser);

    // Store new hashed refresh token
    const hashedNewToken = hashToken(newRefreshToken);
    await supabase.from('refresh_tokens').insert({
      user_id: user.id,
      token: hashedNewToken,
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      revoked: false,
    });

    return {
      accessToken,
      refreshToken: newRefreshToken,
      expiresIn: getAccessTokenExpirySeconds(),
    };
  }

  async forgotPassword(email) {
    const { data: user } = await supabase
      .from('users')
      .select('id, email, full_name')
      .eq('email', email.toLowerCase())
      .single();

    // Always return success (don't reveal if email exists)
    if (!user) return;

    const token = generateRandomToken();
    const hashedToken = hashToken(token);

    await supabase.from('password_reset_tokens').insert({
      user_id: user.id,
      token: hashedToken,
      expires_at: calculateExpiry(PASSWORD_RESET_EXPIRY_HOURS).toISOString(),
      used: false,
    });

    const resetUrl = `${process.env.PASSWORD_RESET_URL}?token=${token}`;

    const subject = 'AZ E-Bike Branch Portal - Password Reset';
    const text = `Hello ${user.full_name || ''},\n\nYou requested a password reset for your AZ E-Bike Branch Portal account. Click the link below to reset your password:\n\n${resetUrl}\n\nThis link expires in ${PASSWORD_RESET_EXPIRY_HOURS} hour(s).\n\nIf you did not request this, please ignore this email.\n\nRegards,\nAZ E-Bike Branch Portal`;
    const html = `
      <p>Hello ${user.full_name || ''},</p>
      <p>You requested a password reset for your AZ E-Bike Branch Portal account. Click the link below to reset your password:</p>
      <p><a href="${resetUrl}">Reset Password</a></p>
      <p>This link expires in ${PASSWORD_RESET_EXPIRY_HOURS} hour(s).</p>
      <p>If you did not request this, please ignore this email.</p>
      <p>Regards,<br/>AZ E-Bike Branch Portal</p>
    `;

    try {
      await sendEmail('AZ E-Bike Branch Portal', user.email, subject, text, html);
    } catch (error) {
      console.error('Failed to send password reset email:', error.message);
      // Don't throw - we don't want to reveal email existence
    }
  }

  async resetPassword(token, newPassword) {
    const hashedToken = hashToken(token);

    const { data: resetToken, error } = await supabase
      .from('password_reset_tokens')
      .select('id, user_id, expires_at, used')
      .eq('token', hashedToken)
      .single();

    if (error || !resetToken) {
      throw new BadRequestError('Invalid or expired reset token');
    }

    if (resetToken.used) {
      throw new BadRequestError('Reset token has already been used');
    }

    if (new Date(resetToken.expires_at) < new Date()) {
      throw new BadRequestError('Reset token has expired');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);

    await supabase
      .from('users')
      .update({ password_hash: passwordHash, must_change_password: false })
      .eq('id', resetToken.user_id);

    await supabase
      .from('password_reset_tokens')
      .update({ used: true })
      .eq('id', resetToken.id);

    // Revoke all refresh tokens for security
    await supabase
      .from('refresh_tokens')
      .update({ revoked: true })
      .eq('user_id', resetToken.user_id);
  }

  async changePassword(userId, currentPassword, newPassword) {
    const { data: user } = await supabase
      .from('users')
      .select('id, password_hash')
      .eq('id', userId)
      .single();

    if (!user) {
      throw new NotFoundError('User not found');
    }

    const isValid = await bcrypt.compare(currentPassword, user.password_hash);
    if (!isValid) {
      throw new UnauthorizedError('Current password is incorrect');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);

    await supabase
      .from('users')
      .update({ password_hash: passwordHash, must_change_password: false })
      .eq('id', userId);

    // Revoke all refresh tokens
    await supabase
      .from('refresh_tokens')
      .update({ revoked: true })
      .eq('user_id', userId);
  }

  async forceChangePassword(userId, newPassword) {
    const { data: user } = await supabase
      .from('users')
      .select('id, must_change_password')
      .eq('id', userId)
      .single();

    if (!user) {
      throw new NotFoundError('User not found');
    }

    if (!user.must_change_password) {
      throw new BadRequestError('Password change is not required for this account');
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);

    const { error: updateError } = await supabase
      .from('users')
      .update({ password_hash: passwordHash, must_change_password: false })
      .eq('id', userId);

    if (updateError) {
      throw new BadRequestError('Failed to change password');
    }
  }

  async getProfile(userId) {
    const { data: user } = await supabase
      .from('users')
      .select('id, email, full_name, phone, language_pref, must_change_password')
      .eq('id', userId)
      .single();

    if (!user) {
      throw new NotFoundError('User not found');
    }

    const { data: permData } = await supabase
      .from('v_user_permissions')
      .select('role_name, role_slug, role_type, is_system_role, permissions, roles')
      .eq('user_id', userId)
      .single();

    const { data: branchAssignments } = await supabase
      .from('user_branch_assignments')
      .select('branch_id, is_primary, branches:branch_id(id, name, code, address, gps_lat, gps_lng)')
      .eq('user_id', userId);

    const branchList = (branchAssignments || []).map((b) => ({
      id: b.branch_id,
      name: b.branches?.name || '',
      code: b.branches?.code || '',
      address: b.branches?.address || '',
      gps_lat: b.branches?.gps_lat || null,
      gps_lng: b.branches?.gps_lng || null,
      isPrimary: b.is_primary,
    }));
    const branchIds = branchList.map((b) => b.id);
    const primaryBranch = branchList.find((b) => b.isPrimary);

    return {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      phone: user.phone,
      languagePref: user.language_pref,
      mustChangePassword: user.must_change_password,
      roleName: permData?.role_name,
      roleSlug: permData?.role_slug,
      isSystemRole: permData?.is_system_role,
      permissions: permData?.permissions || [],
      roles: permData?.roles || [],
      branchIds,
      branches: branchList,
      primaryBranchId: primaryBranch ? primaryBranch.id : null,
      primaryBranchName: primaryBranch ? primaryBranch.name : null,
    };
  }

  async updateProfile(userId, data) {
    const updates = {};
    if (data.full_name) updates.full_name = data.full_name;
    if (data.phone !== undefined) updates.phone = data.phone;

    if (Object.keys(updates).length === 0) {
      throw new BadRequestError('No fields to update');
    }

    const { error } = await supabase
      .from('users')
      .update(updates)
      .eq('id', userId);

    if (error) {
      throw new BadRequestError('Failed to update profile');
    }

    return this.getProfile(userId);
  }

  async updateLanguage(userId, languagePref) {
    const { error } = await supabase
      .from('users')
      .update({ language_pref: languagePref })
      .eq('id', userId);

    if (error) {
      throw new BadRequestError('Failed to update language preference');
    }

    return { languagePref };
  }
}

module.exports = new AuthService();
