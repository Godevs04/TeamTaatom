const BrandCampaign = require('../models/BrandCampaign');
const BrandCampaignDismissal = require('../models/BrandCampaignDismissal');
const logger = require('../utils/logger');
const { sendSuccess, sendError } = require('../utils/errorCodes');
const {
  isCampaignPopupActive,
  userMatchesAudience,
} = require('../utils/brandCampaignHelpers');
const { generateSignedUrl } = require('../services/mediaService');

async function withSignedMedia(campaign) {
  const out = { ...campaign };
  if (out.heroImageKey) {
    try {
      out.heroImageUrl =
        out.heroImageUrl || (await generateSignedUrl(out.heroImageKey, 'DEFAULT')) || '';
    } catch (_) {
      /* ignore */
    }
  }
  if (out.avatarImageKey) {
    try {
      out.avatarImageUrl =
        out.avatarImageUrl || (await generateSignedUrl(out.avatarImageKey, 'DEFAULT')) || '';
    } catch (_) {
      /* ignore */
    }
  }
  return out;
}

/**
 * GET /api/v1/brand-campaigns/active
 * Newest eligible popup campaign for the authenticated user (not dismissed, in window).
 */
const getActiveCampaign = async (req, res) => {
  try {
    const user = req.user;
    const now = new Date();

    const candidates = await BrandCampaign.find({
      status: 'active',
      'channels.popup': true,
      $and: [
        { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
        { $or: [{ endsAt: null }, { endsAt: { $gte: now } }] },
      ],
    })
      .sort({ publishedAt: -1, createdAt: -1 })
      .limit(25)
      .lean();

    const eligible = candidates.filter(
      (c) => isCampaignPopupActive(c, now) && userMatchesAudience(user, c.audience)
    );
    if (!eligible.length) {
      return sendSuccess(res, 200, 'No active campaign', { campaign: null });
    }

    const ids = eligible.map((c) => c._id);
    const dismissed = await BrandCampaignDismissal.find({
      userId: user._id,
      campaignId: { $in: ids },
    })
      .select('campaignId')
      .lean();
    const dismissedSet = new Set(dismissed.map((d) => String(d.campaignId)));

    const campaign = eligible.find((c) => !dismissedSet.has(String(c._id))) || null;
    if (!campaign) {
      return sendSuccess(res, 200, 'No active campaign', { campaign: null });
    }

    BrandCampaign.updateOne(
      { _id: campaign._id },
      { $inc: { 'stats.popupFetches': 1 } }
    ).catch(() => null);

    const resolved = await withSignedMedia(campaign);
    return sendSuccess(res, 200, 'Active campaign', {
      campaign: {
        _id: resolved._id,
        title: resolved.title,
        headline: resolved.headline,
        body: resolved.body,
        category: resolved.category,
        heroImageUrl: resolved.heroImageUrl || '',
        avatarImageUrl: resolved.avatarImageUrl || '',
        ctaLabel: resolved.ctaLabel || '',
        ctaUrl: resolved.ctaUrl || '',
        endsAt: resolved.endsAt,
        publishedAt: resolved.publishedAt,
      },
    });
  } catch (error) {
    logger.error('getActiveCampaign error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to load campaign');
  }
};

/**
 * POST /api/v1/brand-campaigns/:id/dismiss
 */
const dismissCampaign = async (req, res) => {
  try {
    const { id } = req.params;
    const campaign = await BrandCampaign.findById(id).select('_id status channels');
    if (!campaign) return sendError(res, 'RESOURCE_NOT_FOUND', 'Campaign not found');

    await BrandCampaignDismissal.updateOne(
      { campaignId: campaign._id, userId: req.user._id },
      { $setOnInsert: { campaignId: campaign._id, userId: req.user._id } },
      { upsert: true }
    );

    BrandCampaign.updateOne(
      { _id: campaign._id },
      { $inc: { 'stats.popupDismissals': 1 } }
    ).catch(() => null);

    return sendSuccess(res, 200, 'Campaign dismissed');
  } catch (error) {
    if (error?.code === 11000) {
      return sendSuccess(res, 200, 'Campaign dismissed');
    }
    logger.error('dismissCampaign error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to dismiss campaign');
  }
};

module.exports = {
  getActiveCampaign,
  dismissCampaign,
};
