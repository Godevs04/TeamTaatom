const mongoose = require('mongoose');
const { Schema, Types } = mongoose;

const CommunityEventSubmissionSchema = new Schema(
  {
    competitionId: {
      type: Types.ObjectId,
      ref: 'CommunityEventCompetition',
      required: true,
      index: true,
    },
    eventId: {
      type: Types.ObjectId,
      ref: 'CommunityEvent',
      required: true,
      index: true,
    },
    connectPageId: {
      type: Types.ObjectId,
      ref: 'ConnectPage',
      required: true,
    },
    mode: {
      type: String,
      enum: ['individual', 'team'],
      required: true,
    },
    userId: { type: Types.ObjectId, ref: 'User', default: null, index: true },
    teamId: { type: Types.ObjectId, ref: 'CommunityEventTeam', default: null, index: true },
    postId: {
      type: Types.ObjectId,
      ref: 'Post',
      required: true,
      index: true,
    },
    /** Denormalized entry media kind for quota checks (post | short | long_video | other). */
    entryMediaKind: {
      type: String,
      enum: ['post', 'short', 'long_video', 'other'],
      default: null,
      index: true,
    },
    status: {
      type: String,
      enum: ['active', 'removed_by_host'],
      default: 'active',
      index: true,
    },
    removedBy: { type: Types.ObjectId, ref: 'User', default: null },
    removedAt: { type: Date, default: null },
    removeReason: { type: String, default: '' },
    /** Frozen metrics after competition ends (or host freeze). */
    snapshotLikes: { type: Number, default: null },
    snapshotViews: { type: Number, default: null },
    /** Host-set creative score (0–100) for points_table creative axis. */
    creativeScore: { type: Number, default: null, min: 0, max: 100 },
    /**
     * Host-set scores for custom points-table columns: { [columnId]: number }.
     * Values are absolute ranks into the shared placePoints table.
     */
    customScores: { type: Schema.Types.Mixed, default: () => ({}) },
  },
  { timestamps: true }
);

CommunityEventSubmissionSchema.index({ competitionId: 1, status: 1, createdAt: -1 });

CommunityEventSubmissionSchema.index({ competitionId: 1, userId: 1, status: 1 });
CommunityEventSubmissionSchema.index({ competitionId: 1, teamId: 1, status: 1 });
// One active entry per post per competition (partial so removed entries don't block re-entry)
CommunityEventSubmissionSchema.index(
  { competitionId: 1, postId: 1 },
  { unique: true, partialFilterExpression: { status: 'active' } }
);

module.exports = mongoose.model('CommunityEventSubmission', CommunityEventSubmissionSchema);
