const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const { requirePermission } = require('../middleware/permission');
const controller = require('../controllers/branchUsers.controller');

router.use(authenticate, requirePermission('branch_users.manage'));

router.get('/roles', async (req, res, next) => {
  try {
    const supabase = require('../config/database');
    // Return ALL branch-type roles (including system roles like branch_owner) so the
    // branch portal user-management modal can list every assignable branch role.
    const { data, error } = await supabase
      .from('roles')
      .select('id, name, slug, role_type, is_system_role')
      .eq('role_type', 'branch')
      .order('name');
    if (error) throw error;
    const { formatSuccessResponse, SuccessMessages } = require('../utils/helpers');
    res.json(formatSuccessResponse({ message: SuccessMessages.FETCHED, data: data || [] }));
  } catch (error) { next(error); }
});

router.get('/', controller.list);
router.get('/:id', controller.getById);
router.post('/', controller.create);
router.put('/:id', controller.update);
router.post('/:id/reset-password', controller.resetPassword);

module.exports = router;
