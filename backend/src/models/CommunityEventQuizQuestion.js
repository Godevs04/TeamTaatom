const mongoose = require('mongoose');
const { Schema, Types } = mongoose;

const CommunityEventQuizQuestionSchema = new Schema(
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
    order: { type: Number, default: 0, min: 0 },
    prompt: { type: String, required: true, trim: true, maxlength: 2000 },
    /** Storage key or legacy https URL. Required when saving new quiz questions. */
    imageUrl: { type: String, default: '', trim: true, maxlength: 2000 },
    options: {
      type: [
        {
          key: { type: String, required: true, trim: true, maxlength: 8 },
          text: { type: String, required: true, trim: true, maxlength: 500 },
        },
      ],
      validate: {
        validator(v) {
          return Array.isArray(v) && v.length >= 2 && v.length <= 6;
        },
        message: 'Quiz questions need 2–6 options',
      },
    },
    /** Option key of the correct answer (never sent to participants mid-quiz). */
    correctKey: { type: String, required: true, trim: true, maxlength: 8 },
    createdBy: { type: Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

CommunityEventQuizQuestionSchema.index({ eventId: 1, order: 1 });

module.exports = mongoose.model('CommunityEventQuizQuestion', CommunityEventQuizQuestionSchema);
