const mongoose = require('mongoose');
const { Schema, Types } = mongoose;

/** One vote per member per poll (they may change it while the poll is live). */
const CommunityEventPollVoteSchema = new Schema(
  {
    pollId: { type: Types.ObjectId, ref: 'CommunityEventPoll', required: true },
    eventId: { type: Types.ObjectId, ref: 'CommunityEvent', required: true },
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    optionKey: { type: String, required: true, trim: true, maxlength: 4 },
  },
  { timestamps: true }
);

CommunityEventPollVoteSchema.index({ pollId: 1, userId: 1 }, { unique: true });
CommunityEventPollVoteSchema.index({ pollId: 1, optionKey: 1 });

module.exports =
  mongoose.models.CommunityEventPollVote ||
  mongoose.model('CommunityEventPollVote', CommunityEventPollVoteSchema);
