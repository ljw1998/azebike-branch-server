const supabase = require('../config/database');
const { PAGINATION } = require('../config/constants');
const { NotFoundError, ForbiddenError } = require('../utils/errors');

class CustomerService {
  /**
   * List customers for a branch (excludes branch-as-customer records).
   */
  async listCustomers(branchId, { search, page, limit } = {}) {
    page = page || PAGINATION.DEFAULT_PAGE;
    limit = Math.min(limit || PAGINATION.DEFAULT_LIMIT, PAGINATION.MAX_LIMIT);
    const offset = (page - 1) * limit;

    let query = supabase
      .from('customers')
      .select('id, name, phone, email, address, address_gps_lat, address_gps_lng, address_postcode, address_city, address_state, id_number, id_type, linked_branch_id, created_at', { count: 'exact' })
      .eq('branch_id', branchId)
      .is('linked_branch_id', null); // Exclude branch-as-customer records

    if (search) {
      query = query.or(`name.ilike.%${search}%,phone.ilike.%${search}%,email.ilike.%${search}%`);
    }

    query = query
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    const { data, error, count } = await query;
    if (error) throw error;

    const totalPages = Math.ceil(count / limit);

    return {
      customers: data || [],
      pagination: {
        page,
        limit,
        totalItems: count,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1,
      },
    };
  }

  /**
   * Get a single customer (must belong to the branch).
   */
  async getCustomer(customerId, branchId) {
    const { data, error } = await supabase
      .from('customers')
      .select('id, name, phone, email, address, address_gps_lat, address_gps_lng, address_postcode, address_city, address_state, id_number, id_type, created_by, created_at')
      .eq('id', customerId)
      .eq('branch_id', branchId)
      .is('linked_branch_id', null)
      .single();

    if (error || !data) {
      throw new NotFoundError('Customer not found');
    }

    return data;
  }

  /**
   * Create a customer for the branch.
   */
  async createCustomer(branchId, userId, data) {
    const { data: customer, error } = await supabase
      .from('customers')
      .insert({
        name: data.name,
        phone: data.phone || null,
        email: data.email || null,
        address: data.address || null,
        address_gps_lat: data.address_gps_lat || null,
        address_gps_lng: data.address_gps_lng || null,
        address_postcode: data.address_postcode || null,
        address_city: data.address_city || null,
        address_state: data.address_state || null,
        id_number: data.id_number || null,
        id_type: data.id_type || null,
        branch_id: branchId,
        linked_branch_id: null,
        tier_id: null, // End customers don't have tiers
        created_by: userId,
      })
      .select()
      .single();

    if (error) throw error;
    return customer;
  }

  /**
   * Update a customer (must belong to the branch).
   */
  async updateCustomer(customerId, branchId, data) {
    // Verify ownership
    await this.getCustomer(customerId, branchId);

    const updates = {};
    if (data.name !== undefined) updates.name = data.name;
    if (data.phone !== undefined) updates.phone = data.phone;
    if (data.email !== undefined) updates.email = data.email;
    if (data.address !== undefined) updates.address = data.address;
    if (data.address_gps_lat !== undefined) updates.address_gps_lat = data.address_gps_lat;
    if (data.address_gps_lng !== undefined) updates.address_gps_lng = data.address_gps_lng;
    if (data.address_postcode !== undefined) updates.address_postcode = data.address_postcode;
    if (data.address_city !== undefined) updates.address_city = data.address_city;
    if (data.address_state !== undefined) updates.address_state = data.address_state;
    if (data.id_number !== undefined) updates.id_number = data.id_number;
    if (data.id_type !== undefined) updates.id_type = data.id_type;

    if (Object.keys(updates).length === 0) {
      return this.getCustomer(customerId, branchId);
    }

    const { data: customer, error } = await supabase
      .from('customers')
      .update(updates)
      .eq('id', customerId)
      .eq('branch_id', branchId)
      .select()
      .single();

    if (error) throw error;
    return customer;
  }
  /**
   * Get branch-as-customer records (for branch_purchase orders).
   */
  async getBranchCustomers() {
    const { data, error } = await supabase
      .from('customers')
      .select('id, name, phone, email, address, address_gps_lat, address_gps_lng, address_postcode, address_city, address_state, tier_id, linked_branch_id')
      .not('linked_branch_id', 'is', null);
    if (error) throw error;
    return data || [];
  }
}

module.exports = new CustomerService();
