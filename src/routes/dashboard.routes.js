const express = require('express');
const router = express.Router();
const { authenticate } = require('../middleware/auth');
const controller = require('../controllers/dashboard.controller');

router.use(authenticate);

router.get('/pending', controller.pending);

module.exports = router;
