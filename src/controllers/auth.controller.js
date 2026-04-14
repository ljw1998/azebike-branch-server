const authService = require('../services/auth.service');
const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');

class AuthController {
  async login(req, res, next) {
    try {
      const { email, password } = req.body;
      const result = await authService.login(email, password);

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.LOGIN_SUCCESS,
          data: result,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async logout(req, res, next) {
    try {
      const { refreshToken } = req.body;
      await authService.logout(req.user.id, refreshToken);

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.LOGOUT_SUCCESS,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async refresh(req, res, next) {
    try {
      const { refreshToken } = req.body;
      const result = await authService.refreshToken(refreshToken);

      res.status(200).json(
        formatSuccessResponse({
          message: 'Token refreshed',
          data: result,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async forgotPassword(req, res, next) {
    try {
      const { email } = req.body;
      await authService.forgotPassword(email);

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.PASSWORD_RESET_SENT,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async resetPassword(req, res, next) {
    try {
      const { token, newPassword } = req.body;
      await authService.resetPassword(token, newPassword);

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.PASSWORD_RESET_SUCCESS,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async forceChangePassword(req, res, next) {
    try {
      const { newPassword } = req.body;
      await authService.forceChangePassword(req.user.id, newPassword);

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.PASSWORD_CHANGED,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async changePassword(req, res, next) {
    try {
      const { currentPassword, newPassword } = req.body;
      await authService.changePassword(req.user.id, currentPassword, newPassword);

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.PASSWORD_CHANGED,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async getMe(req, res, next) {
    try {
      const profile = await authService.getProfile(req.user.id);

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.FETCHED,
          data: profile,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async updateProfile(req, res, next) {
    try {
      const profile = await authService.updateProfile(req.user.id, req.body);

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.UPDATED,
          data: profile,
        })
      );
    } catch (error) {
      next(error);
    }
  }

  async updateLanguage(req, res, next) {
    try {
      const result = await authService.updateLanguage(req.user.id, req.body.language_pref);

      res.status(200).json(
        formatSuccessResponse({
          message: SuccessMessages.UPDATED,
          data: result,
        })
      );
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new AuthController();
