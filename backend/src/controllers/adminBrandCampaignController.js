const BrandCampaign = require('../models/BrandCampaign');
const User = require('../models/User');
const logger = require('../utils/logger');
const { sendSuccess, sendError } = require('../utils/errorCodes');
const {
  validateChannels,
  normalizeAudience,
  buildAudienceUserFilter,
  parseCampaignBody,
} = require('../utils/brandCampaignHelpers');
const { sendBrandCampaignBulk } = require('../utils/sendBrandCampaignEmail');
const { generateSignedUrl } = require('../services/mediaService');

async function resolveCampaignMedia(campaign) {
  const out = campaign.toObject ? campaign.toObject() : { ...campaign };
  if (out.heroImageKey && !out.heroImageUrl) {
    try {
      out.heroImageUrl = (await generateSignedUrl(out.heroImageKey, 'DEFAULT')) || '';
    } catch (_) {
      /* keep empty */
    }
  }
  if (out.avatarImageKey && !out.avatarImageUrl) {
    try {
      out.avatarImageUrl = (await generateSignedUrl(out.avatarImageKey, 'DEFAULT')) || '';
    } catch (_) {
      /* keep empty */
    }
  }
  return out;
}

const listCampaigns = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const status = req.query.status ? String(req.query.status) : null;
    const filter = {};
    if (status) filter.status = status;

    const [total, rows] = await Promise.all([
      BrandCampaign.countDocuments(filter),
      BrandCampaign.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);

    const campaigns = await Promise.all(rows.map((c) => resolveCampaignMedia(c)));
    return sendSuccess(res, 200, 'Campaigns', {
      campaigns,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    logger.error('listCampaigns error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to list campaigns');
  }
};

const getCampaign = async (req, res) => {
  try {
    const campaign = await BrandCampaign.findById(req.params.id);
    if (!campaign) return sendError(res, 'RESOURCE_NOT_FOUND', 'Campaign not found');
    return sendSuccess(res, 200, 'Campaign', {
      campaign: await resolveCampaignMedia(campaign),
    });
  } catch (error) {
    logger.error('getCampaign error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to get campaign');
  }
};

const createCampaign = async (req, res) => {
  try {
    const parsed = parseCampaignBody(req.body);
    if (!parsed.ok) return sendError(res, parsed.code, parsed.message);

    const campaign = await BrandCampaign.create({
      ...parsed.data,
      status: 'draft',
      createdBy: req.superAdmin?._id || req.user?._id,
    });

    return sendSuccess(res, 201, 'Campaign created', {
      campaign: await resolveCampaignMedia(campaign),
    });
  } catch (error) {
    logger.error('createCampaign error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to create campaign');
  }
};

const updateCampaign = async (req, res) => {
  try {
    const campaign = await BrandCampaign.findById(req.params.id);
    if (!campaign) return sendError(res, 'RESOURCE_NOT_FOUND', 'Campaign not found');
    if (campaign.status === 'active' || campaign.status === 'completed') {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        'Cannot edit an active or completed campaign — cancel or create a new one'
      );
    }

    const parsed = parseCampaignBody({ ...campaign.toObject(), ...req.body });
    if (!parsed.ok) return sendError(res, parsed.code, parsed.message);

    Object.assign(campaign, parsed.data);
    if (campaign.status === 'cancelled') campaign.status = 'draft';
    await campaign.save();

    return sendSuccess(res, 200, 'Campaign updated', {
      campaign: await resolveCampaignMedia(campaign),
    });
  } catch (error) {
    logger.error('updateCampaign error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to update campaign');
  }
};

const previewAudienceCount = async (req, res) => {
  try {
    const audienceResult = normalizeAudience(req.body?.audience || { mode: 'all' });
    if (!audienceResult.ok) return sendError(res, audienceResult.code, audienceResult.message);
    const filter = buildAudienceUserFilter(audienceResult.audience);
    const count = await User.countDocuments(filter);
    return sendSuccess(res, 200, 'Audience count', { count, audience: audienceResult.audience });
  } catch (error) {
    logger.error('previewAudienceCount error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to count audience');
  }
};

const publishCampaign = async (req, res) => {
  try {
    const campaign = await BrandCampaign.findById(req.params.id);
    if (!campaign) return sendError(res, 'RESOURCE_NOT_FOUND', 'Campaign not found');
    if (campaign.status === 'active') {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'Campaign is already active');
    }
    if (campaign.status === 'cancelled' || campaign.status === 'completed') {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        'Cancelled or completed campaigns cannot be published'
      );
    }

    const channelCheck = validateChannels(campaign.channels);
    if (!channelCheck.ok) return sendError(res, channelCheck.code, channelCheck.message);

    const now = new Date();
    if (!campaign.startsAt) campaign.startsAt = now;
    campaign.status = 'active';
    campaign.publishedAt = now;
    campaign.publishedBy = req.superAdmin?._id || req.user?._id;
    await campaign.save();

    let emailResult = { sent: 0, failed: 0, queued: 0 };
    if (campaign.channels.email) {
      const filter = buildAudienceUserFilter(campaign.audience);
      const users = await User.find(filter)
        .select('email fullName username settings.notifications')
        .lean();
      campaign.stats.emailQueued = users.length;
      await campaign.save();

      const resolved = await resolveCampaignMedia(campaign);
      // Fire-and-forget bulk send so publish responds quickly for large lists
      sendBrandCampaignBulk(users, resolved, { concurrency: 20 })
        .then(async (result) => {
          try {
            await BrandCampaign.findByIdAndUpdate(campaign._id, {
              $set: {
                'stats.emailSent': result.sent,
                'stats.emailFailed': result.failed,
              },
            });
          } catch (err) {
            logger.warn('[brandCampaign] failed to update email stats:', err?.message);
          }
        })
        .catch((err) => logger.error('[brandCampaign] bulk send error:', err));

      emailResult = { queued: users.length, sent: 0, failed: 0, sending: true };
    }

    return sendSuccess(res, 200, 'Campaign published', {
      campaign: await resolveCampaignMedia(campaign),
      email: emailResult,
    });
  } catch (error) {
    logger.error('publishCampaign error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to publish campaign');
  }
};

const cancelCampaign = async (req, res) => {
  try {
    const campaign = await BrandCampaign.findById(req.params.id);
    if (!campaign) return sendError(res, 'RESOURCE_NOT_FOUND', 'Campaign not found');
    if (campaign.status === 'cancelled') {
      return sendSuccess(res, 200, 'Already cancelled', { campaign });
    }
    campaign.status = 'cancelled';
    await campaign.save();
    return sendSuccess(res, 200, 'Campaign cancelled', {
      campaign: await resolveCampaignMedia(campaign),
    });
  } catch (error) {
    logger.error('cancelCampaign error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to cancel campaign');
  }
};

const deleteCampaign = async (req, res) => {
  try {
    const campaign = await BrandCampaign.findById(req.params.id);
    if (!campaign) return sendError(res, 'RESOURCE_NOT_FOUND', 'Campaign not found');
    if (campaign.status === 'active') {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        'Cancel the campaign before deleting'
      );
    }
    await BrandCampaign.deleteOne({ _id: campaign._id });
    return sendSuccess(res, 200, 'Campaign deleted');
  } catch (error) {
    logger.error('deleteCampaign error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to delete campaign');
  }
};

module.exports = {
  listCampaigns,
  getCampaign,
  createCampaign,
  updateCampaign,
  previewAudienceCount,
  publishCampaign,
  cancelCampaign,
  deleteCampaign,
  resolveCampaignMedia,
};
