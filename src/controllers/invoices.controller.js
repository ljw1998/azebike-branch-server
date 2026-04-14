const invoicesService = require('../services/invoices.service');
const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');

class InvoicesController {
  async list(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const { page, limit, status, invoice_type, billing_mode, search } = req.query;
      const result = await invoicesService.list(branchId, {
        page: page ? parseInt(page) : undefined,
        limit: limit ? parseInt(limit) : undefined,
        status, invoice_type, billing_mode, search,
      });
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: result.data, pagination: result.pagination }));
    } catch (error) { next(error); }
  }

  async getById(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const invoice = await invoicesService.getById(req.params.id, branchId);
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: invoice }));
    } catch (error) { next(error); }
  }
}

module.exports = new InvoicesController();
