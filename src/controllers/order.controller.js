const orderService = require('../services/order.service');
const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');

class OrderController {
  async tabCounts(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const { search, order_type } = req.query;
      const counts = await orderService.getTabCounts(branchId, { search, orderType: order_type });
      res.status(200).json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: counts }));
    } catch (error) { next(error); }
  }

  async list(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const { status, search, page, limit, order_type } = req.query;

      const result = await orderService.listOrders(branchId, {
        status,
        search,
        page: page ? parseInt(page, 10) : undefined,
        limit: limit ? parseInt(limit, 10) : undefined,
        orderType: order_type,
      });

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.FETCHED,
          data: result.orders,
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
      const order = await orderService.getOrder(req.params.id, branchId);

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.FETCHED,
          data: order,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async create(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const order = await orderService.createOrder(branchId, req.user.id, req.body, req.user);

      res.status(201).json(
        formatSuccessResponse({
          message: SuccessMessages.CREATED,
          data: order,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async update(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const order = await orderService.updateOrder(req.params.id, branchId, req.user.id, req.body);

      res.status(200).json(
        formatSuccessResponse({
          message: 'Order updated',
          data: order,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async revertToNewOrder(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const order = await orderService.revertToNewOrder(req.params.id, branchId, req.user.id);

      res.status(200).json(
        formatSuccessResponse({
          message: 'Order reverted to new order',
          data: order,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async submitForApproval(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const order = await orderService.submitForApproval(req.params.id, branchId, req.user.id);

      res.status(200).json(
        formatSuccessResponse({
          message: 'Order submitted for approval',
          data: order,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async branchApprove(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const order = await orderService.branchApprove(req.params.id, branchId, req.user.id);

      res.status(200).json(
        formatSuccessResponse({
          message: 'Order approved',
          data: order,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async cancel(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const order = await orderService.cancelOrder(req.params.id, branchId, req.user.id, req.body.notes);

      res.status(200).json(
        formatSuccessResponse({
          message: 'Order cancelled',
          data: order,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async setOnHold(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const order = await orderService.setOnHold(req.params.id, branchId, req.user.id, req.body.notes);

      res.status(200).json(
        formatSuccessResponse({
          message: 'Order put on hold',
          data: order,
        })
      );
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new OrderController();
