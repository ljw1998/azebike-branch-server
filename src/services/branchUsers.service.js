const supabase = require('../config/database');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { PAGINATION } = require('../config/constants');
const { NotFoundError, BadRequestError, ForbiddenError } = require('../utils/errors');

const SALT_ROUNDS = 10;

class BranchUsersService {
  _generateTempPassword(length = 10) {
    return crypto.randomBytes(length).toString('base64').slice(0, length).replace(/[^a-zA-Z0-9]/g, 'X');
  }

  async list(branchIds, { search, status, role_type, page = PAGINATION.DEFAULT_PAGE, limit = PAGINATION.DEFAULT_LIMIT } = {}) {
    const safeLimit = Math.min(limit, 100);
    const offset = (page - 1) * safeLimit;

    // Get user IDs assigned to these branches
    const { data: assignments } = await supabase
      .from('user_branch_assignments')
      .select('user_id')
      .in('branch_id', branchIds);
    const userIds = [...new Set((assignments || []).map(a => a.user_id))];
    if (userIds.length === 0) {
      return { data: [], pagination: { page, limit: safeLimit, totalItems: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false } };
    }

    let query = supabase
      .from('users')
      .select('id, email, full_name, phone, status, language_pref, geofence_exempt, must_change_password, created_at, roles:role_id(id, name, slug, role_type, is_system_role)', { count: 'exact' })
      .in('id', userIds);

    if (search) query = query.or(`full_name.ilike.%${search}%,email.ilike.%${search}%,phone.ilike.%${search}%`);
    if (status) query = query.eq('status', status);

    query = query.order('created_at', { ascending: false }).range(offset, offset + safeLimit - 1);

    const { data, error, count } = await query;
    if (error) throw error;

    const totalPages = Math.ceil(count / safeLimit);
    return {
      data: data || [],
      pagination: { page, limit: safeLimit, totalItems: count, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    };
  }

  async getById(userId, branchIds) {
    const { data: user, error } = await supabase
      .from('users')
      .select('id, email, full_name, phone, status, language_pref, geofence_exempt, must_change_password, created_at, roles:role_id(id, name, slug, role_type, is_system_role)')
      .eq('id', userId)
      .single();

    if (error || !user) throw new NotFoundError('User not found');

    // Verify user is in one of the managing user's branches
    const { data: assignments } = await supabase
      .from('user_branch_assignments')
      .select('branch_id, is_primary')
      .eq('user_id', userId);

    const userBranchIds = (assignments || []).map(a => a.branch_id);
    const hasOverlap = userBranchIds.some(id => branchIds.includes(id));
    if (!hasOverlap) throw new NotFoundError('User not found');

    return { ...user, branch_assignments: assignments || [] };
  }

  async create(userData, createdBy, branchId) {
    const { email, full_name, phone, role_id, language_pref } = userData;

    // Validate role is branch type and not system role
    const { data: role } = await supabase
      .from('roles')
      .select('id, role_type, is_system_role')
      .eq('id', role_id)
      .single();

    if (!role || role.role_type !== 'branch') {
      throw new BadRequestError('Can only assign branch-type roles');
    }

    // Check email uniqueness
    const { data: existing } = await supabase
      .from('users')
      .select('id')
      .eq('email', email.toLowerCase())
      .single();

    if (existing) throw new BadRequestError('Email already exists');

    // Generate temp password
    const tempPassword = this._generateTempPassword();
    const passwordHash = await bcrypt.hash(tempPassword, SALT_ROUNDS);

    // Create user
    const { data: user, error } = await supabase
      .from('users')
      .insert({
        email: email.toLowerCase(),
        full_name,
        phone: phone || null,
        password_hash: passwordHash,
        role_id,
        status: 'active',
        language_pref: language_pref || 'en',
        must_change_password: true,
        created_by: createdBy,
      })
      .select()
      .single();

    if (error) throw error;

    // Assign to branch
    const { error: assignError } = await supabase
      .from('user_branch_assignments')
      .insert({ user_id: user.id, branch_id: branchId, is_primary: true });

    if (assignError) throw assignError;

    return { user, tempPassword };
  }

  async update(userId, userData, branchIds) {
    await this.getById(userId, branchIds); // Verify access

    const updates = {};
    if (userData.full_name !== undefined) updates.full_name = userData.full_name;
    if (userData.phone !== undefined) updates.phone = userData.phone;
    if (userData.language_pref !== undefined) updates.language_pref = userData.language_pref;
    if (userData.status !== undefined) updates.status = userData.status;

    if (Object.keys(updates).length === 0) {
      throw new BadRequestError('No valid fields to update');
    }

    updates.updated_at = new Date().toISOString();

    const { data, error } = await supabase
      .from('users')
      .update(updates)
      .eq('id', userId)
      .select()
      .single();

    if (error) throw error;

    // If deactivating, revoke all refresh tokens
    if (updates.status === 'inactive') {
      await supabase
        .from('refresh_tokens')
        .update({ revoked: true })
        .eq('user_id', userId);
    }

    return data;
  }

  async resetPassword(userId, branchIds) {
    await this.getById(userId, branchIds); // Verify access

    const tempPassword = this._generateTempPassword();
    const passwordHash = await bcrypt.hash(tempPassword, SALT_ROUNDS);

    const { error } = await supabase
      .from('users')
      .update({
        password_hash: passwordHash,
        must_change_password: true,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId);

    if (error) throw error;

    // Revoke all refresh tokens
    await supabase
      .from('refresh_tokens')
      .update({ revoked: true })
      .eq('user_id', userId);

    return { tempPassword };
  }
}

module.exports = new BranchUsersService();
