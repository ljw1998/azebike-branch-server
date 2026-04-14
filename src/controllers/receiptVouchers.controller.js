const service = require('../services/receiptVouchers.service');
const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');

class ReceiptVouchersController {
  async list(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const { page, limit, status, payment_method, search } = req.query;
      const result = await service.list(branchId, { page: page ? parseInt(page) : undefined, limit: limit ? parseInt(limit) : undefined, status, payment_method, search });
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: result.data, pagination: result.pagination }));
    } catch (error) { next(error); }
  }

  async getById(req, res, next) {
    try {
      const data = await service.getById(req.params.id, req.user.primaryBranchId);
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data }));
    } catch (error) { next(error); }
  }
}

module.exports = new ReceiptVouchersController();
