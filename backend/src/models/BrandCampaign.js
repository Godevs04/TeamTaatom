const mongoose = require('mongoose');

const CATEGORIES = ['celebration', 'birthday', 'brand', 'new_year', 'milestone', 'custom'];
const STATUSES = ['draft', 'scheduled', 'active', 'completed', 'cancelled'];

const brandCampaignSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    headline: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    body: {
      type: String,
      required: true,
      trim: true,
      maxlength: 4000,
    },
    category: {
      type: String,
      enum: CATEGORIES,
      default: 'brand',
    },
    channels: {
      email: { type: Boolean, default: true },
      popup: { type: Boolean, default: true },
    },
    heroImageKey: { type: String, default: '' },
    heroImageUrl: { type: String, default: '' },
    avatarImageKey: { type: String, default: '' },
    avatarImageUrl: { type: String, default: '' },
    ctaLabel: { type: String, default: '', maxlength: 60 },
    ctaUrl: { type: String, default: '', maxlength: 500 },
    audience: {
      mode: {
        type: String,
        enum: ['all', 'filter'],
        default: 'all',
      },
      isVerified: { type: Boolean, default: null },
      countries: { type: [String], default: [] },
      userIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    },
    status: {
      type: String,
      enum: STATUSES,
      default: 'draft',
    },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    publishedAt: { type: Date, default: null },
    emailSubject: { type: String, default: '', maxlength: 200 },
    stats: {
      emailQueued: { type: Number, default: 0 },
      emailSent: { type: Number, default: 0 },
      emailFailed: { type: Number, default: 0 },
      popupFetches: { type: Number, default: 0 },
      popupDismissals: { type: Number, default: 0 },
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SuperAdmin',
    },
    publishedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SuperAdmin',
    },
  },
  { timestamps: true }
);

brandCampaignSchema.index({ status: 1, publishedAt: -1 });
brandCampaignSchema.index({ status: 1, endsAt: 1 });
brandCampaignSchema.index({ 'channels.popup': 1, status: 1, startsAt: 1, endsAt: 1 });

brandCampaignSchema.statics.CATEGORIES = CATEGORIES;
brandCampaignSchema.statics.STATUSES = STATUSES;

module.exports = mongoose.model('BrandCampaign', brandCampaignSchema);
