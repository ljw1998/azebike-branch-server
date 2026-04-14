const branchUsersService = require('../services/branchUsers.service');
const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');

class BranchUsersController {
  async list(req, res, next) {
    try {
      const branchIds = req.user.branchIds;
      const { search, status, page, limit } = req.query;
      const result = await branchUsersService.list(branchIds, {
        search, status,
        page: page ? parseInt(page) : undefined,
        limit: limit ? parseInt(limit) : undefined,
      });
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: result.data, pagination: result.pagination }));
    } catch (error) { next(error); }
  }

  async getById(req, res, next) {
    try {
      const user = await branchUsersService.getById(req.params.id, req.user.branchIds);
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: user }));
    } catch (error) { next(error); }
  }

  async create(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const result = await branchUsersService.create(req.body, req.user.id, branchId);
      res.status(201).json(formatSuccessResponse({
        message: 'User created successfully',
        data: { user: result.user, tempPassword: result.tempPassword },
      }));
    } catch (error) { next(error); }
  }

  async update(req, res, next) {
    try {
      const user = await branchUsersService.update(req.params.id, req.body, req.user.branchIds);
      res.json(formatSuccessResponse({ message: 'User updated', data: user }));
    } catch (error) { next(error); }
  }

  async resetPassword(req, res, next) {
    try {
      const result = await branchUsersService.resetPassword(req.params.id, req.user.branchIds);
      res.json(formatSuccessResponse({
        message: 'Password reset successfully',
        data: { tempPassword: result.tempPassword },
      }));
    } catch (error) { next(error); }
  }
}

module.exports = new BranchUsersController();
