const customerService = require('../services/customer.service');
const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');

class CustomerController {
  async list(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const { search, page, limit } = req.query;

      const result = await customerService.listCustomers(branchId, {
        search,
        page: page ? parseInt(page, 10) : undefined,
        limit: limit ? parseInt(limit, 10) : undefined,
      });

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.FETCHED,
          data: result.customers,
          pagination: result.pagination,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async get(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const customer = await customerService.getCustomer(req.params.id, branchId);

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.FETCHED,
          data: customer,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async create(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const customer = await customerService.createCustomer(branchId, req.user.id, req.body);

      res.status(201).json(
        formatSuccessResponse({
          message: SuccessMessages.CREATED,
          data: customer,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async update(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const customer = await customerService.updateCustomer(req.params.id, branchId, req.body);

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.UPDATED,
          data: customer,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async branchCustomers(req, res, next) {
    try {
      const data = await customerService.getBranchCustomers();
      res.status(200).json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data }));
    } catch (error) { next(error); }
  }
}

module.exports = new CustomerController();
