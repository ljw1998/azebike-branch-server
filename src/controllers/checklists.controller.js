const checklistsService = require('../services/checklists.service');
const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');

class ChecklistsController {
  async complianceDashboard(req, res, next) {
    try {
      const data = await checklistsService.complianceDashboard({
        branchIds: req.user.branchIds || [],
        branchId: req.query.branch_id,
        frequency: req.query.frequency,
        referenceDate: req.query.reference_date,
        status: req.query.status,
        page: req.query.page ? parseInt(req.query.page) : undefined,
        limit: req.query.limit ? parseInt(req.query.limit) : undefined,
      });
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data }));
    } catch (error) { next(error); }
  }

  async getTemplate(req, res, next) {
    try {
      const data = await checklistsService.getTemplate(req.params.id);
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data }));
    } catch (error) { next(error); }
  }

  async getCompletion(req, res, next) {
    try {
      const data = await checklistsService.getCompletion(req.params.id);
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data }));
    } catch (error) { next(error); }
  }

  async complete(req, res, next) {
    try {
      const branchId = req.user.primaryBranchId;
      const data = await checklistsService.completeChecklist({
        templateId: req.body.template_id,
        branchId,
        periodDate: req.body.period_date,
        items: req.body.items,
      }, req.user.id);
      res.status(201).json(formatSuccessResponse({ message: 'Checklist completed', data }));
    } catch (error) { next(error); }
  }

  async updateCompletion(req, res, next) {
    try {
      const data = await checklistsService.updateCompletion(req.params.id, { items: req.body.items }, req.user.id);
      res.json(formatSuccessResponse({ message: 'Completion updated', data }));
    } catch (error) { next(error); }
  }
}

module.exports = new ChecklistsController();
