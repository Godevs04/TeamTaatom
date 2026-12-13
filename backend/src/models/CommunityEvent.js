const mongoose = require('mongoose');
const { Schema, Types } = mongoose;

const CommunityEventSchema = new Schema(
  {
    connectPageId: {
      type: Types.ObjectId,
      ref: 'ConnectPage',
      required: true,
      index: true,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 5000,
      default: '',
    },
    startsAt: { type: Date, required: true, index: true },
    endsAt: { type: Date, default: null },
    /**
     * IANA timezone for wall-clock display (e.g. Asia/Kolkata).
     * startsAt/endsAt remain UTC instants; clients format with this zone.
     */
    timezone: {
      type: String,
      default: 'UTC',
      trim: true,
      maxlength: 64,
    },
    location: {
      address: { type: String, default: '' },
      coordinates: {
        latitude: { type: Number, default: 0 },
        longitude: { type: Number, default: 0 },
      },
    },
    coverImage: { type: String, default: '' },
    coverStorageKey: { type: String, default: '' },
    maxParticipants: { type: Number, default: null, min: 1 },
    /**
     * Required roster size for team events (group / both).
     * When set with maxParticipants, max must be a multiple of teamSize.
     */
    teamSize: { type: Number, default: null, min: 2, max: 50 },
    visibility: {
      type: String,
      enum: ['public', 'members', 'private'],
      default: 'members',
    },
    participationMode: {
      type: String,
      enum: ['individual', 'group', 'both'],
      default: 'individual',
    },
    /** What entrants may submit when competition is on (multi-select) */
    allowedEntryMedia: {
      type: [{ type: String, enum: ['post', 'short', 'long_video', 'other'] }],
      default: () => ['post', 'short', 'long_video'],
    },
    /**
     * Entry quota for competition uploads.
     * total = one shared cap across allowed types; per_type = cap per media kind.
     */
    entryQuotaMode: {
      type: String,
      enum: ['total', 'per_type'],
      default: 'total',
    },
    /** Max active entries per person/team when entryQuotaMode is total (1–20). */
    maxEntriesTotal: { type: Number, default: 1, min: 1, max: 20 },
    /** Per-type caps when entryQuotaMode is per_type. */
    maxEntriesByType: {
      post: { type: Number, default: 1, min: 1, max: 20 },
      short: { type: Number, default: 1, min: 1, max: 20 },
      long_video: { type: Number, default: 1, min: 1, max: 20 },
      other: { type: Number, default: 1, min: 1, max: 20 },
    },
    /** Challenge template key applied at create (analytics / UI presets). */
    templateKey: {
      type: String,
      enum: ['best_short', 'photo_dump', 'long_story', 'open_media', 'team_challenge'],
      default: undefined,
    },
    hostIds: [{ type: Types.ObjectId, ref: 'User' }],
    createdBy: { type: Types.ObjectId, ref: 'User', required: true },
    /**
     * Client-generated key so a double-tap Create cannot insert two events.
     * Sparse unique with connectPageId + createdBy.
     */
    createIdempotencyKey: {
      type: String,
      trim: true,
      maxlength: 64,
      default: undefined,
    },
    registrationOpen: { type: Boolean, default: true },
    participantCount: { type: Number, default: 0 },
    waitlistCount: { type: Number, default: 0 },
    chatId: { type: Types.ObjectId, ref: 'Chat', default: null },
    announcementChatId: { type: Types.ObjectId, ref: 'Chat', default: null },
    status: {
      type: String,
      enum: ['draft', 'published', 'cancelled', 'completed'],
      default: 'published',
      index: true,
    },
    /** Set when SuperAdmin cancels the event with a reason */
    adminCancelReason: { type: String, default: '', maxlength: 1000 },
    adminCancelledAt: { type: Date, default: null },
    remindersSent: {
      start24h: { type: Date, default: null },
      start1h: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

CommunityEventSchema.index({ connectPageId: 1, status: 1, startsAt: 1 });
CommunityEventSchema.index({ connectPageId: 1, status: 1, createdAt: -1 });
CommunityEventSchema.index({ status: 1, createdAt: -1 });
CommunityEventSchema.index(
  { connectPageId: 1, createdBy: 1, createIdempotencyKey: 1 },
  {
    unique: true,
    sparse: true,
    name: 'event_create_idempotency',
  }
);

module.exports = mongoose.model('CommunityEvent', CommunityEventSchema);
