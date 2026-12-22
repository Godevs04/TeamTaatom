const mongoose = require('mongoose');
const { Schema, Types } = mongoose;

const CommunityEventCompetitionSchema = new Schema(
  {
    eventId: {
      type: Types.ObjectId,
      ref: 'CommunityEvent',
      required: true,
      unique: true,
      index: true,
    },
    connectPageId: {
      type: Types.ObjectId,
      ref: 'ConnectPage',
      required: true,
      index: true,
    },
    enabled: { type: Boolean, default: true },
    rankBy: {
      type: String,
      enum: ['likes', 'views'],
      default: 'likes',
    },
    /** engagement = likes/views only; judges = judge avg; hybrid = weighted blend */
    rankMode: {
      type: String,
      enum: ['engagement', 'judges', 'hybrid'],
      default: 'engagement',
    },
    /** For hybrid: 0–100 weight of judge score vs engagement (50 = equal). */
    judgeWeight: {
      type: Number,
      default: 50,
      min: 0,
      max: 100,
    },
    /**
     * legacy = rankBy/rankMode/judges as before.
     * points_table = multi-axis place points (views + likes + creative).
     * quiz = correct answers + fastest completion time.
     */
    scoringSystem: {
      type: String,
      enum: ['legacy', 'points_table', 'quiz'],
      default: 'legacy',
    },
    /**
     * scale_1_10 = classic judge scores.
     * free = any non-negative number (Others / live judge scoring).
     */
    judgeScoreMode: {
      type: String,
      enum: ['scale_1_10', 'free'],
      default: 'scale_1_10',
    },
    rulesEnabled: { type: Boolean, default: false },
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
    pointsConfig: {
      places: { type: Number, default: 3, min: 3, max: 20 },
      placePoints: { type: [Number], default: () => [30, 20, 10] },
      views: {
        enabled: { type: Boolean, default: true },
        method: { type: String, enum: ['absolute', 'ratio'], default: 'absolute' },
      },
      likes: {
        enabled: { type: Boolean, default: true },
        method: { type: String, enum: ['absolute', 'ratio'], default: 'absolute' },
      },
      creative: {
        enabled: { type: Boolean, default: false },
      },
      /** Host-defined columns (e.g. Wins, Style) — ranked like creative into placePoints. */
      customColumns: {
        type: [
          {
            id: { type: String, required: true, trim: true, maxlength: 40 },
            label: { type: String, required: true, trim: true, maxlength: 40 },
            enabled: { type: Boolean, default: true },
          },
        ],
        default: () => [],
      },
    },
    /** Extra judges beyond event hosts (hosts always can score). */
    judgeIds: [{ type: Types.ObjectId, ref: 'User' }],
    allowedMedia: {
      type: [{ type: String, enum: ['post', 'short', 'long_video', 'other', 'quiz'] }],
      default: () => ['post', 'short', 'long_video'],
    },
    entryQuotaMode: {
      type: String,
      enum: ['total', 'per_type'],
      default: 'total',
    },
    maxEntriesTotal: { type: Number, default: 1, min: 1, max: 20 },
    maxEntriesByType: {
      post: { type: Number, default: 1, min: 1, max: 20 },
      short: { type: Number, default: 1, min: 1, max: 20 },
      long_video: { type: Number, default: 1, min: 1, max: 20 },
      other: { type: Number, default: 1, min: 1, max: 20 },
      quiz: { type: Number, default: 1, min: 1, max: 1 },
    },
    rulesText: { type: String, trim: true, maxlength: 4000, default: '' },
    /** When true, questions may still be added until startsAt. */
    quizQuestionsLocked: { type: Boolean, default: false },
    submissionsOpen: { type: Boolean, default: true },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    /** When true, leaderboard uses frozen snapshot metrics. */
    frozen: { type: Boolean, default: false },
    createdBy: { type: Types.ObjectId, ref: 'User', required: true },
    remindersSent: {
      submissions2h: { type: Date, default: null },
    },
    showcase: {
      publishedAt: { type: Date, default: null },
      entries: [
        {
          submissionId: { type: Types.ObjectId, ref: 'CommunityEventSubmission' },
          postId: { type: Types.ObjectId, ref: 'Post' },
          userId: { type: Types.ObjectId, ref: 'User' },
          rank: { type: Number },
          metric: { type: Number, default: 0 },
          viewPoints: { type: Number, default: 0 },
          likePoints: { type: Number, default: 0 },
          creativePoints: { type: Number, default: 0 },
          customColumnPoints: { type: Number, default: 0 },
          totalPoints: { type: Number, default: 0 },
          // Quiz events: published winners carry their score + time (no post involved).
          correctCount: { type: Number },
          totalQuestions: { type: Number },
          durationMs: { type: Number, default: null },
          customBreakdown: [
            {
              columnId: { type: String },
              label: { type: String },
              score: { type: Number, default: null },
              points: { type: Number, default: 0 },
            },
          ],
        },
      ],
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('CommunityEventCompetition', CommunityEventCompetitionSchema);
