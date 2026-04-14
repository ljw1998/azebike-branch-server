const notificationsService = require('../services/notifications.service');
const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');

class NotificationsController {
  async list(req, res, next) {
    try {
      const userId = req.user.id;
      const { page, limit, is_read } = req.query;
      const result = await notificationsService.list(userId, {
        page: page ? parseInt(page) : undefined,
        limit: limit ? parseInt(limit) : undefined,
        is_read: is_read !== undefined ? is_read === 'true' : undefined,
      });
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: result.data, pagination: result.pagination }));
    } catch (error) { next(error); }
  }

  async unreadCount(req, res, next) {
    try {
      const count = await notificationsService.getUnreadCount(req.user.id);
      res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: { count } }));
    } catch (error) { next(error); }
  }

  async markAsRead(req, res, next) {
    try {
      await notificationsService.markAsRead(req.params.id, req.user.id);
      res.json(formatSuccessResponse({ message: 'Notification marked as read' }));
    } catch (error) { next(error); }
  }

  async markAllAsRead(req, res, next) {
    try {
      await notificationsService.markAllAsRead(req.user.id);
      res.json(formatSuccessResponse({ message: 'All notifications marked as read' }));
    } catch (error) { next(error); }
  }
}

module.exports = new NotificationsController();
