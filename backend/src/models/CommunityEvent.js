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
    /** Required on create/update via API validation (legacy rows may still be null). */
    endsAt: { type: Date, default: null, index: true },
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
    /** What entrants may submit when competition is on (multi-select). Quiz is exclusive. */
    allowedEntryMedia: {
      type: [{ type: String, enum: ['post', 'short', 'long_video', 'other', 'quiz'] }],
      default: () => ['post', 'short', 'long_video'],
    },
    /** Optional display-only prize purse (no payouts in v1). */
    prizesEnabled: { type: Boolean, default: false },
    prizeCurrency: { type: String, trim: true, maxlength: 8, default: 'INR' },
    prizePlaces: {
      type: [
        {
          place: { type: Number, min: 1, max: 50 },
          amount: { type: Number, min: 0 },
        },
      ],
      default: () => [],
    },
    /** Host-authored rules shown on event detail when enabled. */
    rulesEnabled: { type: Boolean, default: false },
    rulesText: { type: String, trim: true, maxlength: 4000, default: '' },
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
      quiz: { type: Number, default: 1, min: 1, max: 1 },
    },
    /** Challenge template key applied at create (analytics / UI presets). */
    templateKey: {
      type: String,
      enum: ['best_short', 'photo_dump', 'long_story', 'open_media', 'team_challenge', 'quiz'],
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
      // Quiz events with no questions yet: nudges to hosts + hold notice to participants
      quizMissing24h: { type: Date, default: null },
      quizMissing1h: { type: Date, default: null },
      quizMissing10m: { type: Date, default: null },
      quizStartedEmpty: { type: Date, default: null },
      quizHold: { type: Date, default: null },
      // Setup nudges to hosts (scoring off, nobody joined)
      setupScoring: { type: Date, default: null },
      setupNoParticipants: { type: Date, default: null },
    },
    // Quiz readiness (quiz-only events). See utils/quizAvailability.js
    quizQuestionCount: { type: Number, default: null },
    quizFirstQuestionsAt: { type: Date, default: null },
    quizReleasedAt: { type: Date, default: null },
    quizHoldExtendedMs: { type: Number, default: 0 },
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
