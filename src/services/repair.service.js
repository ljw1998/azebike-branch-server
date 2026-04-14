const supabase = require('../config/database');
const { PAGINATION } = require('../config/constants');
const { NotFoundError, BadRequestError } = require('../utils/errors');
const notificationsService = require('./notifications.service');

class RepairService {
  async generateRepairRef() {
    const year = new Date().getFullYear();
    const prefix = `RO-${year}-`;

    const { data } = await supabase
      .from('repair_orders')
      .select('repair_ref')
      .like('repair_ref', `${prefix}%`)
      .order('repair_ref', { ascending: false })
      .limit(1);

    let nextNum = 1;
    if (data && data.length > 0) {
      const lastNum = parseInt(data[0].repair_ref.replace(prefix, ''), 10);
      nextNum = lastNum + 1;
    }
    return `${prefix}${String(nextNum).padStart(4, '0')}`;
  }

  async getTabCounts(branchId, { search } = {}) {
    let query = supabase
      .from('repair_orders')
      .select('status')
      .eq('branch_id', branchId);

    if (search) query = query.ilike('repair_ref', `%${search}%`);

    const { data, error } = await query;
    if (error) throw error;

    const counts = {};
    for (const row of (data || [])) {
      counts[row.status] = (counts[row.status] || 0) + 1;
    }
    return counts;
  }

  async listRepairs(branchId, { status, search, page, limit } = {}) {
    page = page || PAGINATION.DEFAULT_PAGE;
    limit = Math.min(limit || PAGINATION.DEFAULT_LIMIT, PAGINATION.MAX_LIMIT);
    const offset = (page - 1) * limit;

    let query = supabase
      .from('repair_orders')
      .select(
        `*,
         customers:customer_id(id, name, phone),
         assigned_driver:assigned_driver_id(id, full_name)`,
        { count: 'exact' }
      )
      .eq('branch_id', branchId);

    if (status) {
      const statuses = status.split(',').map((s) => s.trim()).filter(Boolean);
      if (statuses.length === 1) query = query.eq('status', statuses[0]);
      else if (statuses.length > 1) query = query.in('status', statuses);
    }
    if (search) query = query.ilike('repair_ref', `%${search}%`);

    query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1);

    const { data, error, count } = await query;
    if (error) throw error;

    const totalPages = Math.ceil(count / limit);
    return {
      repairs: data || [],
      pagination: { page, limit, totalItems: count, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    };
  }

  async getRepair(repairId, branchId) {
    const { data, error } = await supabase
      .from('repair_orders')
      .select(
        `*,
         branches:branch_id(id, name, code, billing_mode, address, postcode, city, state, gps_lat, gps_lng),
         customers:customer_id(id, name, phone, email, address, address_postcode, address_city, address_state, address_gps_lat, address_gps_lng),
         assigned_driver:assigned_driver_id(id, full_name),
         created_by_user:created_by(id, full_name)`
      )
      .eq('id', repairId)
      .eq('branch_id', branchId)
      .single();

    if (error || !data) throw new NotFoundError('Repair order not found');

    // Fetch quotations linked to this repair order
    const { data: quotations } = await supabase
      .from('quotations')
      .select('id, quotation_number, status, total_amount, is_invoiced, created_at')
      .eq('source_type', 'repair_order')
      .eq('source_id', repairId)
      .order('created_at', { ascending: false });

    // Fetch status log
    const { data: statusLog } = await supabase
      .from('order_status_log')
      .select('*, changed_by_user:changed_by(id, full_name)')
      .eq('order_id', repairId)
      .eq('order_type', 'repair')
      .order('changed_at', { ascending: false });

    return { ...data, quotations: quotations || [], status_log: statusLog || [] };
  }

  async createRepair(branchId, userId, data) {
    const repairRef = await this.generateRepairRef();

    // If location type is branch, auto-fill address from branch record
    let locAddress = data.repair_location_address || null;
    let locPostcode = data.repair_location_postcode || '';
    let locCity = data.repair_location_city || '';
    let locState = data.repair_location_state || null;
    let locLat = data.repair_location_gps_lat || null;
    let locLng = data.repair_location_gps_lng || null;

    if (data.repair_location_type === 'branch' || !locAddress) {
      const { data: branch } = await supabase
        .from('branches')
        .select('address, postcode, city, state, gps_lat, gps_lng')
        .eq('id', branchId)
        .single();
      if (branch) {
        locAddress = locAddress || branch.address || '';
        locPostcode = locPostcode || branch.postcode || '';
        locCity = locCity || branch.city || '';
        locState = locState || branch.state || null;
        locLat = locLat || branch.gps_lat || null;
        locLng = locLng || branch.gps_lng || null;
      }
    }

    const { data: repair, error } = await supabase
      .from('repair_orders')
      .insert({
        repair_ref: repairRef,
        branch_id: branchId,
        customer_id: data.customer_id || null,
        status: 'new_request',
        issue_description: data.issue_description,
        repair_location_type: data.repair_location_type || 'branch',
        repair_location_address: locAddress,
        repair_location_gps_lat: locLat,
        repair_location_gps_lng: locLng,
        repair_location_postcode: locPostcode,
        repair_location_city: locCity,
        repair_location_state: locState,
        return_required: data.return_required !== undefined ? data.return_required : null,
        suggested_appointment_date: data.suggested_appointment_date || null,
        suggested_appointment_time_slot: data.suggested_appointment_time_slot || null,
        photos: data.photos || null,
        repair_path: data.repair_path || null,
        requires_quotation: data.requires_quotation !== undefined ? data.requires_quotation : true,
        skip_quotation_reason: data.skip_quotation_reason || null,
        created_by: userId,
      })
      .select()
      .single();

    if (error) throw error;

    // Audit-trail entry so admin's status history shows that branch created the repair.
    await supabase.from('order_status_log').insert({
      order_id: repair.id,
      order_type: 'repair',
      from_status: null,
      to_status: 'new_request',
      changed_by: userId,
      notes: 'Created by branch',
    });

    // Notify: HQ repair managers so they can triage + assign a driver
    try {
      const hqUsers = await notificationsService.findAdminUsersWithPermission('repair_orders.manage');
      await notificationsService.notify({
        recipients: hqUsers,
        type: 'repair_created',
        title: 'New Repair Order Created',
        message: `${repairRef} has been created by branch and awaits triage.`,
        referenceId: repair.id,
        referenceType: 'repair_order',
        actorId: userId,
      });
    } catch (e) {
      console.error('[repair.createRepair] notify failed:', e.message);
    }

    return repair;
  }

  async updateRepair(repairId, branchId, userId, data) {
    const { data: repair, error } = await supabase
      .from('repair_orders')
      .select('id, status, branch_id')
      .eq('id', repairId)
      .eq('branch_id', branchId)
      .single();

    if (error || !repair) throw new NotFoundError('Repair order not found');

    if (repair.status !== 'new_request') {
      throw new BadRequestError(`Repair order cannot be edited in ${repair.status} status`);
    }

    const allowedFields = [
      'customer_id', 'issue_description', 'repair_location_type', 'repair_location_address',
      'repair_location_gps_lat', 'repair_location_gps_lng',
      'repair_location_postcode', 'repair_location_city', 'repair_location_state',
      'suggested_appointment_date', 'suggested_appointment_time_slot',
      'photos', 'repair_path', 'requires_quotation', 'skip_quotation_reason',
      'return_required',
    ];
    const filtered = {};
    for (const key of allowedFields) {
      if (data[key] !== undefined) {
        filtered[key] = data[key];
      }
    }

    if (Object.keys(filtered).length === 0) {
      throw new BadRequestError('No valid fields to update');
    }

    // Validate skip_quotation_reason is required when requires_quotation = false
    if (filtered.requires_quotation === false && !filtered.skip_quotation_reason && !data.skip_quotation_reason) {
      throw new BadRequestError('Skip quotation reason is required when requires_quotation is false');
    }

    filtered.updated_at = new Date().toISOString();

    const { error: updateError } = await supabase
      .from('repair_orders')
      .update(filtered)
      .eq('id', repairId);

    if (updateError) throw updateError;

    // Audit-trail entry so admin's status history shows that branch made an edit.
    await supabase.from('order_status_log').insert({
      order_id: repairId,
      order_type: 'repair',
      from_status: repair.status,
      to_status: repair.status,
      changed_by: userId,
      notes: 'Branch edited repair details',
    });

    return this.getRepair(repairId, branchId);
  }

  async cancelRepair(repairId, branchId, userId, notes) {
    const { data: repair, error } = await supabase
      .from('repair_orders')
      .select('id, status, repair_ref, created_by')
      .eq('id', repairId)
      .eq('branch_id', branchId)
      .single();

    if (error || !repair) throw new NotFoundError('Repair order not found');

    const cancellableStatuses = ['new_request', 'pickup_assigned', 'customer_no_show', 'quotation_pending'];
    if (!cancellableStatuses.includes(repair.status)) {
      throw new BadRequestError(`Cannot cancel repair order in ${repair.status} status. Please contact admin.`);
    }

    const { error: updateError } = await supabase
      .from('repair_orders')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('id', repairId);

    if (updateError) throw updateError;

    // Log status change
    await supabase.from('order_status_log').insert({
      order_id: repairId,
      order_type: 'repair',
      from_status: repair.status,
      to_status: 'cancelled',
      changed_by: userId,
      notes: notes || 'Cancelled by branch',
    });

    // Notify: HQ repair managers + branch creator
    try {
      const hqUsers = await notificationsService.findAdminUsersWithPermission('repair_orders.manage');
      const recipients = [...new Set([repair.created_by, ...hqUsers])];
      await notificationsService.notify({
        recipients,
        type: 'repair_cancelled',
        title: 'Repair Order Cancelled',
        message: `${repair.repair_ref} has been cancelled by branch.${notes ? ` Reason: ${notes}` : ''}`,
        referenceId: repairId,
        referenceType: 'repair_order',
        actorId: userId,
      });
    } catch (e) {
      console.error('[repair.cancelRepair] notify failed:', e.message);
    }

    // Auto-cancel linked non-terminal quotations
    const { data: quotations } = await supabase
      .from('quotations')
      .select('id, status')
      .eq('source_type', 'repair_order')
      .eq('source_id', repairId)
      .not('status', 'in', '("cancelled","rejected")');

    if (quotations && quotations.length > 0) {
      const quotationIds = quotations.map((q) => q.id);
      await supabase
        .from('quotations')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .in('id', quotationIds);
    }

    return this.getRepair(repairId, branchId);
  }
}

module.exports = new RepairService();
