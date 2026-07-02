const express = require('express');
const router = express.Router();
const automationController = require('../controllers/automation.controller');
const authMiddleware = require('../middleware/auth');

router.use(authMiddleware);

router.get('/', automationController.getAutomations);
router.post('/', automationController.createAutomation);
router.put('/:id/toggle', automationController.toggleAutomationActive);
router.delete('/:id', automationController.deleteAutomation);
router.get('/logs', automationController.getAutomationLogs);

module.exports = router;
