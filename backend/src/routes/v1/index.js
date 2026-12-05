const express = require('express');
const { authMiddleware } = require('../../middleware/authMiddleware');
const subscriptionController = require('../../controllers/subscriptionController');
const authRoutes = require('../authRoutes');
const postRoutes = require('../postRoutes');
const profileRoutes = require('../profileRoutes');
const chatRoutes = require('../chat.routes');
const shortsRoutes = require('../shortsRoutes');
const settingsRoutes = require('../settingsRoutes');
const enhancedSuperAdminRoutes = require('../enhancedSuperAdminRoutes');
const notificationRoutes = require('../notificationRoutes');
const analyticsRoutes = require('../analyticsRoutes');
const featureFlagsRoutes = require('../featureFlagsRoutes');
const telemetryRoutes = require('../telemetryRoutes');
const hashtagRoutes = require('../hashtagRoutes');
const collectionRoutes = require('../collectionRoutes');
const mentionRoutes = require('../mentionRoutes');
const searchRoutes = require('../searchRoutes');
const activityRoutes = require('../activityRoutes');
const reportRoutes = require('../reportRoutes');
const healthRoutes = require('../healthRoutes');
const userManagementRoutes = require('../userManagementRoutes');
const userRoutes = require('../userRoutes');
const connectRoutes = require('../connectRoutes');
const appConfigRoutes = require('../appConfigRoutes');
const brandCampaignRoutes = require('../brandCampaignRoutes');
const geoRoutes = require('../geoRoutes');
const longVideoRoutes = require('../longVideoRoutes');
const videoCreatorRoutes = require('../videoCreatorRoutes');
const creatorMonetizationRoutes = require('../creatorMonetizationRoutes');

const router = express.Router();

// Health check routes (mounted under /api/v1/health)
router.use('/health', healthRoutes);

// Mount all routes under v1
router.use('/auth', authRoutes);
router.use('/posts', postRoutes);
router.use('/profile', profileRoutes);
router.use('/chat', chatRoutes);
router.use('/shorts', shortsRoutes);
router.use('/settings', settingsRoutes);
router.use('/superadmin', enhancedSuperAdminRoutes);
router.use('/notifications', notificationRoutes);
router.use('/analytics', analyticsRoutes);
router.use('/feature-flags', featureFlagsRoutes);
router.use('/telemetry', telemetryRoutes);
router.use('/hashtags', hashtagRoutes);
router.use('/collections', collectionRoutes);
router.use('/mentions', mentionRoutes);
router.use('/search', searchRoutes);
router.use('/activity', activityRoutes);
router.use('/reports', reportRoutes);
router.use('/users', userManagementRoutes);
router.use('/user', userRoutes);
router.use('/connect', connectRoutes);
router.use('/app-config', appConfigRoutes);
router.use('/brand-campaigns', brandCampaignRoutes);
router.use('/geo', geoRoutes);
router.use('/long-videos', longVideoRoutes);
router.use('/video-creator', videoCreatorRoutes);
router.use('/creator-monetization', creatorMonetizationRoutes);
router.get('/subscription/status', authMiddleware, subscriptionController.getGlobalSubscriptionStatus);
router.use('/', userManagementRoutes.syncRoute); // For /sync route

module.exports = router;

