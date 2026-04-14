const dashboardService = require('../services/dashboard.service');
const { formatSuccessResponse } = require('../utils/helpers');

class DashboardController {
  async pending(req, res, next) {
    try {
      const items = await dashboardService.getPendingActions(req.user);
      // Group counts by category for the tab badges
      const counts = items.reduce((acc, it) => {
        acc[it.category] = (acc[it.category] || 0) + 1;
        return acc;
      }, {});
      res.json(formatSuccessResponse({
        message: 'Pending actions fetched',
        data: { items, counts, total: items.length },
      }));
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new DashboardController();
