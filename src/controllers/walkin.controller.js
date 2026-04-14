const walkinService = require('../services/walkin.service');
const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');

class WalkinController {
  async list(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const { search, outcome, page, limit } = req.query;
      const result = await walkinService.listWalkins(branchId, {
        search, outcome,
        page: page ? parseInt(page, 10) : undefined,
        limit: limit ? parseInt(limit, 10) : undefined,
      });
      res.status(200).json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: result.walkins, pagination: result.pagination }));
    } catch (error) { next(error); }
  }

  async channels(req, res, next) {
    try {
      const channels = await walkinService.listSalesChannels();
      res.status(200).json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: channels }));
    } catch (error) { next(error); }
  }

  async create(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const files = req.files || [];
      const walkin = await walkinService.createWalkin(branchId, req.user.id, req.body, files);
      res.status(201).json(formatSuccessResponse({ message: SuccessMessages.CREATED, data: walkin }));
    } catch (error) { next(error); }
  }

  async get(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const walkin = await walkinService.getWalkin(req.params.id, branchId);
      res.status(200).json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: walkin }));
    } catch (error) { next(error); }
  }

  async update(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const files = req.files || [];
      const walkin = await walkinService.updateWalkin(req.params.id, branchId, req.user.id, req.user.isSystemRole, req.body, files);
      res.status(200).json(formatSuccessResponse({ message: 'Walk-in updated', data: walkin }));
    } catch (error) { next(error); }
  }

  async updateFollowup(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const walkin = await walkinService.updateFollowup(req.params.id, branchId, req.user.id, req.user.isSystemRole, req.body);
      res.status(200).json(formatSuccessResponse({ message: 'Follow-up updated', data: walkin }));
    } catch (error) { next(error); }
  }

  async dashboard(req, res, next) {
    try {
      const branchIds = req.user.branchIds || [];
      const { branch_id, start_date, end_date } = req.query;
      const data = await walkinService.getDashboard({
        branchIds,
        branchId: branch_id || undefined,
        startDate: start_date || undefined,
        endDate: end_date || undefined,
      });
      res.status(200).json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data }));
    } catch (error) { next(error); }
  }

  async analytics(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const { date_from, date_to } = req.query;
      const data = await walkinService.getAnalytics(branchId, { dateFrom: date_from, dateTo: date_to });
      res.status(200).json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data }));
    } catch (error) { next(error); }
  }

  async uploadTestDrivePhoto(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const url = await walkinService.uploadTestDrivePhoto(branchId, req.file);
      res.status(200).json(formatSuccessResponse({ message: 'Photo uploaded', data: { url } }));
    } catch (error) { next(error); }
  }
}

module.exports = new WalkinController();
