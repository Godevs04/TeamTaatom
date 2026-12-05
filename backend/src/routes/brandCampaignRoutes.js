const express = require('express');
const router = express.Router();
const { authMiddleware } = require('../middleware/authMiddleware');
const {
  getActiveCampaign,
  dismissCampaign,
} = require('../controllers/brandCampaignController');

router.get('/active', authMiddleware, getActiveCampaign);
router.post('/:id/dismiss', authMiddleware, dismissCampaign);

module.exports = router;
