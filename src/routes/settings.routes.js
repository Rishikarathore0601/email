const express = require('express');
const router = express.Router();
const settingsController = require('../controllers/settings.controller');
const authMiddleware = require('../middleware/auth');

router.use(authMiddleware);

router.get('/', settingsController.getSettings);
router.post('/', settingsController.updateSettings);
router.post('/test-smtp', settingsController.testSmtpConnection);

module.exports = router;
