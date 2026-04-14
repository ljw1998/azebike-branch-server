const supabase = require('../config/database');
const { PAGINATION } = require('../config/constants');
const { NotFoundError, BadRequestError, ForbiddenError } = require('../utils/errors');
const { storageBuckets } = require('../config/storage');
const { generateFilename } = require('../middleware/upload.middleware');

class WalkinService {
  async listWalkins(branchId, { search, outcome, page, limit } = {}) {
    page = page || PAGINATION.DEFAULT_PAGE;
    limit = Math.min(limit || PAGINATION.DEFAULT_LIMIT, PAGINATION.MAX_LIMIT);
    const offset = (page - 1) * limit;

    let query = supabase
      .from('walkin_logs')
      .select(
        `id, customer_name, customer_phone, outcome, followup_date, followup_notified, notes, logged_at, test_drive_photo_url,
         branches:branch_id(id, name),
         channel:sales_channels(id, name),
         salesman:users!walkin_logs_salesman_id_fkey(id, full_name),
         test_drive_product:products!walkin_logs_test_drive_product_id_fkey(id, name),
         order:sales_orders!walkin_logs_order_id_fkey(id, order_ref)`,
        { count: 'exact' }
      )
      .eq('branch_id', branchId);

    if (outcome) query = query.eq('outcome', outcome);
    if (search) query = query.or(`customer_name.ilike.%${search}%,customer_phone.ilike.%${search}%`);

    query = query.order('logged_at', { ascending: false }).range(offset, offset + limit - 1);

    const { data, error, count } = await query;
    if (error) throw error;

    const totalPages = Math.ceil(count / limit);
    return {
      walkins: data || [],
      pagination: { page, limit, totalItems: count, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    };
  }

  async listSalesChannels() {
    const { data, error } = await supabase
      .from('sales_channels')
      .select('id, name')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });
    if (error) throw error;
    return data || [];
  }

  /**
   * Upload multiple photos to walkin-photos bucket, returns array of public URLs.
   */
  async _uploadPhotos(branchId, files) {
    if (!files || files.length === 0) return [];
    const bucket = storageBuckets.walkinPhotos.name;
    const urls = [];
    for (const file of files) {
      const filename = generateFilename(file);
      const filePath = `walkins/${branchId}/${filename}`;
      const { error } = await supabase.storage
        .from(bucket)
        .upload(filePath, file.buffer, { contentType: file.mimetype, upsert: false });
      if (error) throw error;
      const { data: { publicUrl } } = supabase.storage.from(bucket).getPublicUrl(filePath);
      urls.push(publicUrl);
    }
    return urls;
  }

  async createWalkin(branchId, userId, data, files = []) {
    // Upload photos first
    let photoUrls = [];
    if (files.length > 0) {
      photoUrls = await this._uploadPhotos(branchId, files);
    }

    const { data: walkin, error } = await supabase
      .from('walkin_logs')
      .insert({
        branch_id: branchId,
        salesman_id: data.salesman_id || userId,
        customer_name: data.customer_name || null,
        customer_phone: data.customer_phone || null,
        sales_channel_id: data.sales_channel_id,
        test_drive_product_id: data.test_drive_product_id || null,
        test_drive_photo_url: photoUrls,
        outcome: data.outcome,
        followup_date: data.followup_date || null,
        order_id: data.order_id || null,
        notes: data.notes || null,
      })
      .select()
      .single();

    if (error) throw error;
    return walkin;
  }

  async getWalkin(walkinId, branchId) {
    const { data, error } = await supabase
      .from('walkin_logs')
      .select(
        `*, channel:sales_channels(id, name),
         salesman:users!walkin_logs_salesman_id_fkey(id, full_name),
         test_drive_product:products!walkin_logs_test_drive_product_id_fkey(id, name),
         order:sales_orders!walkin_logs_order_id_fkey(id, order_ref)`
      )
      .eq('id', walkinId)
      .eq('branch_id', branchId)
      .single();

    if (error || !data) throw new NotFoundError('Walk-in log not found');
    return data;
  }

  async updateWalkin(walkinId, branchId, userId, isSystemRole, data, files = []) {
    const walkin = await this.getWalkin(walkinId, branchId);

    // Only creator or Owner/Manager (system role) can edit
    if (walkin.salesman?.id !== userId && !isSystemRole) {
      throw new ForbiddenError('You can only edit walk-ins you created');
    }

    // Upload new photos
    let newPhotoUrls = [];
    if (files.length > 0) {
      newPhotoUrls = await this._uploadPhotos(branchId, files);
    }

    const allowedFields = [
      'customer_name', 'customer_phone', 'sales_channel_id', 'test_drive_product_id',
      'salesman_id', 'outcome', 'followup_date', 'order_id', 'notes',
    ];
    const filtered = {};
    for (const key of allowedFields) {
      if (data[key] !== undefined) {
        filtered[key] = data[key];
      }
    }

    // Handle photos: existing_photos (URLs to keep) + newly uploaded
    if (data.existing_photos !== undefined || newPhotoUrls.length > 0) {
      let keepPhotos = data.existing_photos || [];
      if (typeof keepPhotos === 'string') keepPhotos = JSON.parse(keepPhotos);
      filtered.test_drive_photo_url = [...keepPhotos, ...newPhotoUrls];
    }

    if (Object.keys(filtered).length === 0) {
      throw new BadRequestError('No valid fields to update');
    }

    const { error } = await supabase
      .from('walkin_logs')
      .update(filtered)
      .eq('id', walkinId);

    if (error) throw error;
    return this.getWalkin(walkinId, branchId);
  }

  async updateFollowup(walkinId, branchId, userId, isSystemRole, { action, followup_date }) {
    const walkin = await this.getWalkin(walkinId, branchId);

    if (walkin.outcome !== 'followup') {
      throw new BadRequestError('Follow-up actions are only available for walk-ins with followup outcome');
    }

    const update = {};
    if (action === 'done') {
      update.followup_notified = true;
    } else if (action === 'reschedule') {
      if (!followup_date) throw new BadRequestError('Follow-up date is required when rescheduling');
      update.followup_date = followup_date;
      update.followup_notified = false;
    } else {
      throw new BadRequestError('Invalid action. Use "done" or "reschedule"');
    }

    const { error } = await supabase
      .from('walkin_logs')
      .update(update)
      .eq('id', walkinId);

    if (error) throw error;
    return this.getWalkin(walkinId, branchId);
  }

  async getAnalytics(branchId, { dateFrom, dateTo } = {}) {
    let query = supabase
      .from('walkin_logs')
      .select('id, outcome, sales_channel_id, test_drive_product_id, followup_date, followup_notified')
      .eq('branch_id', branchId);

    if (dateFrom) query = query.gte('logged_at', `${dateFrom}T00:00:00`);
    if (dateTo) query = query.lte('logged_at', `${dateTo}T23:59:59`);

    const { data: walkins, error } = await query;
    if (error) throw error;

    const all = walkins || [];
    const total = all.length;
    const salesCount = all.filter((w) => w.outcome === 'sales').length;
    const noSalesCount = all.filter((w) => w.outcome === 'no_sales').length;
    const followupCount = all.filter((w) => w.outcome === 'followup').length;
    const conversionRate = total > 0 ? Math.round((salesCount / total) * 100) : 0;

    const today = new Date().toISOString().split('T')[0];
    const pendingFollowups = all.filter(
      (w) => w.outcome === 'followup' && !w.followup_notified && w.followup_date && w.followup_date <= today
    ).length;

    // Top channels
    const channelCounts = {};
    all.forEach((w) => { if (w.sales_channel_id) channelCounts[w.sales_channel_id] = (channelCounts[w.sales_channel_id] || 0) + 1; });

    let topChannels = [];
    const channelIds = Object.keys(channelCounts);
    if (channelIds.length > 0) {
      const { data: channels } = await supabase
        .from('sales_channels')
        .select('id, name')
        .in('id', channelIds);
      const channelNameMap = Object.fromEntries((channels || []).map((c) => [c.id, c.name]));
      topChannels = Object.entries(channelCounts)
        .map(([id, count]) => ({ id, name: channelNameMap[id] || 'Unknown', count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);
    }

    // Top test drive models
    const modelCounts = {};
    all.forEach((w) => { if (w.test_drive_product_id) modelCounts[w.test_drive_product_id] = (modelCounts[w.test_drive_product_id] || 0) + 1; });

    let topModels = [];
    const modelIds = Object.keys(modelCounts);
    if (modelIds.length > 0) {
      const { data: products } = await supabase
        .from('products')
        .select('id, name')
        .in('id', modelIds);
      const modelNameMap = Object.fromEntries((products || []).map((p) => [p.id, p.name]));
      topModels = Object.entries(modelCounts)
        .map(([id, count]) => ({ id, name: modelNameMap[id] || 'Unknown', count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 5);
    }

    return {
      total,
      salesCount,
      noSalesCount,
      followupCount,
      conversionRate,
      pendingFollowups,
      topChannels,
      topModels,
    };
  }

  /**
   * CRM Dashboard — scoped to user's accessible branch IDs.
   * Same structure as admin getDashboard but filtered by branchIds.
   */
  async getDashboard({ branchIds = [], startDate, endDate, branchId } = {}) {
    const now = new Date();
    const thirtyDaysAgo = new Date(now);
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const from = startDate || thirtyDaysAgo.toISOString().split('T')[0];
    const to = endDate || now.toISOString().split('T')[0];

    let query = supabase
      .from('walkin_logs')
      .select(`*, branches:branch_id(id, name), salesman:salesman_id(id, full_name), sales_channel:sales_channel_id(id, name)`)
      .gte('logged_at', from)
      .lte('logged_at', to + 'T23:59:59.999Z')
      .order('logged_at', { ascending: false });

    // Scope to user's branches
    if (branchId) {
      query = query.eq('branch_id', branchId);
    } else if (branchIds.length > 0) {
      query = query.in('branch_id', branchIds);
    }

    const { data: logs, error } = await query;
    if (error) throw error;
    const all = logs || [];

    // Summary
    const totalWalkins = all.length;
    const salesCount = all.filter(l => l.outcome === 'sales').length;
    const noSaleCount = all.filter(l => l.outcome === 'no_sales').length;
    const followupCount = all.filter(l => l.outcome === 'followup').length;
    const conversionRate = totalWalkins > 0 ? Math.round((salesCount / totalWalkins) * 100) : 0;

    // Follow-up stuck durations
    const activeFollowups = all.filter(l => l.outcome === 'followup');
    const stuckDurations = activeFollowups.map(l => {
      const start = l.followup_started_at || l.logged_at;
      return (new Date(now) - new Date(start)) / (1000 * 60 * 60);
    });
    const avgStuckHours = stuckDurations.length > 0 ? Math.round(stuckDurations.reduce((a, b) => a + b, 0) / stuckDurations.length * 10) / 10 : 0;
    const maxStuckHours = stuckDurations.length > 0 ? Math.round(Math.max(...stuckDurations) * 10) / 10 : 0;

    // Per-branch performance
    const branchMap = {};
    all.forEach(l => {
      const key = l.branch_id;
      if (!branchMap[key]) branchMap[key] = { branch_id: key, name: l.branches?.name || 'Unknown', total: 0, sales: 0, no_sales: 0, followup: 0, stuck_hours_sum: 0, stuck_count: 0 };
      branchMap[key].total++;
      if (branchMap[key][l.outcome] !== undefined) branchMap[key][l.outcome]++;
      if (l.outcome === 'followup') {
        const start = l.followup_started_at || l.logged_at;
        branchMap[key].stuck_hours_sum += (new Date(now) - new Date(start)) / (1000 * 60 * 60);
        branchMap[key].stuck_count++;
      }
    });
    const byBranch = Object.values(branchMap).map(b => ({
      ...b,
      conversion_rate: b.total > 0 ? Math.round((b.sales / b.total) * 100) : 0,
      avg_stuck_hours: b.stuck_count > 0 ? Math.round(b.stuck_hours_sum / b.stuck_count * 10) / 10 : null,
    })).sort((a, b) => b.total - a.total);

    // Per-user performance
    const userMap = {};
    all.forEach(l => {
      const key = l.salesman_id;
      if (!userMap[key]) userMap[key] = { user_id: key, name: l.salesman?.full_name || 'Unknown', branch_name: l.branches?.name || '', total: 0, sales: 0, no_sales: 0, followup: 0 };
      userMap[key].total++;
      if (userMap[key][l.outcome] !== undefined) userMap[key][l.outcome]++;
    });
    const byUser = Object.values(userMap).map(u => ({
      ...u,
      conversion_rate: u.total > 0 ? Math.round((u.sales / u.total) * 100) : 0,
    })).sort((a, b) => b.total - a.total);

    // Top channels
    const channelMap = {};
    all.forEach(l => {
      const name = l.sales_channel?.name || 'Unknown';
      if (!channelMap[name]) channelMap[name] = { name, total: 0, sales: 0 };
      channelMap[name].total++;
      if (l.outcome === 'sales') channelMap[name].sales++;
    });
    const topChannels = Object.values(channelMap).map(c => ({ ...c, conversion_rate: c.total > 0 ? Math.round((c.sales / c.total) * 100) : 0 })).sort((a, b) => b.total - a.total);

    // Aging buckets
    const agingBuckets = { '0-3d': 0, '4-7d': 0, '8-14d': 0, '15-30d': 0, '30d+': 0 };
    activeFollowups.forEach(l => {
      const start = l.followup_started_at || l.logged_at;
      const days = Math.floor((new Date(now) - new Date(start)) / (1000 * 60 * 60 * 24));
      if (days <= 3) agingBuckets['0-3d']++;
      else if (days <= 7) agingBuckets['4-7d']++;
      else if (days <= 14) agingBuckets['8-14d']++;
      else if (days <= 30) agingBuckets['15-30d']++;
      else agingBuckets['30d+']++;
    });

    return {
      period: { from, to },
      summary: { total_walkins: totalWalkins, sales_converted: salesCount, no_sale_visits: noSaleCount, followups_pending: followupCount, conversion_rate: conversionRate },
      followup_metrics: { avg_stuck_hours: avgStuckHours, max_stuck_hours: maxStuckHours, aging_buckets: agingBuckets },
      by_branch: byBranch,
      by_user: byUser,
      top_channels: topChannels,
    };
  }
}

module.exports = new WalkinService();
