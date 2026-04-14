const supabase = require('../config/database');
const { PAGINATION } = require('../config/constants');
const { NotFoundError, BadRequestError } = require('../utils/errors');
const notificationsService = require('./notifications.service');

class QuotationsService {
  async getTabCounts(branchId, { search } = {}) {
    // Get repair order IDs for this branch
    const { data: branchRepairs } = await supabase
      .from('repair_orders')
      .select('id')
      .eq('branch_id', branchId);
    const roIds = (branchRepairs || []).map(r => r.id);
    if (roIds.length === 0) return {};

    let query = supabase
      .from('quotations')
      .select('status')
      .eq('source_type', 'repair_order')
      .in('source_id', roIds)
      .not('status', 'in', '("draft","pending_hq_approval")'); // Branch can't see draft/pending_hq

    if (search) query = query.ilike('quotation_number', `%${search}%`);

    const { data, error } = await query;
    if (error) throw error;

    const counts = {};
    for (const row of (data || [])) {
      counts[row.status] = (counts[row.status] || 0) + 1;
    }
    return counts;
  }

  async list(branchId, { page = PAGINATION.DEFAULT_PAGE, limit = PAGINATION.DEFAULT_LIMIT, status, search } = {}) {
    const safeLimit = Math.min(limit, 100);
    const offset = (page - 1) * safeLimit;

    // Get repair order IDs for this branch
    const { data: branchRepairs } = await supabase
      .from('repair_orders')
      .select('id')
      .eq('branch_id', branchId);
    const roIds = (branchRepairs || []).map(r => r.id);
    if (roIds.length === 0) {
      return { data: [], pagination: { page, limit: safeLimit, totalItems: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false } };
    }

    let query = supabase
      .from('quotations')
      .select('*', { count: 'exact' })
      .eq('source_type', 'repair_order')
      .in('source_id', roIds)
      .not('status', 'in', '("draft","pending_hq_approval")');

    if (status) {
      const statuses = status.split(',').map(s => s.trim()).filter(Boolean);
      if (statuses.length === 1) query = query.eq('status', statuses[0]);
      else if (statuses.length > 1) query = query.in('status', statuses);
    }

    if (search) query = query.ilike('quotation_number', `%${search}%`);

    query = query.order('created_at', { ascending: false }).range(offset, offset + safeLimit - 1);

    const { data, error, count } = await query;
    if (error) throw error;

    // Enrich with repair order data (separate query — no FK on source_id)
    const enriched = [];
    for (const q of (data || [])) {
      const { data: ro } = await supabase
        .from('repair_orders')
        .select('id, repair_ref, branch_id, branches:branch_id(id, name, code), customers:customer_id(id, name)')
        .eq('id', q.source_id)
        .single();
      enriched.push({ ...q, repair_order: ro || null });
    }

    const totalPages = Math.ceil(count / safeLimit);
    return {
      data: enriched,
      pagination: { page, limit: safeLimit, totalItems: count, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    };
  }

  async getById(id, branchId) {
    const { data: quotation, error } = await supabase
      .from('quotations')
      .select('*')
      .eq('id', id)
      .single();

    if (error || !quotation) throw new NotFoundError('Quotation not found');
    if (['draft', 'pending_hq_approval'].includes(quotation.status)) throw new NotFoundError('Quotation not found');

    // Fetch repair order separately (no FK on source_id)
    const { data: ro } = await supabase
      .from('repair_orders')
      .select('id, repair_ref, branch_id, customers:customer_id(id, name, phone)')
      .eq('id', quotation.source_id)
      .single();

    if (!ro || ro.branch_id !== branchId) throw new NotFoundError('Quotation not found');
    quotation.repair_order = ro;

    // Fetch items
    const { data: items } = await supabase
      .from('quotation_items')
      .select('*')
      .eq('quotation_id', id)
      .order('created_at', { ascending: true });

    return { ...quotation, items: items || [] };
  }

  async approve(id, branchId, userId) {
    const quotation = await this.getById(id, branchId);
    if (quotation.status !== 'pending_branch_approval') {
      throw new BadRequestError(`Cannot approve quotation in ${quotation.status} status`);
    }
    if (quotation.is_invoiced) {
      throw new BadRequestError('Cannot approve an already invoiced quotation');
    }

    const { error } = await supabase
      .from('quotations')
      .update({
        status: 'approved',
        branch_approved_by: userId,
        branch_approved_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);

    if (error) throw error;

    // Notify: HQ quotation managers + invoice managers (per_order billing generates an invoice)
    try {
      const [qUsers, invUsers] = await Promise.all([
        notificationsService.findAdminUsersWithPermission('quotations.manage'),
        notificationsService.findAdminUsersWithPermission('invoices.manage'),
      ]);
      const recipients = [...new Set([quotation.created_by, ...qUsers, ...invUsers])];
      await notificationsService.notify({
        recipients,
        type: 'order_status_changed',
        title: 'Quotation Approved',
        message: `${quotation.quotation_number || 'Quotation'} has been approved by branch.`,
        referenceId: id,
        referenceType: 'quotation',
        actorId: userId,
      });
    } catch (e) {
      console.error('[quotations.approve] notify failed:', e.message);
    }

    return this.getById(id, branchId);
  }

  async reject(id, branchId, userId, reason) {
    const quotation = await this.getById(id, branchId);
    if (quotation.status !== 'pending_branch_approval') {
      throw new BadRequestError(`Cannot reject quotation in ${quotation.status} status`);
    }
    if (!reason || !reason.trim()) {
      throw new BadRequestError('Rejection reason is required');
    }

    const { error } = await supabase
      .from('quotations')
      .update({
        status: 'rejected',
        branch_rejected_by: userId,
        branch_rejected_at: new Date().toISOString(),
        branch_rejection_reason: reason.trim(),
        updated_at: new Date().toISOString(),
      })
      .eq('id', id);

    if (error) throw error;

    // Notify: quotation creator (HQ or Driver) so they can revise
    try {
      const qManagers = await notificationsService.findAdminUsersWithPermission('quotations.manage');
      const recipients = [...new Set([quotation.created_by, ...qManagers])];
      await notificationsService.notify({
        recipients,
        type: 'quotation_rejected',
        title: 'Quotation Rejected',
        message: `${quotation.quotation_number || 'Quotation'} was rejected by branch. Reason: ${reason.trim()}`,
        referenceId: id,
        referenceType: 'quotation',
        actorId: userId,
      });
    } catch (e) {
      console.error('[quotations.reject] notify failed:', e.message);
    }

    return this.getById(id, branchId);
  }
}

module.exports = new QuotationsService();
