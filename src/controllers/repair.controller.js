const repairService = require('../services/repair.service');
const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');

class RepairController {
  async tabCounts(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const { search } = req.query;
      const counts = await repairService.getTabCounts(branchId, { search });
      res.status(200).json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: counts }));
    } catch (error) { next(error); }
  }

  async list(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const { status, search, page, limit } = req.query;
      const result = await repairService.listRepairs(branchId, {
        status, search,
        page: page ? parseInt(page, 10) : undefined,
        limit: limit ? parseInt(limit, 10) : undefined,
      });
      res.status(200).json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: result.repairs, pagination: result.pagination }));
    } catch (error) { next(error); }
  }

  async get(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const repair = await repairService.getRepair(req.params.id, branchId);
      res.status(200).json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: repair }));
    } catch (error) { next(error); }
  }

  async create(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const repair = await repairService.createRepair(branchId, req.user.id, req.body);
      res.status(201).json(formatSuccessResponse({ message: SuccessMessages.CREATED, data: repair }));
    } catch (error) { next(error); }
  }

  async update(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const repair = await repairService.updateRepair(req.params.id, branchId, req.user.id, req.body);
      res.status(200).json(formatSuccessResponse({ message: 'Repair order updated', data: repair }));
    } catch (error) { next(error); }
  }

  async cancel(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const repair = await repairService.cancelRepair(req.params.id, branchId, req.user.id, req.body.notes);
      res.status(200).json(formatSuccessResponse({ message: 'Repair order cancelled', data: repair }));
    } catch (error) { next(error); }
  }
}

module.exports = new RepairController();
