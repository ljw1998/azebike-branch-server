const supabase = require('../config/database');
const { PAGINATION } = require('../config/constants');
const { NotFoundError, BadRequestError } = require('../utils/errors');

// Period helpers (same as admin)
const toISODate = (d) => d.toISOString().slice(0, 10);
const startOfWeek = (date) => {
  const d = new Date(date);
  const day = d.getUTCDay();
  const diff = (day === 0 ? -6 : 1 - day);
  d.setUTCDate(d.getUTCDate() + diff);
  d.setUTCHours(0, 0, 0, 0);
  return d;
};

const periodDateFor = (frequency, reference = new Date()) => {
  const ref = new Date(reference); ref.setUTCHours(0, 0, 0, 0);
  switch (frequency) {
    case 'daily': return toISODate(ref);
    case 'weekly': return toISODate(startOfWeek(ref));
    case 'monthly': return toISODate(new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), 1)));
    case 'annual': return toISODate(new Date(Date.UTC(ref.getUTCFullYear(), 0, 1)));
    default: throw new BadRequestError(`Unknown frequency: ${frequency}`);
  }
};

const nextPeriodDate = (frequency, reference = new Date()) => {
  const ref = new Date(reference); ref.setUTCHours(0, 0, 0, 0);
  switch (frequency) {
    case 'daily': ref.setUTCDate(ref.getUTCDate() + 1); return toISODate(ref);
    case 'weekly': { const s = startOfWeek(ref); s.setUTCDate(s.getUTCDate() + 7); return toISODate(s); }
    case 'monthly': return toISODate(new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth() + 1, 1)));
    case 'annual': return toISODate(new Date(Date.UTC(ref.getUTCFullYear() + 1, 0, 1)));
    default: throw new BadRequestError(`Unknown frequency: ${frequency}`);
  }
};

class ChecklistsService {
  /**
   * Compliance dashboard — scoped to user's branch IDs.
   * Returns templates assigned to these branches with completion status.
   */
  async complianceDashboard({ branchIds = [], branchId, frequency, referenceDate, status, page, limit } = {}) {
    const ref = referenceDate ? new Date(referenceDate) : new Date();
    const effectiveBranchIds = branchId ? [branchId] : branchIds;
    if (effectiveBranchIds.length === 0) return { summary: { total: 0, completed: 0, pending: 0, overdue: 0, compliance_rate: 0 }, rows: [] };

    // 1. Fetch templates
    let tplQuery = supabase.from('checklist_templates').select('id, name, frequency, assigned_branch_ids, created_at');
    if (frequency) tplQuery = tplQuery.eq('frequency', frequency);
    const { data: templates, error: tplError } = await tplQuery;
    if (tplError) throw tplError;

    // 2. Build (template, branch) assignments — only for user's branches
    const assignments = [];
    for (const tpl of templates || []) {
      const currentPeriod = periodDateFor(tpl.frequency, ref);
      const tplCreated = tpl.created_at ? toISODate(new Date(tpl.created_at)) : null;
      if (tplCreated && tplCreated > currentPeriod) continue;

      const assignedIds = (tpl.assigned_branch_ids && tpl.assigned_branch_ids.length > 0)
        ? tpl.assigned_branch_ids.filter(id => effectiveBranchIds.includes(id))
        : effectiveBranchIds; // null = all branches → user sees their branches

      for (const bId of assignedIds) {
        assignments.push({
          template_id: tpl.id, template_name: tpl.name, frequency: tpl.frequency,
          branch_id: bId, current_period_date: currentPeriod,
        });
      }
    }

    if (assignments.length === 0) {
      return { reference_date: toISODate(ref), summary: { total: 0, completed: 0, partial: 0, pending: 0, overdue: 0, compliance_rate: 0 }, by_frequency: {}, rows: [], pagination: { page: 1, limit: 20, totalItems: 0, totalPages: 0 } };
    }

    // 3. Fetch branch names
    const { data: branches } = await supabase.from('branches').select('id, name, code').in('id', effectiveBranchIds);
    const branchById = new Map((branches || []).map(b => [b.id, b]));
    assignments.forEach(a => { const b = branchById.get(a.branch_id); a.branch_name = b?.name || 'Unknown'; a.branch_code = b?.code || ''; });

    // 4. Fetch completions
    const periodSet = [...new Set(assignments.map(a => a.current_period_date))];
    const templateIds = [...new Set(assignments.map(a => a.template_id))];
    const { data: completions } = await supabase
      .from('checklist_completions')
      .select('id, template_id, branch_id, period_date, completed_at, completed_by, items:checklist_completion_items(checklist_item_id, is_checked)')
      .in('template_id', templateIds)
      .in('period_date', periodSet);

    // 5. Required items per template
    const { data: allItems } = await supabase.from('checklist_items').select('id, template_id, is_required').in('template_id', templateIds);
    const requiredByTemplate = new Map();
    for (const item of allItems || []) {
      if (!item.is_required) continue;
      if (!requiredByTemplate.has(item.template_id)) requiredByTemplate.set(item.template_id, new Set());
      requiredByTemplate.get(item.template_id).add(item.id);
    }

    const key = (tId, bId, pDate) => `${tId}:${bId}:${pDate}`;
    const compMap = new Map();
    for (const c of completions || []) {
      const requiredIds = requiredByTemplate.get(c.template_id) || new Set();
      const checkedIds = new Set((c.items || []).filter(i => i.is_checked).map(i => i.checklist_item_id));
      c.is_fully_completed = requiredIds.size === 0 || [...requiredIds].every(id => checkedIds.has(id));
      compMap.set(key(c.template_id, c.branch_id, c.period_date), c);
    }

    const todayStr = toISODate(new Date());
    const rows = assignments.map(a => {
      const current = compMap.get(key(a.template_id, a.branch_id, a.current_period_date));
      if (current) return { ...a, status: current.is_fully_completed ? 'completed' : 'partial', current_completion_id: current.id, current_completed_at: current.completed_at };
      const nextStart = nextPeriodDate(a.frequency, new Date(a.current_period_date));
      return { ...a, status: nextStart <= todayStr ? 'overdue' : 'pending', current_completion_id: null, current_completed_at: null };
    });

    // Summary
    const summary = { total: rows.length, completed: rows.filter(r => r.status === 'completed').length, partial: rows.filter(r => r.status === 'partial').length, pending: rows.filter(r => r.status === 'pending').length, overdue: rows.filter(r => r.status === 'overdue').length };
    summary.compliance_rate = summary.total > 0 ? Math.round((summary.completed / summary.total) * 100) : 0;

    const byFrequency = {};
    for (const r of rows) { if (!byFrequency[r.frequency]) byFrequency[r.frequency] = { total: 0, completed: 0, partial: 0, pending: 0, overdue: 0 }; byFrequency[r.frequency].total++; byFrequency[r.frequency][r.status]++; }

    let filteredRows = status && status !== 'all' ? rows.filter(r => r.status === status) : rows;
    const safeLimit = Math.min(limit || PAGINATION.DEFAULT_LIMIT, PAGINATION.MAX_LIMIT);
    const safePage = page || PAGINATION.DEFAULT_PAGE;
    const totalItems = filteredRows.length;
    const totalPages = Math.ceil(totalItems / safeLimit);
    const paginatedRows = filteredRows.slice((safePage - 1) * safeLimit, (safePage - 1) * safeLimit + safeLimit);

    return { reference_date: toISODate(ref), summary, by_frequency: byFrequency, rows: paginatedRows, pagination: { page: safePage, limit: safeLimit, totalItems, totalPages } };
  }

  async getTemplate(id) {
    const { data, error } = await supabase.from('checklist_templates').select('id, name, frequency, assigned_branch_ids, items:checklist_items(id, label, is_required, sort_order)').eq('id', id).single();
    if (error || !data) throw new NotFoundError('Template not found');
    if (data.items) data.items.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
    return data;
  }

  async getCompletion(id) {
    const { data, error } = await supabase.from('checklist_completions')
      .select('id, template_id, branch_id, period_date, completed_at, completed_by, template:checklist_templates(id, name, frequency, items:checklist_items(id, label, is_required, sort_order)), branch:branch_id(id, name, code), completed_by_user:completed_by(id, full_name), completion_items:checklist_completion_items(id, checklist_item_id, is_checked, notes)')
      .eq('id', id).single();
    if (error || !data) throw new NotFoundError('Completion not found');
    const totalItems = data.template?.items?.length || 0;
    const checkedItems = (data.completion_items || []).filter(i => i.is_checked).length;
    data.total_items = totalItems;
    data.checked_items = checkedItems;
    data.completion_rate = totalItems > 0 ? Math.round((checkedItems / totalItems) * 100) : 0;
    return data;
  }

  async completeChecklist({ templateId, branchId, periodDate, items }, userId) {
    // Check for existing completion
    const { data: existing } = await supabase.from('checklist_completions').select('id').eq('template_id', templateId).eq('branch_id', branchId).eq('period_date', periodDate).single();
    if (existing) throw new BadRequestError('Checklist already completed for this period');

    const { data: completion, error } = await supabase.from('checklist_completions').insert({ template_id: templateId, branch_id: branchId, period_date: periodDate, completed_by: userId, completed_at: new Date().toISOString() }).select().single();
    if (error) throw error;

    if (items?.length > 0) {
      const rows = items.map(i => ({ completion_id: completion.id, checklist_item_id: i.checklist_item_id, is_checked: i.is_checked || false, notes: i.notes || null }));
      const { error: itemsErr } = await supabase.from('checklist_completion_items').insert(rows);
      if (itemsErr) throw itemsErr;
    }
    return completion;
  }

  async updateCompletion(completionId, { items }, userId) {
    const { data: comp, error: compErr } = await supabase.from('checklist_completions').select('id').eq('id', completionId).single();
    if (compErr || !comp) throw new NotFoundError('Completion not found');

    await supabase.from('checklist_completion_items').delete().eq('completion_id', completionId);
    if (items?.length > 0) {
      const rows = items.map(i => ({ completion_id: completionId, checklist_item_id: i.checklist_item_id, is_checked: i.is_checked || false, notes: i.notes || null }));
      await supabase.from('checklist_completion_items').insert(rows);
    }
    await supabase.from('checklist_completions').update({ completed_by: userId, completed_at: new Date().toISOString() }).eq('id', completionId);
    return comp;
  }
}

module.exports = new ChecklistsService();
