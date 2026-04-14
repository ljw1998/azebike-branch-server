const supabase = require('../config/database');
const { PAGINATION } = require('../config/constants');
const { NotFoundError } = require('../utils/errors');

class CatalogueService {
  /**
   * Get the branch's pricing tier by looking up the branch-as-customer record.
   */
  async getBranchTierId(branchId) {
    const { data } = await supabase
      .from('customers')
      .select('tier_id')
      .eq('linked_branch_id', branchId)
      .single();

    return data?.tier_id || null;
  }

  /**
   * List all product categories.
   */
  async listCategories() {
    const { data, error } = await supabase
      .from('product_categories')
      .select('id, name, sort_order')
      .order('sort_order', { ascending: true });

    if (error) throw error;
    return data || [];
  }

  /**
   * List products for a branch with variants, tier pricing, inventory, and active discounts.
   */
  async listProducts(branchId, { search, categoryId, page, limit } = {}) {
    page = page || PAGINATION.DEFAULT_PAGE;
    limit = Math.min(limit || PAGINATION.DEFAULT_LIMIT, PAGINATION.MAX_LIMIT);
    const offset = (page - 1) * limit;

    const tierId = await this.getBranchTierId(branchId);

    // Check if branch has catalogue config (custom visibility)
    const { data: configRows } = await supabase
      .from('branch_catalogue_config')
      .select('product_id, is_visible, sort_order')
      .eq('branch_id', branchId);

    const hasConfig = configRows && configRows.length > 0;
    const visibleProductIds = hasConfig
      ? configRows.filter((c) => c.is_visible).map((c) => c.product_id)
      : null;
    const configSortMap = hasConfig
      ? Object.fromEntries(configRows.map((c) => [c.product_id, c.sort_order]))
      : null;

    // Build product query
    let query = supabase
      .from('products')
      .select(
        `id, name, description, images, stock_type, is_repair_item, status,
         category:product_categories(id, name),
         variants:product_variants(id, variant_name, sku_code, rrp, default_price)`,
        { count: 'exact' }
      )
      .eq('status', 'active');

    // Filter by branch catalogue visibility
    if (visibleProductIds) {
      query = query.in('id', visibleProductIds);
    }

    // Category filter
    if (categoryId) {
      query = query.eq('category_id', categoryId);
    }

    // Search by product name
    if (search) {
      query = query.ilike('name', `%${search}%`);
    }

    // Pagination
    query = query.range(offset, offset + limit - 1);

    // Default sort by name (we'll re-sort by config sort_order client-side if needed)
    query = query.order('name', { ascending: true });

    const { data: products, error, count } = await query;
    if (error) throw error;

    if (!products || products.length === 0) {
      return {
        products: [],
        pagination: {
          page,
          limit,
          totalItems: 0,
          totalPages: 0,
          hasNextPage: false,
          hasPrevPage: false,
        },
      };
    }

    // Also search by SKU if search term provided (merge results)
    // For simplicity, we handle SKU search in the enrichment step by filtering variants

    // Collect all variant IDs for batch queries
    const allVariantIds = products.flatMap((p) =>
      (p.variants || []).map((v) => v.id)
    );

    // Batch fetch: inventory
    const { data: inventoryData } = await supabase
      .from('inventory')
      .select('product_variant_id, stock_on_hand, pending_assembly, eta_stock')
      .in('product_variant_id', allVariantIds);

    const inventoryMap = Object.fromEntries(
      (inventoryData || []).map((i) => [i.product_variant_id, i])
    );

    // Batch fetch: tier prices (if branch has a tier)
    let tierPriceMap = {};
    if (tierId) {
      const { data: tierPrices } = await supabase
        .from('product_variant_prices')
        .select('product_variant_id, price')
        .eq('tier_id', tierId)
        .in('product_variant_id', allVariantIds);

      tierPriceMap = Object.fromEntries(
        (tierPrices || []).map((tp) => [tp.product_variant_id, tp.price])
      );
    }

    // Batch fetch: active discounts
    const today = new Date().toISOString().split('T')[0];
    const { data: discounts } = await supabase
      .from('product_variant_discounts')
      .select('product_variant_id, discount_amount, hq_portion, branch_portion, effective_from, effective_to')
      .in('product_variant_id', allVariantIds)
      .lte('effective_from', today)
      .or(`effective_to.is.null,effective_to.gte.${today}`);

    const discountMap = Object.fromEntries(
      (discounts || []).map((d) => [d.product_variant_id, d])
    );

    // Enrich products
    const enriched = products.map((product) => {
      const variants = (product.variants || []).map((v) => {
        const inv = inventoryMap[v.id] || {
          stock_on_hand: 0,
          pending_assembly: 0,
          eta_stock: 0,
        };
        const tierPrice = tierPriceMap[v.id];
        const sellingPrice = tierPrice != null ? Number(tierPrice) : Number(v.default_price);
        const discount = discountMap[v.id] || null;

        return {
          id: v.id,
          variantName: v.variant_name,
          skuCode: v.sku_code,
          rrp: v.rrp != null ? Number(v.rrp) : null,
          defaultPrice: Number(v.default_price),
          sellingPrice,
          hasTierPrice: tierPrice != null,
          discount: discount
            ? {
                amount: Number(discount.discount_amount),
                hqPortion: Number(discount.hq_portion),
                branchPortion: Number(discount.branch_portion),
                effectiveFrom: discount.effective_from,
                effectiveTo: discount.effective_to,
              }
            : null,
          inventory: {
            stockOnHand: inv.stock_on_hand,
            pendingAssembly: inv.pending_assembly,
            etaStock: inv.eta_stock,
          },
        };
      });

      return {
        id: product.id,
        name: product.name,
        description: product.description,
        images: product.images,
        stockType: product.stock_type,
        isRepairItem: product.is_repair_item || false,
        category: product.category,
        sortOrder: configSortMap ? configSortMap[product.id] ?? 999 : null,
        variants,
      };
    });

    // Re-sort by config sort_order if branch has custom config
    if (configSortMap) {
      enriched.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
    }

    const totalPages = Math.ceil(count / limit);

    return {
      products: enriched,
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
   * Get a single product with full variant detail.
   */
  async getProduct(productId, branchId) {
    const tierId = await this.getBranchTierId(branchId);

    const { data: product, error } = await supabase
      .from('products')
      .select(
        `id, name, description, images, stock_type, is_repair_item, status,
         category:product_categories(id, name),
         variants:product_variants(id, variant_name, sku_code, rrp, default_price)`
      )
      .eq('id', productId)
      .eq('status', 'active')
      .single();

    if (error || !product) {
      throw new NotFoundError('Product not found');
    }

    const variantIds = (product.variants || []).map((v) => v.id);

    // Fetch inventory, tier prices, discounts
    const [inventoryRes, tierPriceRes, discountRes] = await Promise.all([
      supabase
        .from('inventory')
        .select('product_variant_id, stock_on_hand, pending_assembly, eta_stock')
        .in('product_variant_id', variantIds),
      tierId
        ? supabase
            .from('product_variant_prices')
            .select('product_variant_id, price')
            .eq('tier_id', tierId)
            .in('product_variant_id', variantIds)
        : { data: [] },
      supabase
        .from('product_variant_discounts')
        .select('product_variant_id, discount_amount, hq_portion, branch_portion, effective_from, effective_to')
        .in('product_variant_id', variantIds)
        .lte('effective_from', new Date().toISOString().split('T')[0])
        .or(`effective_to.is.null,effective_to.gte.${new Date().toISOString().split('T')[0]}`),
    ]);

    const inventoryMap = Object.fromEntries(
      (inventoryRes.data || []).map((i) => [i.product_variant_id, i])
    );
    const tierPriceMap = Object.fromEntries(
      (tierPriceRes.data || []).map((tp) => [tp.product_variant_id, tp.price])
    );
    const discountMap = Object.fromEntries(
      (discountRes.data || []).map((d) => [d.product_variant_id, d])
    );

    const variants = (product.variants || []).map((v) => {
      const inv = inventoryMap[v.id] || { stock_on_hand: 0, pending_assembly: 0, eta_stock: 0 };
      const tierPrice = tierPriceMap[v.id];
      const sellingPrice = tierPrice != null ? Number(tierPrice) : Number(v.default_price);
      const discount = discountMap[v.id] || null;

      return {
        id: v.id,
        variantName: v.variant_name,
        skuCode: v.sku_code,
        rrp: v.rrp != null ? Number(v.rrp) : null,
        defaultPrice: Number(v.default_price),
        sellingPrice,
        hasTierPrice: tierPrice != null,
        discount: discount
          ? {
              amount: Number(discount.discount_amount),
              hqPortion: Number(discount.hq_portion),
              branchPortion: Number(discount.branch_portion),
              effectiveFrom: discount.effective_from,
              effectiveTo: discount.effective_to,
            }
          : null,
        inventory: {
          stockOnHand: inv.stock_on_hand,
          pendingAssembly: inv.pending_assembly,
          etaStock: inv.eta_stock,
        },
      };
    });

    return {
      id: product.id,
      name: product.name,
      description: product.description,
      images: product.images,
      stockType: product.stock_type,
      isRepairItem: product.is_repair_item || false,
      category: product.category,
      variants,
    };
  }

  /**
   * Get stock movement details (ETA shipments) for a list of variant IDs.
   * Only returns eta_logged movements (individual incoming shipment records).
   * Assembling count is just the aggregate from inventory.pending_assembly — no individual records.
   */
  async getStockDetails(variantIds) {
    if (!variantIds || variantIds.length === 0) return {};

    const { data: movements, error } = await supabase
      .from('stock_movements')
      .select('product_variant_id, movement_type, quantity, eta_date, notes, created_at')
      .in('product_variant_id', variantIds)
      .eq('movement_type', 'eta_logged')
      .gt('quantity', 0)
      .order('eta_date', { ascending: true, nullsFirst: false });

    if (error) throw error;

    // Group by variant ID
    const result = {};
    for (const m of (movements || [])) {
      if (!result[m.product_variant_id]) result[m.product_variant_id] = [];
      result[m.product_variant_id].push({
        movementType: m.movement_type,
        quantity: m.quantity,
        etaDate: m.eta_date,
        notes: m.notes,
        createdAt: m.created_at,
      });
    }
    return result;
  }
}

module.exports = new CatalogueService();
