const supabase = require('../config/database');
const { PAGINATION } = require('../config/constants');
const { NotFoundError, BadRequestError, ForbiddenError } = require('../utils/errors');
const notificationsService = require('./notifications.service');

class OrderService {
  /**
   * Generate the next order_ref (SO-YYYY-XXXX).
   */
  async generateOrderRef() {
    const year = new Date().getFullYear();
    const prefix = `SO-${year}-`;

    const { data } = await supabase
      .from('sales_orders')
      .select('order_ref')
      .like('order_ref', `${prefix}%`)
      .order('order_ref', { ascending: false })
      .limit(1);

    let nextNum = 1;
    if (data && data.length > 0) {
      const lastNum = parseInt(data[0].order_ref.replace(prefix, ''), 10);
      nextNum = lastNum + 1;
    }

    return `${prefix}${String(nextNum).padStart(4, '0')}`;
  }

  /**
   * Get tab counts for sales orders.
   */
  async getTabCounts(branchId, { search, orderType } = {}) {
    let query = supabase
      .from('sales_orders')
      .select('status', { count: 'exact', head: false })
      .eq('branch_id', branchId);

    if (search) query = query.ilike('order_ref', `%${search}%`);
    if (orderType) query = query.eq('order_type', orderType);

    const { data, error } = await query;
    if (error) throw error;

    const counts = {};
    for (const row of (data || [])) {
      counts[row.status] = (counts[row.status] || 0) + 1;
    }
    return counts;
  }

  /**
   * List sales orders for a branch.
   */
  async listOrders(branchId, { status, search, page, limit, orderType } = {}) {
    page = page || PAGINATION.DEFAULT_PAGE;
    limit = Math.min(limit || PAGINATION.DEFAULT_LIMIT, PAGINATION.MAX_LIMIT);
    const offset = (page - 1) * limit;

    let query = supabase
      .from('sales_orders')
      .select(
        `*,
         customers:customer_id(id, name, phone),
         items:sales_order_items(
           id, quantity, unit_price, is_free_gift,
           product_variants:product_variant_id(id, variant_name, sku_code, products:product_id(id, name))
         ),
         loan_applications(id, status, applied_amount, loan_providers:loan_provider_id(id, name))`,
        { count: 'exact' }
      )
      .eq('branch_id', branchId);

    if (status) {
      // Support comma-separated statuses
      const statuses = status.split(',').map((s) => s.trim()).filter(Boolean);
      if (statuses.length === 1) {
        query = query.eq('status', statuses[0]);
      } else if (statuses.length > 1) {
        query = query.in('status', statuses);
      }
    }

    if (search) {
      query = query.or(`order_ref.ilike.%${search}%`);
    }

    if (orderType) {
      query = query.eq('order_type', orderType);
    }

    query = query
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    const { data, error, count } = await query;
    if (error) throw error;

    const totalPages = Math.ceil(count / limit);

    return {
      orders: data || [],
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
   * Get a single order with items.
   */
  async getOrder(orderId, branchId) {
    const { data: order, error } = await supabase
      .from('sales_orders')
      .select(
        `*,
         branches:branch_id(id, name, code, billing_mode, address, postcode, city, state, gps_lat, gps_lng),
         customers:customer_id(id, name, phone, email, address, address_postcode, address_city, address_state, address_gps_lat, address_gps_lng),
         branch_approved_by_user:branch_approved_by(id, full_name),
         hq_approved_by_user:hq_approved_by(id, full_name)`
      )
      .eq('id', orderId)
      .eq('branch_id', branchId)
      .single();

    if (error || !order) {
      throw new NotFoundError('Order not found');
    }

    // Fetch items
    const { data: items } = await supabase
      .from('sales_order_items')
      .select(`*, product_variants:product_variant_id(id, variant_name, sku_code, products:product_id(id, name))`)
      .eq('order_id', orderId)
      .order('created_at', { ascending: true });

    // Fetch status log
    const { data: statusLog } = await supabase
      .from('order_status_log')
      .select('*, changed_by_user:changed_by(id, full_name)')
      .eq('order_id', orderId)
      .eq('order_type', 'sales')
      .order('changed_at', { ascending: false });

    // Fetch invoices linked to this sales order
    const { data: invoices } = await supabase
      .from('invoices')
      .select('id, invoice_ref, invoice_type, status, total_amount, paid_amount, balance')
      .eq('source_type', 'sales_order')
      .eq('source_id', orderId)
      .order('created_at', { ascending: false });

    // Fetch payment vouchers linked to this sales order
    const { data: paymentVouchers } = await supabase
      .from('payment_vouchers')
      .select('id, voucher_ref, voucher_type, status, amount, payment_method, notes')
      .eq('related_sales_order_id', orderId)
      .order('created_at', { ascending: false });

    return {
      ...order,
      items: items || [],
      status_log: statusLog || [],
      invoices: invoices || [],
      payment_vouchers: paymentVouchers || [],
    };
  }

  /**
   * Create a sales order with items.
   */
  async createOrder(branchId, userId, data, user = {}) {
    // Permission gate: only users with `orders.create_branch_purchase` (or system roles)
    // are allowed to create branch_purchase orders. Everyone else is forced into
    // customer_purchase regardless of what the client sent.
    if (data.order_type === 'branch_purchase'
        && !user.isSystemRole
        && !(user.permissions || []).includes('orders.create_branch_purchase')) {
      throw new ForbiddenError('You do not have permission to create branch purchase orders');
    }

    const orderRef = await this.generateOrderRef();

    // Resolve the BUYER's tier — i.e. the customer this order is being created for,
    // NOT the branch. For a branch_purchase order the customer IS the branch-as-customer
    // (which carries the branch's tier_id). For a customer_purchase order the customer
    // is a real end-customer who normally has no tier_id, so prices fall back to default_price.
    let tierId = null;
    if (data.customer_id) {
      const { data: customer } = await supabase
        .from('customers')
        .select('tier_id')
        .eq('id', data.customer_id)
        .single();
      tierId = customer?.tier_id || null;
    }

    // Fetch active discounts
    const today = new Date().toISOString().split('T')[0];
    const variantIds = data.items.map((i) => i.product_variant_id);

    const [variantsRes, tierPricesRes, discountsRes] = await Promise.all([
      supabase
        .from('product_variants')
        .select('id, default_price')
        .in('id', variantIds),
      tierId
        ? supabase
            .from('product_variant_prices')
            .select('product_variant_id, price')
            .eq('tier_id', tierId)
            .in('product_variant_id', variantIds)
        : { data: [] },
      supabase
        .from('product_variant_discounts')
        .select('product_variant_id, discount_amount, hq_portion, branch_portion')
        .in('product_variant_id', variantIds)
        .lte('effective_from', today)
        .or(`effective_to.is.null,effective_to.gte.${today}`),
    ]);

    const variantMap = Object.fromEntries(
      (variantsRes.data || []).map((v) => [v.id, v])
    );
    const tierPriceMap = Object.fromEntries(
      (tierPricesRes.data || []).map((tp) => [tp.product_variant_id, tp.price])
    );
    const discountMap = Object.fromEntries(
      (discountsRes.data || []).map((d) => [d.product_variant_id, d])
    );

    // All newly created orders start in `new_order` status regardless of the creator's role.
    // If delivery_to is branch_address, auto-fill from branch record when frontend didn't send details
    let deliveryAddress = data.delivery_address || null;
    let deliveryPostcode = data.delivery_postcode || null;
    let deliveryCity = data.delivery_city || null;
    let deliveryState = data.delivery_state || null;
    let deliveryLat = data.delivery_gps_lat || null;
    let deliveryLng = data.delivery_gps_lng || null;

    if (data.delivery_to === 'branch_address' && deliveryAddress && (!deliveryPostcode || !deliveryCity || !deliveryState)) {
      const { data: branch } = await supabase
        .from('branches')
        .select('address, postcode, city, state, gps_lat, gps_lng')
        .eq('id', branchId)
        .single();
      if (branch) {
        if (!deliveryAddress) deliveryAddress = branch.address || null;
        if (!deliveryPostcode) deliveryPostcode = branch.postcode || null;
        if (!deliveryCity) deliveryCity = branch.city || null;
        if (!deliveryState) deliveryState = branch.state || null;
        if (!deliveryLat) deliveryLat = branch.gps_lat || null;
        if (!deliveryLng) deliveryLng = branch.gps_lng || null;
      }
    }

    // If address is set but postcode/city/state still null, clear address to satisfy DB constraint
    if (deliveryAddress && (!deliveryPostcode || !deliveryCity || !deliveryState)) {
      deliveryAddress = null;
      deliveryPostcode = null;
      deliveryCity = null;
      deliveryState = null;
    }

    // Insert order
    const { data: order, error: orderError } = await supabase
      .from('sales_orders')
      .insert({
        order_ref: orderRef,
        branch_id: branchId,
        customer_id: data.customer_id,
        order_type: data.order_type,
        is_self_pickup: data.is_self_pickup || false,
        delivery_address: deliveryAddress,
        delivery_gps_lat: deliveryLat,
        delivery_gps_lng: deliveryLng,
        delivery_postcode: deliveryPostcode,
        delivery_city: deliveryCity,
        delivery_state: deliveryState,
        delivery_to: data.delivery_to || null,
        preferred_delivery_date: data.preferred_delivery_date || null,
        preferred_delivery_time_slot: data.preferred_delivery_time_slot || null,
        delivery_remarks: data.delivery_remarks || null,
        status: 'new_order',
        is_cod: data.order_type === 'branch_purchase' ? false : (data.is_cod || false),
        cod_amount: data.order_type !== 'branch_purchase' && data.is_cod ? (data.cod_amount || null) : null,
        requires_loan_application: data.requires_loan_application || false,
        discount_voucher_amount: data.discount_voucher_amount || null,
        customer_deposit_amount: data.customer_deposit_amount || null,
        deposit_handling: data.deposit_handling || null,
        notes: data.notes || null,
        created_by: userId,
      })
      .select()
      .single();

    if (orderError) throw orderError;

    // Insert items with price resolution and discount snapshot
    const itemRows = data.items.map((item) => {
      const variant = variantMap[item.product_variant_id];
      const tierPrice = tierPriceMap[item.product_variant_id];
      const unitPrice = item.is_free_gift ? 0 : (tierPrice != null ? Number(tierPrice) : Number(variant?.default_price || 0));
      const discount = discountMap[item.product_variant_id];

      return {
        order_id: order.id,
        product_variant_id: item.product_variant_id,
        quantity: item.quantity,
        unit_price: unitPrice,
        is_free_gift: item.is_free_gift || false,
        hq_mandated_discount_amount: discount && !item.is_free_gift ? discount.discount_amount : null,
        hq_mandated_discount_hq_portion: discount && !item.is_free_gift ? discount.hq_portion : null,
        hq_mandated_discount_branch_portion: discount && !item.is_free_gift ? discount.branch_portion : null,
      };
    });

    const { error: itemsError } = await supabase
      .from('sales_order_items')
      .insert(itemRows);

    if (itemsError) throw itemsError;

    // Log status
    await supabase.from('order_status_log').insert({
      order_id: order.id,
      order_type: 'sales',
      from_status: null,
      to_status: 'new_order',
      changed_by: userId,
      notes: 'Order created',
    });

    // Fan-out notification: tell same-branch approvers a new PO was created
    try {
      const approvers = await notificationsService.findBranchUsersWithPermission(
        branchId,
        'orders.approve_branch',
        { exclude: [userId] }
      );
      const actorName = user.fullName || user.email || 'A branch user';
      await notificationsService.notify({
        recipients: approvers,
        type: 'order_created',
        title: 'New Purchase Order Created',
        message: `${actorName} created ${orderRef}.`,
        referenceId: order.id,
        referenceType: 'sales_order',
        actorId: userId,
      });
    } catch (e) {
      console.error('[order.createOrder] notify failed:', e.message);
    }

    return this.getOrder(order.id, branchId);
  }

  /**
   * Update a sales order (only in new_order).
   * Orders already submitted for approval must be reverted to new_order first.
   */
  async updateOrder(orderId, branchId, userId, data) {
    const { data: order, error } = await supabase
      .from('sales_orders')
      .select('id, status, order_type, is_invoiced, customer_id')
      .eq('id', orderId)
      .eq('branch_id', branchId)
      .single();

    if (error || !order) throw new NotFoundError('Order not found');

    const editableStatuses = ['new_order'];
    if (!editableStatuses.includes(order.status)) {
      throw new BadRequestError(`Order cannot be edited in ${order.status} status`);
    }

    // If invoiced, block financial fields and items
    if (order.is_invoiced) {
      const blockedFields = ['discount_voucher_amount', 'customer_deposit_amount', 'deposit_handling', 'requires_loan_application'];
      const attempted = blockedFields.filter((f) => data[f] !== undefined);
      if (attempted.length > 0) {
        throw new BadRequestError(`Cannot modify ${attempted.join(', ')} after invoice has been issued`);
      }
      if (Array.isArray(data.items) && data.items.length > 0) {
        throw new BadRequestError('Cannot modify line items after invoice has been issued');
      }
    }

    const allowedFields = [
      'delivery_address', 'delivery_gps_lat', 'delivery_gps_lng', 'delivery_to',
      'delivery_postcode', 'delivery_city', 'delivery_state',
      'preferred_delivery_date', 'preferred_delivery_time_slot', 'delivery_remarks',
      'is_cod', 'cod_amount',
      'discount_voucher_amount', 'customer_deposit_amount', 'deposit_handling',
      'notes', 'is_self_pickup', 'requires_loan_application',
    ];
    const filtered = {};
    for (const key of allowedFields) {
      if (data[key] !== undefined) {
        filtered[key] = data[key];
      }
    }

    const hasFieldUpdates = Object.keys(filtered).length > 0;
    const hasItemUpdates = Array.isArray(data.items) && data.items.length > 0;

    if (!hasFieldUpdates && !hasItemUpdates) {
      throw new BadRequestError('No valid fields to update');
    }

    // Update order fields
    if (hasFieldUpdates) {
      filtered.updated_at = new Date().toISOString();
      const { error: updateError } = await supabase
        .from('sales_orders')
        .update(filtered)
        .eq('id', orderId);

      if (updateError) throw updateError;
    }

    // Replace items if provided
    if (hasItemUpdates) {
      const { error: deleteError } = await supabase
        .from('sales_order_items')
        .delete()
        .eq('order_id', orderId);

      if (deleteError) throw deleteError;

      // Re-resolve pricing using the BUYER's tier_id (the customer this order is for),
      // NOT the branch's tier. customer_purchase orders to a real customer must NOT
      // pick up the branch tier price.
      const customerIdForTier = data.customer_id ?? order.customer_id;
      let tierId = null;
      if (customerIdForTier) {
        const { data: customer } = await supabase
          .from('customers')
          .select('tier_id')
          .eq('id', customerIdForTier)
          .single();
        tierId = customer?.tier_id || null;
      }
      const today = new Date().toISOString().split('T')[0];
      const variantIds = data.items.map((i) => i.product_variant_id);

      const [variantsRes, tierPricesRes, discountsRes] = await Promise.all([
        supabase.from('product_variants').select('id, default_price').in('id', variantIds),
        tierId
          ? supabase.from('product_variant_prices').select('product_variant_id, price').eq('tier_id', tierId).in('product_variant_id', variantIds)
          : { data: [] },
        supabase.from('product_variant_discounts')
          .select('product_variant_id, discount_amount, hq_portion, branch_portion')
          .in('product_variant_id', variantIds)
          .lte('effective_from', today)
          .or(`effective_to.is.null,effective_to.gte.${today}`),
      ]);

      const variantMap = Object.fromEntries((variantsRes.data || []).map((v) => [v.id, v]));
      const tierPriceMap = Object.fromEntries((tierPricesRes.data || []).map((tp) => [tp.product_variant_id, tp.price]));
      const discountMap = Object.fromEntries((discountsRes.data || []).map((d) => [d.product_variant_id, d]));

      const isCustomerPurchase = order.order_type === 'customer_purchase';
      const itemRows = data.items.map((item) => {
        const variant = variantMap[item.product_variant_id];
        const tierPrice = tierPriceMap[item.product_variant_id];
        const unitPrice = item.is_free_gift ? 0 : (tierPrice != null ? Number(tierPrice) : Number(variant?.default_price || 0));
        const discount = isCustomerPurchase ? discountMap[item.product_variant_id] : null;

        return {
          order_id: orderId,
          product_variant_id: item.product_variant_id,
          quantity: item.quantity,
          unit_price: unitPrice,
          is_free_gift: item.is_free_gift || false,
          hq_mandated_discount_amount: discount ? discount.discount_amount : null,
          hq_mandated_discount_hq_portion: discount ? discount.hq_portion : null,
          hq_mandated_discount_branch_portion: discount ? discount.branch_portion : null,
        };
      });

      const { error: itemsError } = await supabase.from('sales_order_items').insert(itemRows);
      if (itemsError) throw itemsError;
    }

    // Audit-trail entry so admin's status history shows that branch made an edit.
    // We re-use the order_status_log table; from_status === to_status because the
    // status itself didn't change, only the contents of the order.
    const editParts = [];
    if (hasFieldUpdates) editParts.push('details');
    if (hasItemUpdates) editParts.push('line items');
    await supabase.from('order_status_log').insert({
      order_id: orderId,
      order_type: 'sales',
      from_status: order.status,
      to_status: order.status,
      changed_by: userId,
      notes: `Branch edited ${editParts.join(' and ')}`,
    });

    return this.getOrder(orderId, branchId);
  }

  /**
   * Put an order on hold (with reason). Logs to order_status_log so admin can see it.
   */
  async setOnHold(orderId, branchId, userId, notes) {
    const { data: order, error } = await supabase
      .from('sales_orders')
      .select('id, status, order_ref, created_by')
      .eq('id', orderId)
      .eq('branch_id', branchId)
      .single();

    if (error || !order) throw new NotFoundError('Order not found');

    if (['completed', 'cancelled', 'on_hold'].includes(order.status)) {
      throw new BadRequestError(`Cannot put order on hold in status: ${order.status}`);
    }

    const { error: updateError } = await supabase
      .from('sales_orders')
      .update({ status: 'on_hold', updated_at: new Date().toISOString() })
      .eq('id', orderId);

    if (updateError) throw updateError;

    await supabase.from('order_status_log').insert({
      order_id: orderId,
      order_type: 'sales',
      from_status: order.status,
      to_status: 'on_hold',
      changed_by: userId,
      notes: notes || 'Put on hold by branch',
    });

    // Notify: order creator + same-branch approvers + HQ sales managers
    try {
      const [approvers, hqUsers] = await Promise.all([
        notificationsService.findBranchUsersWithPermission(branchId, 'orders.approve_branch', { exclude: [userId] }),
        notificationsService.findAdminUsersWithPermission('sales_orders.manage'),
      ]);
      const recipients = [...new Set([order.created_by, ...approvers, ...hqUsers])];
      await notificationsService.notify({
        recipients,
        type: 'order_status_changed',
        title: 'Purchase Order On Hold',
        message: `${order.order_ref} has been put on hold.${notes ? ` Reason: ${notes}` : ''}`,
        referenceId: orderId,
        referenceType: 'sales_order',
        actorId: userId,
      });
    } catch (e) {
      console.error('[order.setOnHold] notify failed:', e.message);
    }

    return this.getOrder(orderId, branchId);
  }

  /**
   * Branch approve: new_order → pending_branch_approval
   * Then based on order_type, advance to next status.
   */
  async branchApprove(orderId, branchId, userId) {
    const { data: order, error } = await supabase
      .from('sales_orders')
      .select('id, status, order_type, requires_loan_application, order_ref, created_by')
      .eq('id', orderId)
      .eq('branch_id', branchId)
      .single();

    if (error || !order) throw new NotFoundError('Order not found');

    if (order.status !== 'pending_branch_approval') {
      throw new BadRequestError(`Cannot approve order in status: ${order.status}`);
    }

    // Determine next status
    let nextStatus;
    if (order.order_type === 'branch_purchase') {
      nextStatus = 'pending_hq_approval';
    } else if (order.requires_loan_application) {
      nextStatus = 'pending_payment';
    } else {
      nextStatus = 'processing';
    }

    const now = new Date().toISOString();
    const { error: updateError } = await supabase
      .from('sales_orders')
      .update({
        status: nextStatus,
        branch_approved_by: userId,
        branch_approved_at: now,
        official_order_date: now.split('T')[0],
      })
      .eq('id', orderId);

    if (updateError) throw updateError;

    await supabase.from('order_status_log').insert({
      order_id: orderId,
      order_type: 'sales',
      from_status: 'pending_branch_approval',
      to_status: nextStatus,
      changed_by: userId,
      notes: 'Branch approved',
    });

    // Notify: order creator (it moved forward) + HQ CS (they own the next queue)
    try {
      const hqUsers = await notificationsService.findAdminUsersWithPermission('sales_orders.manage');
      const recipients = [...new Set([order.created_by, ...hqUsers])];
      await notificationsService.notify({
        recipients,
        type: 'order_status_changed',
        title: 'Purchase Order Branch Approved',
        message: `${order.order_ref} has been branch approved and moved to ${nextStatus.replace(/_/g, ' ')}.`,
        referenceId: orderId,
        referenceType: 'sales_order',
        actorId: userId,
      });
    } catch (e) {
      console.error('[order.branchApprove] notify failed:', e.message);
    }

    return this.getOrder(orderId, branchId);
  }

  /**
   * Revert an order from pending_branch_approval back to new_order so it can be edited again.
   * Only allowed when the current status is pending_branch_approval.
   */
  async revertToNewOrder(orderId, branchId, userId) {
    const { data: order, error } = await supabase
      .from('sales_orders')
      .select('id, status, order_ref, created_by')
      .eq('id', orderId)
      .eq('branch_id', branchId)
      .single();

    if (error || !order) throw new NotFoundError('Order not found');

    if (order.status !== 'pending_branch_approval') {
      throw new BadRequestError(`Cannot revert order in status: ${order.status}`);
    }

    const { error: updateError } = await supabase
      .from('sales_orders')
      .update({ status: 'new_order' })
      .eq('id', orderId);

    if (updateError) throw updateError;

    await supabase.from('order_status_log').insert({
      order_id: orderId,
      order_type: 'sales',
      from_status: 'pending_branch_approval',
      to_status: 'new_order',
      changed_by: userId,
      notes: 'Reverted to new order for editing',
    });

    // Notify: order creator so they know it's editable again
    try {
      const approvers = await notificationsService.findBranchUsersWithPermission(branchId, 'orders.approve_branch', { exclude: [userId] });
      const recipients = [...new Set([order.created_by, ...approvers])];
      await notificationsService.notify({
        recipients,
        type: 'order_status_changed',
        title: 'Purchase Order Reverted to New Order',
        message: `${order.order_ref} has been reverted to New Order and can be edited again.`,
        referenceId: orderId,
        referenceType: 'sales_order',
        actorId: userId,
      });
    } catch (e) {
      console.error('[order.revertToNewOrder] notify failed:', e.message);
    }

    return this.getOrder(orderId, branchId);
  }

  /**
   * Submit for approval: new_order → pending_branch_approval
   */
  async submitForApproval(orderId, branchId, userId) {
    const { data: order, error } = await supabase
      .from('sales_orders')
      .select('id, status, order_ref')
      .eq('id', orderId)
      .eq('branch_id', branchId)
      .single();

    if (error || !order) throw new NotFoundError('Order not found');

    if (order.status !== 'new_order') {
      throw new BadRequestError(`Cannot submit order in status: ${order.status}`);
    }

    const { error: updateError } = await supabase
      .from('sales_orders')
      .update({ status: 'pending_branch_approval' })
      .eq('id', orderId);

    if (updateError) throw updateError;

    await supabase.from('order_status_log').insert({
      order_id: orderId,
      order_type: 'sales',
      from_status: 'new_order',
      to_status: 'pending_branch_approval',
      changed_by: userId,
      notes: 'Submitted for branch approval',
    });

    // Notify: same-branch approvers — their queue now has a PO awaiting approval
    try {
      const approvers = await notificationsService.findBranchUsersWithPermission(branchId, 'orders.approve_branch', { exclude: [userId] });
      await notificationsService.notify({
        recipients: approvers,
        type: 'order_pending_branch_approval',
        title: 'Purchase Order Awaiting Your Approval',
        message: `${order.order_ref} has been submitted and is awaiting branch approval.`,
        referenceId: orderId,
        referenceType: 'sales_order',
        actorId: userId,
      });
    } catch (e) {
      console.error('[order.submitForApproval] notify failed:', e.message);
    }

    return this.getOrder(orderId, branchId);
  }

  /**
   * Cancel an order (from any pre-completed status).
   */
  async cancelOrder(orderId, branchId, userId, notes) {
    const { data: order, error } = await supabase
      .from('sales_orders')
      .select('id, status, order_ref, created_by')
      .eq('id', orderId)
      .eq('branch_id', branchId)
      .single();

    if (error || !order) throw new NotFoundError('Order not found');

    if (['completed', 'cancelled'].includes(order.status)) {
      throw new BadRequestError(`Cannot cancel order in status: ${order.status}`);
    }

    const previousStatus = order.status;
    const now = new Date().toISOString();
    const { error: updateError } = await supabase
      .from('sales_orders')
      .update({ status: 'cancelled', cancelled_by: userId, cancelled_at: now })
      .eq('id', orderId);

    if (updateError) throw updateError;

    await supabase.from('order_status_log').insert({
      order_id: orderId,
      order_type: 'sales',
      from_status: previousStatus,
      to_status: 'cancelled',
      changed_by: userId,
      notes,
    });

    // Notify: order creator + same-branch approvers + HQ (if order was already beyond new_order)
    try {
      const approvers = await notificationsService.findBranchUsersWithPermission(branchId, 'orders.approve_branch', { exclude: [userId] });
      const hqUsers = previousStatus !== 'new_order'
        ? await notificationsService.findAdminUsersWithPermission('sales_orders.manage')
        : [];
      const recipients = [...new Set([order.created_by, ...approvers, ...hqUsers])];
      await notificationsService.notify({
        recipients,
        type: 'order_status_changed',
        title: 'Purchase Order Cancelled',
        message: `${order.order_ref} has been cancelled.${notes ? ` Reason: ${notes}` : ''}`,
        referenceId: orderId,
        referenceType: 'sales_order',
        actorId: userId,
      });
    } catch (e) {
      console.error('[order.cancelOrder] notify failed:', e.message);
    }

    return this.getOrder(orderId, branchId);
  }
}

module.exports = new OrderService();
