const mongoose = require('mongoose');
const { Schema, Types } = mongoose;

const AttachmentSchema = new Schema({
  type: {
    type: String,
    enum: ['image', 'video', 'file', 'post', 'audio'],
    required: true
  },
  storageKey: { type: String, default: null }, // R2/S3 storage key for secure signing
  url: { type: String }, // Signed or fallback URL
  thumbnailUrl: { type: String }, // Thumbnail for videos
  fileName: { type: String },
  fileSize: { type: Number }, // in bytes
  mimeType: { type: String },
  duration: { type: Number }, // video duration in seconds
  width: { type: Number },
  height: { type: Number },
  // For shared posts
  postId: { type: Types.ObjectId, ref: 'Post' },
  postPreview: {
    caption: { type: String },
    imageUrl: { type: String },
    authorName: { type: String },
    authorProfilePic: { type: String },
    /** photo | short | long_video — used by chat UI for navigation / layout */
    contentType: { type: String },
  }
}, { _id: false });

const MessageSchema = new Schema({
  sender: { type: Types.ObjectId, ref: 'User', required: true },
  text: { type: String, default: '' },
  attachments: [AttachmentSchema],
  timestamp: { type: Date, default: Date.now },
  status: {
    type: String,
    enum: ['sent', 'delivered', 'read'],
    default: 'sent',
    index: true
  },
  deliveredAt: { type: Date, default: null },
  readAt: { type: Date, default: null },
  seen: { type: Boolean, default: false },
  // For group chats: tracks which participants have seen this message
  seenBy: [{ type: Types.ObjectId, ref: 'User' }],
  isEdited: { type: Boolean, default: false },
  editedAt: { type: Date, default: null },
  isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null },
  // Group system lines (admin promote/demote announcements)
  isSystem: { type: Boolean, default: false },
  clientMessageId: { type: String, trim: true, maxlength: 64, default: undefined },
});

// Ensure message has either text, attachments, or is marked as deleted
MessageSchema.pre('validate', function (next) {
  if (!this.isDeleted && !this.text && (!this.attachments || this.attachments.length === 0)) {
    next(new Error('Message must have either text or at least one attachment'));
  } else {
    next();
  }
});

const ChatSchema = new Schema({
  participants: [{ type: Types.ObjectId, ref: 'User', required: true }],
  messages: [MessageSchema],
  // Admin support chat fields (optional, backward compatible)
  type: {
    type: String,
    enum: [
      'user_chat',
      'admin_support',
      'connect_page',
      'community_group',
      'community_event',
      'community_event_team',
      'community_event_dm',
      'community_event_announce',
    ],
    default: 'user_chat',
    index: true
  },
  relatedEntity: {
    type: {
      type: String,
      enum: [
        'trip_verification',
        'support',
        'community_group_chat',
        'community_event',
        'community_event_team',
      ],
      default: null
    },
    refId: {
      type: Types.ObjectId,
      default: null
    }
  },
  /** Display title for community/event rooms (inbox-hidden types). */
  title: {
    type: String,
    default: '',
  },
  // Optional conversation status (for future use)
  status: {
    type: String,
    enum: ['open', 'waiting_user', 'resolved'],
    default: 'open'
  },
  // Reference to ConnectPage (for connect_page type chats)
  connectPageId: {
    type: Types.ObjectId,
    ref: 'ConnectPage',
    default: null
  },
  // WhatsApp-style group roles for connect_page chats only.
  // Cap: 1 owner + up to 2 active co-admins. Pending = nomination awaiting owner.
  admins: [{
    userId: { type: Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: ['owner', 'admin'], required: true },
    promotedBy: { type: Types.ObjectId, ref: 'User', default: null },
    status: { type: String, enum: ['active', 'pending'], default: 'active' },
    createdAt: { type: Date, default: Date.now },
  }],
  /**
   * Co-admin management requests awaiting page-owner approval.
   * Owner applies changes immediately; co-admins queue these instead.
   */
  adminChangeRequests: [{
    type: {
      type: String,
      enum: ['send_permission', 'remove_member'],
      required: true,
    },
    payload: {
      sendPermission: {
        type: String,
        enum: ['everyone', 'admins', 'owner'],
      },
      targetUserId: { type: Types.ObjectId, ref: 'User', default: null },
      targetName: { type: String, default: '' },
    },
    requestedBy: { type: Types.ObjectId, ref: 'User', required: true },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected'],
      default: 'pending',
    },
    createdAt: { type: Date, default: Date.now },
  }],
  // Who may send messages in connect_page group chats
  sendPermission: {
    type: String,
    enum: ['everyone', 'admins', 'owner'],
    default: 'everyone',
  },
  // Optional admin assignment (for future scaling)
  assignedAdminId: {
    type: Types.ObjectId,
    ref: 'SuperAdmin',
    default: null
  },
  /** Sorted `userA:userB` for 1:1 DMs so GET/send cannot create two rooms. */
  dmPairKey: {
    type: String,
    trim: true,
    default: undefined,
  },
}, { timestamps: true });

// Database indexes for performance optimization
ChatSchema.index({ participants: 1 }); // For finding chats by participants
ChatSchema.index({ 'messages.timestamp': -1 }); // For sorting messages by timestamp
ChatSchema.index({ updatedAt: -1 }); // For sorting chats by last update
ChatSchema.index({ 'participants': 1, updatedAt: -1 }); // Compound index for user's chats
ChatSchema.index(
  { type: 1, dmPairKey: 1 },
  {
    unique: true,
    name: 'chat_dm_pair_unique',
    partialFilterExpression: {
      dmPairKey: { $exists: true, $type: 'string', $gt: '' },
    },
  }
);

module.exports = mongoose.model('Chat', ChatSchema);
