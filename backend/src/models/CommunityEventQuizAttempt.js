const mongoose = require('mongoose');
const { Schema, Types } = mongoose;

const CommunityEventQuizAttemptSchema = new Schema(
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
    userId: {
      type: Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    registrationId: {
      type: Types.ObjectId,
      ref: 'CommunityEventRegistration',
      default: null,
    },
    status: {
      type: String,
      enum: ['in_progress', 'completed'],
      default: 'in_progress',
      index: true,
    },
    startedAt: { type: Date, default: Date.now },
    completedAt: { type: Date, default: null },
    /** Wall-clock ms from start to finish (tie-breaker). */
    durationMs: { type: Number, default: null, min: 0 },
    correctCount: { type: Number, default: 0, min: 0 },
    totalQuestions: { type: Number, default: 0, min: 0 },
    /** Per-attempt question order. Kept stable so a resume shows the same sequence. */
    questionOrder: [{ type: Types.ObjectId, ref: 'CommunityEventQuizQuestion' }],
    answers: [
      {
        questionId: { type: Types.ObjectId, ref: 'CommunityEventQuizQuestion' },
        selectedKey: { type: String, trim: true, maxlength: 8 },
        correct: { type: Boolean, default: false },
        answeredAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

CommunityEventQuizAttemptSchema.index({ eventId: 1, userId: 1 }, { unique: true });
CommunityEventQuizAttemptSchema.index({ eventId: 1, correctCount: -1, durationMs: 1 });

module.exports = mongoose.model('CommunityEventQuizAttempt', CommunityEventQuizAttemptSchema);
