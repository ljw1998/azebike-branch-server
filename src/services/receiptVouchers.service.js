const supabase = require('../config/database');
const { PAGINATION } = require('../config/constants');
const { NotFoundError } = require('../utils/errors');

class ReceiptVouchersService {
  async list(branchId, { page = PAGINATION.DEFAULT_PAGE, limit = PAGINATION.DEFAULT_LIMIT, status, payment_method, search } = {}) {
    const safeLimit = Math.min(limit, 100);
    const offset = (page - 1) * safeLimit;

    // Get invoice IDs for this branch first
    const { data: branchInvoices } = await supabase
      .from('invoices')
      .select('id')
      .or(`branch_id.eq.${branchId},affiliated_branch_id.eq.${branchId}`);
    const invoiceIds = (branchInvoices || []).map(i => i.id);
    if (invoiceIds.length === 0) {
      return { data: [], pagination: { page, limit: safeLimit, totalItems: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false } };
    }

    let query = supabase
      .from('receipt_vouchers')
      .select('*, invoices:invoice_id(id, invoice_ref, branch_id, status, total_amount, balance)', { count: 'exact' })
      .in('invoice_id', invoiceIds);

    if (status) query = query.eq('status', status);
    if (payment_method) query = query.eq('payment_method', payment_method);
    if (search) query = query.ilike('receipt_ref', `%${search}%`);

    query = query.order('created_at', { ascending: false }).range(offset, offset + safeLimit - 1);

    const { data, error, count } = await query;
    if (error) throw error;

    const totalPages = Math.ceil(count / safeLimit);
    return {
      data: data || [],
      pagination: { page, limit: safeLimit, totalItems: count, totalPages, hasNextPage: page < totalPages, hasPrevPage: page > 1 },
    };
  }

  async getById(id, branchId) {
    const { data, error } = await supabase
      .from('receipt_vouchers')
      .select('*, invoices:invoice_id(id, invoice_ref, branch_id, affiliated_branch_id, status, total_amount, balance)')
      .eq('id', id)
      .single();

    if (error || !data) throw new NotFoundError('Receipt voucher not found');
    const inv = data.invoices;
    if (inv?.branch_id !== branchId && inv?.affiliated_branch_id !== branchId) {
      throw new NotFoundError('Receipt voucher not found');
    }
    return data;
  }
}

module.exports = new ReceiptVouchersService();
