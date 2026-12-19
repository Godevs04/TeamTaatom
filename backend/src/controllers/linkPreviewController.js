const { sendError, sendSuccess } = require('../utils/errorCodes');
const { buildLinkPreview } = require('../utils/linkPreview');
const logger = require('../utils/logger');

exports.getChatLinkPreview = async (req, res) => {
  try {
    const rawUrl = String(req.query.url || '').trim();
    if (!rawUrl) {
      return sendError(res, 'VAL_2001', 'A URL is required');
    }
    const preview = await buildLinkPreview(rawUrl);
    return sendSuccess(res, 200, 'Link preview fetched', { preview });
  } catch (error) {
    logger.warn('Chat link preview failed:', error.message);
    return sendError(res, 'VAL_2001', error.message || 'Unable to preview this link');
  }
};
