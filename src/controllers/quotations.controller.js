const quotationsService = require('../services/quotations.service');
const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');

class QuotationsController {
  async tabCounts(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const { search } = req.query;
      const counts = await quotationsService.getTabCounts(branchId, { search });
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: counts }));
    } catch (error) { next(error); }
  }

  async list(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const { page, limit, status, search } = req.query;
      const result = await quotationsService.list(branchId, {
        page: page ? parseInt(page) : undefined,
        limit: limit ? parseInt(limit) : undefined,
        status, search,
      });
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: result.data, pagination: result.pagination }));
    } catch (error) { next(error); }
  }

  async getById(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const quotation = await quotationsService.getById(req.params.id, branchId);
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: quotation }));
    } catch (error) { next(error); }
  }

  async approve(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const quotation = await quotationsService.approve(req.params.id, branchId, req.user.id);
      res.json(formatSuccessResponse({ message: 'Quotation approved', data: quotation }));
    } catch (error) { next(error); }
  }

  async reject(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const quotation = await quotationsService.reject(req.params.id, branchId, req.user.id, req.body.branch_rejection_reason);
      res.json(formatSuccessResponse({ message: 'Quotation rejected', data: quotation }));
    } catch (error) { next(error); }
  }
}

module.exports = new QuotationsController();
