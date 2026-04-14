const supabase = require('../config/database');

/**
 * Dashboard pending-actions service.
 *
 * Returns a flat list of pending work items the logged-in user can act on,
 * filtered by their permissions. Each item maps to one of six categories:
 *
 *   - awaiting_approval   → items needing a decision (PO/quotation approvals)
 *   - awaiting_action     → drafts / in-progress work the user must finish
 *   - awaiting_payment    → invoices the branch still owes
 *   - awaiting_confirmation → Method 3 deliveries the branch must confirm
 *   - followup_reminders  → walk-ins the user logged that are due for follow-up
 *   - compliance_due      → checklists the user must complete
 *
 * Each item shape:
 * {
 *   id:            string (uuid),
 *   category:      one of the six keys above,
 *   type:          specific subtype (e.g., 'po_pending_branch_approval'),
 *   ref:           display ref (e.g., 'SO-2026-0001' / 'QUO-2026-0042'),
 *   title:         short description,
 *   detail:        secondary text (customer name, amount, etc.),
 *   created_at:    ISO timestamp when entered the pending state,
 *   route:         front-end deep-link (e.g., '/orders/<id>'),
 * }
 */
class DashboardService {
  async getPendingActions(user) {
    // Scope every query to the CURRENTLY SELECTED branch (not all branches the
    // user is assigned to). `primaryBranchId` is overwritten by the auth middleware
    // with the value from the `X-Branch-Id` header whenever the user switches
    // branches from the header dropdown — so the dashboard always reflects the
    // branch the user is currently viewing.
    const primaryBranchId = user?.primaryBranchId;
    const branchIds = primaryBranchId ? [primaryBranchId] : [];
    const permissions = user?.permissions || [];
    const userId = user?.id;

    const can = (slug) => permissions.includes(slug);
    if (branchIds.length === 0) return [];

    const results = await Promise.all([
      // A. Awaiting approval — Purchase Orders
      can('orders.approve_branch') ? this._fetchPOPendingBranchApproval(branchIds) : Promise.resolve([]),
      // A. Awaiting approval — Quotations
      can('quotations.approve') ? this._fetchQuotationsPendingBranchApproval(branchIds) : Promise.resolve([]),
      // B. Awaiting action — draft POs (created by this user)
      can('orders.create') ? this._fetchDraftPOs(branchIds, userId) : Promise.resolve([]),
      // B. Awaiting action — draft loan applications
      can('loan_applications.create') ? this._fetchDraftLoanApps(branchIds) : Promise.resolve([]),
      // B. Awaiting action — SOs that need a loan application created
      can('loan_applications.create') ? this._fetchSOsNeedingLoanApp(branchIds) : Promise.resolve([]),
      // B. Awaiting action — must change password on first login / after reset
      user?.mustChangePassword ? this._mustChangePassword() : Promise.resolve([]),
      // C. Awaiting payment — issued / partially_paid / overdue invoices
      can('invoices.view') ? this._fetchUnpaidInvoices(branchIds) : Promise.resolve([]),
      // C. Awaiting payment — receipt vouchers rejected by HQ (need to resubmit)
      can('receipt_vouchers.create') ? this._fetchRejectedReceiptVouchers(branchIds) : Promise.resolve([]),
      // D. Awaiting confirmation — Method 3 delivery orders in transit
      can('delivery.confirm') ? this._fetchMethod3Deliveries(branchIds) : Promise.resolve([]),
      // E. Follow-up reminders — walk-ins the user logged that are due today or earlier
      can('walkins.create') ? this._fetchWalkinFollowups(branchIds, userId) : Promise.resolve([]),
      // F. Compliance due — checklist instances pending for this branch
      can('checklists.complete') ? this._fetchChecklistPending(branchIds) : Promise.resolve([]),
    ]);

    // Flatten and sort by created_at desc
    return results.flat().sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  }

  // ── Awaiting approval ───────────────────────────────────────────────────────

  async _fetchPOPendingBranchApproval(branchIds) {
    const { data } = await supabase
      .from('sales_orders')
      .select('id, order_ref, created_at, customer_id, customers:customer_id(name)')
      .in('branch_id', branchIds)
      .eq('status', 'pending_branch_approval')
      .order('created_at', { ascending: false })
      .limit(200);

    return (data || []).map((o) => ({
      id: o.id,
      category: 'awaiting_approval',
      type: 'po_pending_branch_approval',
      ref: o.order_ref,
      title: 'Purchase Order awaiting approval',
      detail: o.customers?.name || '',
      amount: 0,
      created_at: o.created_at,
      route: `/orders/${o.id}`,
    }));
  }

  async _fetchQuotationsPendingBranchApproval(branchIds) {
    // Quotations link to repair_orders which carry the branch_id.
    const { data: repairs } = await supabase
      .from('repair_orders')
      .select('id')
      .in('branch_id', branchIds);
    const repairIds = (repairs || []).map((r) => r.id);
    if (repairIds.length === 0) return [];

    const { data } = await supabase
      .from('quotations')
      .select('id, quotation_number, created_at, total_amount, source_id, customer_id, customers:customer_id(name)')
      .eq('source_type', 'repair_order')
      .in('source_id', repairIds)
      .eq('status', 'pending_branch_approval')
      .order('created_at', { ascending: false })
      .limit(200);

    return (data || []).map((q) => ({
      id: q.id,
      category: 'awaiting_approval',
      type: 'quotation_pending_branch_approval',
      ref: q.quotation_number,
      title: 'Quotation awaiting approval',
      detail: q.customers?.name || '',
      amount: Number(q.total_amount || 0),
      created_at: q.created_at,
      route: `/quotations/${q.id}`,
    }));
  }

  // ── Awaiting action ─────────────────────────────────────────────────────────

  async _fetchDraftPOs(branchIds, userId) {
    // For a Branch Sales user show only their own drafts; for approvers show all.
    const { data } = await supabase
      .from('sales_orders')
      .select('id, order_ref, created_at, created_by, customer_id, customers:customer_id(name)')
      .in('branch_id', branchIds)
      .eq('status', 'new_order')
      .order('created_at', { ascending: false })
      .limit(200);

    return (data || [])
      .filter((o) => o.created_by === userId)
      .map((o) => ({
        id: o.id,
        category: 'awaiting_action',
        type: 'po_draft_to_submit',
        ref: o.order_ref,
        title: 'Draft Purchase Order — submit for approval',
        detail: o.customers?.name || '',
        amount: 0,
        created_at: o.created_at,
        route: `/orders/${o.id}`,
      }));
  }

  async _fetchDraftLoanApps(branchIds) {
    // Only `draft` loan applications need branch action — the branch user must submit them
    // for HQ review, which moves them to `pending_submission`. Once in `pending_submission`,
    // HQ takes over and the branch can no longer change the status, so those rows should
    // not appear in "Awaiting my action".
    const { data: orders } = await supabase
      .from('sales_orders')
      .select('id, order_ref')
      .in('branch_id', branchIds);
    const orderIds = (orders || []).map((o) => o.id);
    if (orderIds.length === 0) return [];
    const orderRefMap = new Map((orders || []).map((o) => [o.id, o.order_ref]));

    const { data } = await supabase
      .from('loan_applications')
      .select('id, sales_order_id, created_at, applicant_name, applied_amount, status')
      .in('sales_order_id', orderIds)
      .eq('status', 'draft')
      .order('created_at', { ascending: false })
      .limit(200);

    return (data || []).map((l) => ({
      id: l.id,
      category: 'awaiting_action',
      type: 'loan_draft',
      ref: orderRefMap.get(l.sales_order_id) || '',
      title: 'Draft loan application — submit for HQ review',
      detail: l.applicant_name || '',
      amount: Number(l.applied_amount || 0),
      created_at: l.created_at,
      route: `/loan-applications/${l.id}`,
    }));
  }

  /**
   * Sales orders where `requires_loan_application = true` AND the total active
   * loan amount does not cover the PO total. This includes:
   * - POs with NO active loan apps at all
   * - POs where the sum of active loan applied_amount < PO total_amount
   */
  async _fetchSOsNeedingLoanApp(branchIds) {
    const { data: orders } = await supabase
      .from('sales_orders')
      .select('id, order_ref, created_at, customer_id, customer_deposit_amount, deposit_handling, customers:customer_id(name)')
      .in('branch_id', branchIds)
      .eq('requires_loan_application', true)
      .in('status', ['new_order', 'pending_branch_approval', 'pending_hq_approval', 'pending_payment']);

    if (!orders || orders.length === 0) return [];
    const orderIds = orders.map((o) => o.id);

    // Calculate totals from line items (sales_orders has no total_amount column)
    const { data: items } = await supabase
      .from('sales_order_items')
      .select('order_id, unit_price, quantity, is_free_gift')
      .in('order_id', orderIds);

    const orderTotals = {};
    for (const item of (items || [])) {
      if (item.is_free_gift) continue;
      orderTotals[item.order_id] = (orderTotals[item.order_id] || 0) + (Number(item.unit_price || 0) * Number(item.quantity || 0));
    }

    // Fetch active loan amounts
    const { data: loans } = await supabase
      .from('loan_applications')
      .select('sales_order_id, status, applied_amount')
      .in('sales_order_id', orderIds);

    const activeStatuses = new Set(['draft', 'pending_submission', 'submitted', 'pending_approval', 'approved', 'disbursed']);
    const loanSumBySO = {};
    for (const l of (loans || [])) {
      if (!activeStatuses.has(l.status)) continue;
      loanSumBySO[l.sales_order_id] = (loanSumBySO[l.sales_order_id] || 0) + Number(l.applied_amount || 0);
    }

    return orders
      .filter((o) => {
        const poTotal = orderTotals[o.id] || 0;
        const depositDeduct = o.deposit_handling === 'deduct_from_loan' ? Number(o.customer_deposit_amount || 0) : 0;
        const loanNeeded = poTotal - depositDeduct;
        const loanApplied = loanSumBySO[o.id] || 0;
        return loanNeeded > 0 && loanApplied < loanNeeded;
      })
      .map((o) => {
        const poTotal = orderTotals[o.id] || 0;
        const depositDeduct = o.deposit_handling === 'deduct_from_loan' ? Number(o.customer_deposit_amount || 0) : 0;
        const loanNeeded = poTotal - depositDeduct;
        const loanApplied = loanSumBySO[o.id] || 0;
        const shortfall = loanNeeded - loanApplied;
        return {
          id: o.id,
          category: 'awaiting_action',
          type: 'so_needs_loan_application',
          ref: o.order_ref,
          title: loanApplied === 0 ? 'Loan application required — create one' : `Loan shortfall — RM ${shortfall.toFixed(2)} more needed`,
          detail: o.customers?.name || '',
          amount: shortfall,
          created_at: o.created_at,
          route: `/loan-applications/new?sales_order_id=${o.id}`,
        };
      });
  }

  /**
   * Stub row inserted when the current user's password must be changed
   * (first login, or after Owner/Admin reset). Treated as an "Awaiting my action"
   * item so it shows in the dashboard until the user clears it.
   */
  async _mustChangePassword() {
    return [{
      id: 'self-password',
      category: 'awaiting_action',
      type: 'must_change_password',
      ref: '—',
      title: 'Change your password',
      detail: 'Your password must be changed before you can continue.',
      amount: 0,
      created_at: new Date().toISOString(),
      route: '/change-password',
    }];
  }

  // ── Awaiting payment ────────────────────────────────────────────────────────

  async _fetchUnpaidInvoices(branchIds) {
    const { data } = await supabase
      .from('invoices')
      .select('id, invoice_ref, created_at, total_amount, balance, status, customer_id, customers:customer_id(name)')
      .in('branch_id', branchIds)
      .eq('invoice_type', 'hq_to_branch')
      .in('status', ['issued', 'partially_paid', 'overdue'])
      .order('created_at', { ascending: false })
      .limit(200);

    return (data || []).map((inv) => ({
      id: inv.id,
      category: 'awaiting_payment',
      type: inv.status === 'overdue' ? 'invoice_overdue' : 'invoice_unpaid',
      ref: inv.invoice_ref,
      title: inv.status === 'overdue' ? 'Invoice overdue — pay now' : 'Invoice awaiting payment',
      detail: inv.customers?.name || '',
      amount: Number(inv.balance || inv.total_amount || 0),
      created_at: inv.created_at,
      route: `/invoices/${inv.id}`,
    }));
  }

  /**
   * Receipt vouchers the branch submitted that were rejected by HQ.
   * Branch must resubmit a corrected RV to clear the invoice.
   */
  async _fetchRejectedReceiptVouchers(branchIds) {
    // Resolve invoices belonging to this branch first, then filter RVs by those invoice ids.
    const { data: invoices } = await supabase
      .from('invoices')
      .select('id, invoice_ref')
      .in('branch_id', branchIds)
      .eq('invoice_type', 'hq_to_branch');
    const invoiceIds = (invoices || []).map((i) => i.id);
    if (invoiceIds.length === 0) return [];
    const invoiceRefMap = new Map((invoices || []).map((i) => [i.id, i.invoice_ref]));

    const { data } = await supabase
      .from('receipt_vouchers')
      .select('id, receipt_ref, invoice_id, amount, payment_date, status, created_at, notes')
      .in('invoice_id', invoiceIds)
      .eq('status', 'rejected')
      .order('created_at', { ascending: false })
      .limit(200);

    return (data || []).map((rv) => ({
      id: rv.id,
      category: 'awaiting_payment',
      type: 'receipt_voucher_rejected',
      ref: rv.receipt_ref,
      title: 'Receipt voucher rejected — resubmit',
      detail: invoiceRefMap.get(rv.invoice_id) || '',
      amount: Number(rv.amount || 0),
      created_at: rv.created_at,
      route: `/invoices/${rv.invoice_id}`,
    }));
  }

  // ── Awaiting confirmation (Method 3 delivery) ───────────────────────────────

  async _fetchMethod3Deliveries(branchIds) {
    // delivery_orders may or may not exist yet — guard for missing table / column.
    try {
      const { data, error } = await supabase
        .from('delivery_orders')
        .select('id, do_ref, created_at, delivery_method, status, order_id, order_type')
        .eq('delivery_method', 'third_party')
        .eq('status', 'in_transit')
        .order('created_at', { ascending: false })
        .limit(200);

      if (error || !data) return [];

      // Resolve the parent sales order to confirm branch scope.
      const soIds = data.filter((d) => d.order_type === 'sales').map((d) => d.order_id);
      if (soIds.length === 0) return [];

      const { data: so } = await supabase
        .from('sales_orders')
        .select('id, order_ref, branch_id, customer_id, customers:customer_id(name)')
        .in('id', soIds)
        .in('branch_id', branchIds);
      const soMap = new Map((so || []).map((s) => [s.id, s]));

      return data
        .filter((d) => soMap.has(d.order_id))
        .map((d) => {
          const parent = soMap.get(d.order_id);
          return {
            id: d.id,
            category: 'awaiting_confirmation',
            type: 'delivery_method3_in_transit',
            ref: d.do_ref,
            title: 'Third-party courier — confirm receipt',
            detail: `${parent.order_ref} · ${parent.customers?.name || ''}`,
            amount: 0,
            created_at: d.created_at,
            route: `/orders/${parent.id}`,
          };
        });
    } catch {
      return [];
    }
  }

  // ── Follow-up reminders ─────────────────────────────────────────────────────

  async _fetchWalkinFollowups(branchIds, userId) {
    const today = new Date().toISOString().split('T')[0];
    // Only show follow-ups that are NOT marked done (followup_notified = false)
    const { data } = await supabase
      .from('walkin_logs')
      .select('id, logged_at, customer_name, customer_phone, followup_date, salesman_id, followup_notified')
      .in('branch_id', branchIds)
      .eq('outcome', 'followup')
      .eq('followup_notified', false)
      .order('followup_date', { ascending: true, nullsFirst: false })
      .limit(200);

    return (data || []).map((w) => {
      const isOverdue = w.followup_date && w.followup_date <= today;
      const isUpcoming = w.followup_date && w.followup_date > today;
      return {
        id: w.id,
        category: 'followup_reminders',
        type: 'walkin_followup_due',
        ref: w.customer_name || 'Walk-in',
        title: isOverdue ? 'Follow-up overdue' : isUpcoming ? `Follow-up on ${w.followup_date}` : 'Follow-up needed (no date set)',
        detail: w.customer_phone || '',
        amount: 0,
        created_at: w.followup_date || w.logged_at,
        route: `/walkins?detail=${w.id}`,
      };
    });
  }

  // ── Compliance due ──────────────────────────────────────────────────────────

  async _fetchChecklistPending(branchIds) {
    try {
      const checklistsService = require('./checklists.service');
      const result = await checklistsService.complianceDashboard({
        branchIds,
        limit: 200,
      });
      const actionable = (result.rows || []).filter(r => r.status === 'pending' || r.status === 'overdue' || r.status === 'partial');
      return actionable.map((r) => {
        const titleMap = {
          overdue: 'Checklist overdue — complete now',
          partial: 'Checklist incomplete — finish it',
          pending: 'Checklist pending completion',
        };
        // Deep-link: navigate to checklists page with query params to auto-open the edit panel
        const routeParams = `template_id=${r.template_id}&branch_id=${r.branch_id}&period_date=${r.current_period_date}`;
        const editParam = r.current_completion_id ? `&completion_id=${r.current_completion_id}` : '';
        return {
          id: `${r.template_id}:${r.branch_id}`,
          category: 'compliance_due',
          type: 'checklist_pending',
          ref: r.template_name || 'Checklist',
          title: titleMap[r.status] || 'Checklist action needed',
          detail: `${r.branch_name || ''} · ${r.current_period_date || ''}`,
          amount: 0,
          created_at: r.current_period_date,
          route: `/checklists?action=complete&${routeParams}${editParam}`,
        };
      });
    } catch {
      return [];
    }
  }
}

module.exports = new DashboardService();
