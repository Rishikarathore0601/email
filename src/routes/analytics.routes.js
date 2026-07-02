const express = require('express');
const router = express.Router();
const analyticsController = require('../controllers/analytics.controller');
const authMiddleware = require('../middleware/auth');

// Public tracking endpoints (invoked directly from recipient email clients)
router.get('/track/open', analyticsController.trackOpen);
router.get('/track/click', analyticsController.trackClick);

// Protected report dashboards APIs
router.get('/dashboard', authMiddleware, analyticsController.getDashboardStats);
router.get('/campaign/:id', authMiddleware, analyticsController.getCampaignAnalytics);

module.exports = router;
