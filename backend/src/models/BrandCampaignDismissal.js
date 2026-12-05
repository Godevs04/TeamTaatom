const mongoose = require('mongoose');

const brandCampaignDismissalSchema = new mongoose.Schema(
  {
    campaignId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BrandCampaign',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
  },
  { timestamps: true }
);

brandCampaignDismissalSchema.index({ campaignId: 1, userId: 1 }, { unique: true });

module.exports = mongoose.model('BrandCampaignDismissal', brandCampaignDismissalSchema);
