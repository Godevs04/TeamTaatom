const mongoose = require('mongoose');
const { Schema, Types } = mongoose;

const CommunityEventRegistrationSchema = new Schema(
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
    mode: {
      type: String,
      enum: ['individual', 'team'],
      required: true,
    },
    userId: {
      type: Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    teamId: {
      type: Types.ObjectId,
      ref: 'CommunityEventTeam',
      default: null,
      index: true,
    },
    status: {
      type: String,
      // pending = private-event join request awaiting host Accept/Deny
      enum: ['active', 'cancelled', 'waitlisted', 'pending', 'rejected'],
      default: 'active',
      index: true,
    },
    reviewedBy: { type: Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

CommunityEventRegistrationSchema.index(
  { eventId: 1, userId: 1 },
  { unique: true, partialFilterExpression: { userId: { $type: 'objectId' } } }
);
CommunityEventRegistrationSchema.index(
  { eventId: 1, teamId: 1 },
  { unique: true, partialFilterExpression: { teamId: { $type: 'objectId' } } }
);

CommunityEventRegistrationSchema.index({ eventId: 1, status: 1, createdAt: 1 });

module.exports = mongoose.model('CommunityEventRegistration', CommunityEventRegistrationSchema);
