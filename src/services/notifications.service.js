const supabase = require('../config/database');
const { PAGINATION } = require('../config/constants');
const { NotFoundError } = require('../utils/errors');

class NotificationsService {
  async list(userId, { page = PAGINATION.DEFAULT_PAGE, limit = PAGINATION.DEFAULT_LIMIT, is_read } = {}) {
    const offset = (page - 1) * limit;

    let query = supabase
      .from('notifications')
      .select('*', { count: 'exact' })
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (typeof is_read === 'boolean') {
      query = query.eq('is_read', is_read);
    }

    const { data, error, count } = await query;

    if (error) throw new Error(`Failed to fetch notifications: ${error.message}`);

    const totalItems = count || 0;
    const totalPages = Math.ceil(totalItems / limit);

    return {
      notifications: data,
      pagination: {
        page,
        limit,
        totalItems,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    };
  }

  async markAsRead(notificationId, userId) {
    // Verify ownership
    const { data: existing, error: fetchError } = await supabase
      .from('notifications')
      .select('id, user_id')
      .eq('id', notificationId)
      .single();

    if (fetchError && fetchError.code === 'PGRST116') {
      throw new NotFoundError('Notification not found');
    }
    if (fetchError) throw new Error(`Failed to fetch notification: ${fetchError.message}`);

    if (existing.user_id !== userId) {
      throw new NotFoundError('Notification not found');
    }

    const { data, error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('id', notificationId)
      .select()
      .single();

    if (error) throw new Error(`Failed to mark notification as read: ${error.message}`);
    return data;
  }

  async markAllAsRead(userId) {
    const { error } = await supabase
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', userId)
      .eq('is_read', false);

    if (error) throw new Error(`Failed to mark all notifications as read: ${error.message}`);
    return { message: 'All notifications marked as read' };
  }

  async getUnreadCount(userId) {
    const { count, error } = await supabase
      .from('notifications')
      .select('*', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('is_read', false);

    if (error) throw new Error(`Failed to get unread count: ${error.message}`);
    return count || 0;
  }

  // ── Recipient resolution ────────────────────────────────────────────────────

  /**
   * Find user IDs in the given branch who hold the specified permission.
   * Excludes inactive users and any user IDs in the `exclude` list (typically the actor).
   *
   * Uses two queries: (1) user_branch_assignments to get candidate users in the branch,
   * (2) v_user_permissions to filter by permission and active status.
   */
  async findBranchUsersWithPermission(branchId, permissionSlug, { exclude = [] } = {}) {
    if (!branchId || !permissionSlug) return [];

    const { data: assignments, error: assignError } = await supabase
      .from('user_branch_assignments')
      .select('user_id')
      .eq('branch_id', branchId);

    if (assignError || !assignments || assignments.length === 0) return [];

    const candidateIds = assignments
      .map((a) => a.user_id)
      .filter((id) => !exclude.includes(id));
    if (candidateIds.length === 0) return [];

    const { data: users, error: usersError } = await supabase
      .from('v_user_permissions')
      .select('user_id, permissions, status')
      .in('user_id', candidateIds)
      .eq('status', 'active')
      .contains('permissions', [permissionSlug]);

    if (usersError || !users) return [];
    return users.map((u) => u.user_id);
  }

  /**
   * Find HQ admin user IDs who hold the specified permission.
   * Used when the branch portal needs to push notifications back to HQ (e.g.,
   * "branch approved a purchase order, it's now in your queue").
   */
  async findAdminUsersWithPermission(permissionSlug, { exclude = [] } = {}) {
    if (!permissionSlug) return [];

    const { data: users, error } = await supabase
      .from('v_user_permissions')
      .select('user_id, permissions, status, role_type')
      .eq('role_type', 'admin')
      .eq('status', 'active')
      .contains('permissions', [permissionSlug]);

    if (error || !users) return [];
    return users
      .map((u) => u.user_id)
      .filter((id) => !exclude.includes(id));
  }

  /**
   * Persist a notification for each recipient. The actor is always stripped
   * from the recipient list so a user never receives their own notification.
   *
   * OneSignal push delivery is a TODO — intentionally omitted from this MVP
   * so the DB-first path can be tested in isolation.
   */
  async notify({ recipients = [], type, title, message, referenceId = null, referenceType = null, actorId = null }) {
    if (!type || !title) return { inserted: 0 };

    const uniqueRecipients = [...new Set(recipients.filter((id) => id && id !== actorId))];
    if (uniqueRecipients.length === 0) return { inserted: 0 };

    const rows = uniqueRecipients.map((user_id) => ({
      user_id,
      type,
      title,
      message: message || '',
      reference_id: referenceId,
      reference_type: referenceType,
      is_read: false,
    }));

    const { error } = await supabase.from('notifications').insert(rows);

    if (error) {
      // Do not throw — notification failures must never break the caller's flow.
      console.error('[notifications.notify] insert failed:', error.message);
      return { inserted: 0, error: error.message };
    }

    return { inserted: rows.length };
  }
}

module.exports = new NotificationsService();
