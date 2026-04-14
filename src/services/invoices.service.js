const supabase = require('../config/database');
const { PAGINATION } = require('../config/constants');
const { NotFoundError } = require('../utils/errors');

class InvoicesService {
  async list(branchId, { page = PAGINATION.DEFAULT_PAGE, limit = PAGINATION.DEFAULT_LIMIT, status, invoice_type, billing_mode, search } = {}) {
    const safeLimit = Math.min(limit, 100);
    const offset = (page - 1) * safeLimit;

    let query = supabase
      .from('invoices')
      .select(`
        *,
        branches:branch_id(id, name, code),
        customers:customer_id(id, name, phone)
      `, { count: 'exact' })
      .eq('branch_id', branchId)
      .eq('invoice_type', 'hq_to_branch')
      .neq('status', 'draft'); // Branch only sees hq_to_branch invoices, excludes draft

    if (status) {
      const statuses = status.split(',').map(s => s.trim()).filter(Boolean);
      if (statuses.length === 1) query = query.eq('status', statuses[0]);
      else if (statuses.length > 1) query = query.in('status', statuses);
    }

    if (invoice_type) query = query.eq('invoice_type', invoice_type);
    if (billing_mode) query = query.eq('billing_mode', billing_mode);
    if (search) query = query.ilike('invoice_ref', `%${search}%`);

    query = query.order('created_at', { ascending: false }).range(offset, offset + safeLimit - 1);

    const { data, error, count } = await query;
    if (error) throw error;

    const enriched = await this._attachSourceRefs(data || []);

    const totalPages = Math.ceil(count / safeLimit);
    return {
      data: enriched,
      pagination: { page, limit: safeLimit, totalItems: count, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    };
  }

  async _attachSourceRefs(invoices) {
    const soIds = [...new Set(invoices.filter(i => i.source_type === 'sales_order' && i.source_id).map(i => i.source_id))];
    if (soIds.length === 0) return invoices;

    const { data: orders } = await supabase
      .from('sales_orders')
      .select('id, order_ref')
      .in('id', soIds);

    const refMap = new Map((orders || []).map(o => [o.id, o.order_ref]));
    return invoices.map(inv => ({
      ...inv,
      source_ref: inv.source_type === 'sales_order' && inv.source_id ? (refMap.get(inv.source_id) || null) : null,
    }));
  }

  async getById(id, branchId) {
    const { data: invoice, error } = await supabase
      .from('invoices')
      .select(`
        *,
        branches:branch_id(id, name, code),
        affiliated_branch:affiliated_branch_id(id, name, code),
        customers:customer_id(id, name, phone, email, address)
      `)
      .eq('id', id)
      .single();

    if (error || !invoice) throw new NotFoundError('Invoice not found');

    // Verify branch access — only hq_to_branch invoices
    if (invoice.branch_id !== branchId || invoice.invoice_type !== 'hq_to_branch') {
      throw new NotFoundError('Invoice not found');
    }

    // Branch cannot see draft invoices
    if (invoice.status === 'draft') {
      throw new NotFoundError('Invoice not found');
    }

    // Fetch items
    const { data: items } = await supabase
      .from('invoice_items')
      .select('*')
      .eq('invoice_id', id)
      .order('created_at', { ascending: true });

    // Fetch receipt vouchers
    const { data: receiptVouchers } = await supabase
      .from('receipt_vouchers')
      .select('*')
      .eq('invoice_id', id)
      .order('created_at', { ascending: false });

    // Fetch credit notes
    const { data: creditNotes } = await supabase
      .from('credit_notes')
      .select('*')
      .eq('invoice_id', id)
      .order('created_at', { ascending: false });

    const [enriched] = await this._attachSourceRefs([invoice]);

    return {
      ...enriched,
      items: items || [],
      receipt_vouchers: receiptVouchers || [],
      credit_notes: creditNotes || [],
    };
  }
}

module.exports = new InvoicesService();
