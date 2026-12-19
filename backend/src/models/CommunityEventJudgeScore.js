const mongoose = require('mongoose');
const { Schema, Types } = mongoose;

const CommunityEventJudgeScoreSchema = new Schema(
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
    submissionId: {
      type: Types.ObjectId,
      ref: 'CommunityEventSubmission',
      required: true,
      index: true,
    },
    judgeId: {
      type: Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    /**
     * Classic competitions: 1–10.
     * Others / free mode: any finite number >= 0 (validated in controller).
     */
    score: {
      type: Number,
      required: true,
      min: 0,
      max: 1_000_000,
    },
  },
  { timestamps: true }
);

CommunityEventJudgeScoreSchema.index(
  { competitionId: 1, submissionId: 1, judgeId: 1 },
  { unique: true }
);

module.exports = mongoose.model('CommunityEventJudgeScore', CommunityEventJudgeScoreSchema);
