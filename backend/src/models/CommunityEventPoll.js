const mongoose = require('mongoose');
const { Schema, Types } = mongoose;

/**
 * Live poll: the host asks ONE question during an event, members vote, results update live.
 * At most one poll per event is "live" at a time (enforced by the partial unique index below).
 */
const CommunityEventPollSchema = new Schema(
  {
    eventId: { type: Types.ObjectId, ref: 'CommunityEvent', required: true, index: true },
    connectPageId: { type: Types.ObjectId, ref: 'ConnectPage', required: true, index: true },
    createdBy: { type: Types.ObjectId, ref: 'User', required: true },
    question: { type: String, required: true, trim: true, maxlength: 140 },
    options: {
      type: [
        {
          key: { type: String, required: true, trim: true, maxlength: 4 },
          text: { type: String, required: true, trim: true, maxlength: 60 },
          /** Optional picture (storage key or https URL), e.g. a logo to compare. */
          image: { type: String, default: '', trim: true, maxlength: 2000 },
          _id: false,
        },
      ],
      validate: {
        validator: (v) => Array.isArray(v) && v.length >= 2 && v.length <= 4,
        message: 'A poll needs 2 to 4 options',
      },
    },
    status: { type: String, enum: ['live', 'closed'], default: 'live', index: true },
    /** Optional countdown; null = open until the host ends it (or the event ends). */
    closesAt: { type: Date, default: null },
    closedAt: { type: Date, default: null },
    closedBy: { type: Types.ObjectId, ref: 'User', default: null },
    closeReason: { type: String, enum: ['host', 'timer', 'event_ended', null], default: null },
    /** Set once the result message was posted to the event chats (idempotent). */
    resultPostedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// One live poll per event, guaranteed by the database (no race between two hosts tapping Launch).
CommunityEventPollSchema.index(
  { eventId: 1, status: 1 },
  { unique: true, partialFilterExpression: { status: 'live' } }
);
CommunityEventPollSchema.index({ eventId: 1, createdAt: -1 });

module.exports =
  mongoose.models.CommunityEventPoll || mongoose.model('CommunityEventPoll', CommunityEventPollSchema);
