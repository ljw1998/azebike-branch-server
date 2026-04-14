const loanProvidersService = require('../services/loanProviders.service');
const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');

class LoanProvidersController {
  async list(req, res, next) {
    try {
      const { is_active } = req.query;
      const data = await loanProvidersService.list({
        is_active: is_active !== undefined ? is_active === 'true' : undefined,
      });

      res.json(formatSuccessResponse({
        message: SuccessMessages.FETCHED,
        data,
      }));
    } catch (error) {
      next(error);
    }
  }

  async getById(req, res, next) {
    try {
      const data = await loanProvidersService.getById(req.params.id);

      res.json(formatSuccessResponse({
        message: SuccessMessages.FETCHED,
        data,
      }));
    } catch (error) {
      next(error);
    }
  }

  async create(req, res, next) {
    try {
      const data = await loanProvidersService.create(req.body, req.user.id);

      res.status(201).json(formatSuccessResponse({
        message: SuccessMessages.CREATED,
        data,
      }));
    } catch (error) {
      next(error);
    }
  }

  async update(req, res, next) {
    try {
      const data = await loanProvidersService.update(req.params.id, req.body);

      res.json(formatSuccessResponse({
        message: SuccessMessages.UPDATED,
        data,
      }));
    } catch (error) {
      next(error);
    }
  }

  async delete(req, res, next) {
    try {
      await loanProvidersService.delete(req.params.id);

      res.json(formatSuccessResponse({
        message: SuccessMessages.DELETED,
      }));
    } catch (error) {
      next(error);
    }
  }

  async updateStatus(req, res, next) {
    try {
      const data = await loanProvidersService.updateStatus(req.params.id, req.body.is_active);

      res.json(formatSuccessResponse({
        message: SuccessMessages.UPDATED,
        data,
      }));
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new LoanProvidersController();
