const supabase = require('../config/database');
const { PAGINATION } = require('../config/constants');
const { NotFoundError } = require('../utils/errors');

class PaymentVouchersService {
  async list(branchId, { page = PAGINATION.DEFAULT_PAGE, limit = PAGINATION.DEFAULT_LIMIT, status, voucher_type, payment_method, search } = {}) {
    const safeLimit = Math.min(limit, 100);
    const offset = (page - 1) * safeLimit;

    // Payment vouchers for this branch (payee_type='branch' and payee_id=branchId)
    let query = supabase
      .from('payment_vouchers')
      .select('*', { count: 'exact' })
      .eq('payee_type', 'branch')
      .eq('payee_id', branchId);

    if (status) query = query.eq('status', status);
    if (voucher_type) query = query.eq('voucher_type', voucher_type);
    if (payment_method) query = query.eq('payment_method', payment_method);
    if (search) query = query.ilike('voucher_ref', `%${search}%`);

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
      .from('payment_vouchers')
      .select('*')
      .eq('id', id)
      .eq('payee_type', 'branch')
      .eq('payee_id', branchId)
      .single();

    if (error || !data) throw new NotFoundError('Payment voucher not found');
    return data;
  }
}

module.exports = new PaymentVouchersService();
