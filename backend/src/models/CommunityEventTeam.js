const mongoose = require('mongoose');
const { Schema, Types } = mongoose;

const CommunityEventTeamSchema = new Schema(
  {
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
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    /** Optional team crest / profile image (storage key or https URL). */
    logo: {
      type: String,
      default: '',
      trim: true,
      maxlength: 2000,
    },
    captainId: {
      type: Types.ObjectId,
      ref: 'User',
      required: true,
    },
    memberIds: [{ type: Types.ObjectId, ref: 'User' }],
    /** Expected roster size; team is complete when memberIds.length >= expectedSize and all accepted. */
    expectedSize: { type: Number, required: true, min: 2, max: 50 },
    pendingInviteIds: [{ type: Types.ObjectId, ref: 'User' }],
    /**
     * Accepted the invite but waiting on community follow approval
     * (private / followers-only pages). Not yet on memberIds.
     */
    pendingCommunityApprovalIds: [{ type: Types.ObjectId, ref: 'User' }],
    isComplete: { type: Boolean, default: false },
    teamChatId: { type: Types.ObjectId, ref: 'Chat', default: null },
    status: {
      type: String,
      enum: ['forming', 'active', 'withdrawn'],
      default: 'forming',
    },
  },
  { timestamps: true }
);

CommunityEventTeamSchema.index({ eventId: 1, captainId: 1 });

CommunityEventTeamSchema.index({ eventId: 1, status: 1 });

module.exports = mongoose.model('CommunityEventTeam', CommunityEventTeamSchema);
