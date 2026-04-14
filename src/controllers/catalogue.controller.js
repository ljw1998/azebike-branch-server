const catalogueService = require('../services/catalogue.service');
const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');

class CatalogueController {
  async listCategories(req, res, next) {
    try {
      const categories = await catalogueService.listCategories();

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.FETCHED,
          data: categories,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async listProducts(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const { search, category_id, page, limit } = req.query;

      const result = await catalogueService.listProducts(branchId, {
        search,
        categoryId: category_id,
        page: page ? parseInt(page, 10) : undefined,
        limit: limit ? parseInt(limit, 10) : undefined,
      });

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.FETCHED,
          data: result.products,
          pagination: result.pagination,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async getProduct(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const { id } = req.params;

      const product = await catalogueService.getProduct(id, branchId);

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.FETCHED,
          data: product,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async getStockDetails(req, res, next) {
    try {
      const variantIds = req.query.variant_ids ? req.query.variant_ids.split(',') : [];
      const details = await catalogueService.getStockDetails(variantIds);

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.FETCHED,
          data: details,
        })
      );
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new CatalogueController();
