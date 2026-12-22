const Chat = require('../models/Chat');
const User = require('../models/User');
const Follow = require('../models/Follow');
const Post = require('../models/Post');
const ConnectPage = require('../models/ConnectPage');
const mongoose = require('mongoose');
const { sendError, sendSuccess } = require('../utils/errorCodes');
const logger = require('../utils/logger');
const { TAATOM_OFFICIAL_USER_ID, TAATOM_OFFICIAL_USER } = require('../constants/taatomOfficial');
const { generateSignedUrl, resolveProfilePic } = require('../services/mediaService');
const { buildMediaKey, uploadObject, getDownloadUrl } = require('../services/storage');
const { sendNotificationToUser } = require('../utils/sendNotification');
const { findOrCreateUserChat } = require('../utils/findOrCreateDmChat');
const { readClientRequestId } = require('../utils/clientRequestId');
const { countUnreadForUser } = require('../utils/chatUnread');

// 1:1 conversations only. Community group / event / announcement / team chats can also contain
// exactly these two users, so a plain `$ne: 'connect_page'` lookup could open the wrong chat.
const DIRECT_CHAT_TYPES = ['user_chat', 'admin_support', null];

/**
 * Block open/send when the linked Connect community was archived/removed.
 * Applies to connect_page and community_* rooms that carry connectPageId.
 */
async function assertChatCommunityActive(chat) {
  if (!chat) return { ok: true };
  const { isCommunityChatType } = require('../utils/communityRoles');
  const needsPage =
    chat.type === 'connect_page' ||
    (isCommunityChatType(chat.type) && chat.connectPageId);
  if (!needsPage) return { ok: true };

  let pageId = chat.connectPageId?._id || chat.connectPageId || null;
  let page = null;
  if (pageId) {
    page = await ConnectPage.findById(pageId).select('status name').lean();
  }
  if (!page && chat.type === 'connect_page') {
    page = await ConnectPage.findOne({ chatRoomId: chat._id }).select('status name').lean();
  }
  if (!page || page.status !== 'active') {
    return {
      ok: false,
      error: ['RESOURCE_NOT_FOUND', 'This community was removed'],
    };
  }
  return { ok: true };
}

/** Push body for a chat message: the text, or a label for what was attached. */
const messagePushPreview = (text, attachments) => {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean) return clean.length > 120 ? `${clean.slice(0, 119)}…` : clean;
  const first = Array.isArray(attachments) ? attachments[0] : null;
  if (!first) return 'Sent a message';
  if (first.type === 'image') return '📷 Sent a photo';
  if (first.type === 'video') return '🎥 Sent a video';
  if (first.type === 'post' || first.type === 'shared_post') return 'Shared a post';
  return '📎 Sent an attachment';
};

/**
 * Refresh signed download URLs for chat attachments before sending them to the
 * client. The upload path stores `storageKey` on each attachment alongside a
 * URL signed at upload time (chat.controller.js uploadChatMedia uses 7-day
 * expiry). After 7 days the stored URL 403s, so we re-sign on every read using
 * the persisted storageKey — the same pattern profile pictures use via
 * generateSignedUrl(profilePicStorageKey, 'PROFILE'). 1-hour signed URLs are
 * plenty for the user to view the chat once it's open.
 *
 * Skips post-share attachments (no storageKey, the postPreview thumbnail is
 * a separate concern handled by the post controller). Falls back to the
 * stored URL if signing fails so a transient storage error doesn't blank the
 * whole message.
 */
const ATTACHMENT_URL_TTL_SECONDS = 3600;
async function refreshAttachmentUrls(attachments) {
  if (!Array.isArray(attachments) || attachments.length === 0) return attachments || [];
  return Promise.all(attachments.map(async (att) => {
    if (!att) return att;
    const item = typeof att.toObject === 'function' ? att.toObject() : { ...att };
    const type = item.type;
    // Storage-backed types only
    if ((type === 'image' || type === 'video' || type === 'file' || type === 'audio') && item.storageKey) {
      try {
        const mediaType = type === 'image' ? 'IMAGE' : type === 'video' ? 'VIDEO' : type === 'audio' ? 'AUDIO' : 'DEFAULT';
        const url = await generateSignedUrl(item.storageKey, mediaType) || await getDownloadUrl(item.storageKey, ATTACHMENT_URL_TTL_SECONDS);
        return { ...item, url: url || item.url };
      } catch (err) {
        logger.warn('[chat] Failed to refresh attachment URL', {
          storageKey: item.storageKey,
          error: err && err.message,
        });
        return item;
      }
    }
    return item;
  }));
}

function isChatMuted(user, chatId) {
  if (!user || !chatId || !Array.isArray(user.mutedChats)) return false;
  const id = chatId.toString();
  return user.mutedChats.some((m) => m && m.chatId && m.chatId.toString() === id);
}

// Function to get socket instance - will be called when needed
const getSocketInstance = () => {
  try {
    logger.debug('Getting socket instance...');
    logger.debug('global.socketIO available:', !!global.socketIO);
    
    // Try to get from global first
    if (global.socketIO) {
      logger.debug('Using global.socketIO');
      return global.socketIO;
    }
    
    logger.debug('Trying to require socket module...');
    // Try to require socket module
    const socketModule = require('../socket');
    logger.debug('Socket module required:', !!socketModule);
    logger.debug('Socket module getIO:', !!socketModule.getIO);
    
    if (socketModule.getIO) {
      const io = socketModule.getIO();
      logger.debug('getIO returned:', !!io);
      return io;
    }
    
    logger.debug('No socket instance available');
    return null;
  } catch (error) {
    logger.error('Failed to get socket instance:', error);
    return null;
  }
};

// Helper: check if user is following the other
async function canChat(userId, otherId) {
  // Always allow admin_support chats (communication with Taatom Official)
  const officialId = TAATOM_OFFICIAL_USER_ID ? TAATOM_OFFICIAL_USER_ID.toString() : '000000000000000000000001';
  const userIdStr = userId.toString();
  const otherIdStr = otherId.toString();
  
  if (userIdStr === officialId || otherIdStr === officialId) {
    logger.debug('✅ [canChat] Admin chat detected - allowing', {
      userIdStr,
      otherIdStr,
      officialId
    });
    return true;
  }
  
  // Check if either user has blocked the other
  const [user, other] = await Promise.all([
    User.findById(userId).select('blockedUsers').lean(),
    User.findById(otherId).select('blockedUsers').lean(),
  ]);
  
  const hasBlocked = (doc, id) => (doc?.blockedUsers || []).some((b) => b.toString() === id.toString());
  if (hasBlocked(user, otherId)) {
    return false; // User has blocked the other
  }
  if (hasBlocked(other, userId)) {
    return false; // Other has blocked the user
  }
  
  return true;
}

const LIST_CHATS_MESSAGE_LIMIT = 100;

exports.listChats = async (req, res) => {
  try {
  const userId = req.user._id;
  logger.debug('Fetching chats for user:', userId, 'at', new Date().toISOString());

  // Get all chats (user_chat, admin_support, connect_page)
  const [allChats, currentUserDoc, whoBlockedMe] = await Promise.all([
    Chat.find({ participants: userId })
      // The list only needs the preview + unread counts. Loading every chat's full history made
      // this endpoint grow with every message ever sent; clients cap the badge at 99+ anyway.
      .slice('messages', -LIST_CHATS_MESSAGE_LIMIT)
      .populate('participants', 'fullName username profilePic profilePicStorageKey isVerified')
      .populate('connectPageId', 'name profileImage followerCount status')
      .sort('-updatedAt')
      .lean(),
    User.findById(userId).select('blockedUsers').lean(),
    User.find({ blockedUsers: userId }).select('_id').lean()
  ]);

  const blockedIds = (currentUserDoc?.blockedUsers || []).map(b => b.toString());
  const whoBlockedMeIds = whoBlockedMe.map(u => u._id.toString());
  const allBlockedIds = new Set([...blockedIds, ...whoBlockedMeIds]);

  const { COMMUNITY_INBOX_HIDDEN_TYPES } = require('../utils/communityRoles');
  const chats = allChats.filter(chat => {
    // Community/event rooms are entered from Community tabs, not the main inbox.
    if (COMMUNITY_INBOX_HIDDEN_TYPES.includes(chat.type)) {
      return false;
    }
    if (chat.type === 'user_chat') {
      const otherParticipant = (chat.participants || []).find(p => p && p._id && p._id.toString() !== userId.toString());
      if (otherParticipant && allBlockedIds.has(otherParticipant._id.toString())) {
        return false;
      }
    }
    return true;
  });
  
  // Ensure every message has status, unreadCount, and signed attachments
  // Generate signed URLs for profile pictures. Chats are independent, so process them in parallel
  // (each one awaits signed-URL lookups; doing them one by one added a round trip per chat).
  await Promise.all(chats.map(async (chat) => {
    let unreadCount = 0;
    if (Array.isArray(chat.messages)) {
      // Re-sign attachment URLs for the last-message preview shown in the chat list.
      const lastIndex = chat.messages.length - 1;
      chat.messages = await Promise.all(chat.messages.map(async (msg, index) => {
        const isMsgFromOther = msg.sender && msg.sender.toString() !== userId.toString();
        if (isMsgFromOther && !msg.isDeleted) {
          if (chat.type === 'connect_page' && Array.isArray(msg.seenBy)) {
            if (!msg.seenBy.some(id => id.toString() === userId.toString())) {
              unreadCount++;
            }
          } else if (msg.seen !== true && msg.status !== 'read') {
            unreadCount++;
          }
        }
        return {
          ...msg,
          status: msg.seen || msg.status === 'read' || msg.readAt
            ? 'read'
            : (msg.status || (msg.deliveredAt ? 'delivered' : 'sent')),
          seen: typeof msg.seen === 'boolean' ? msg.seen : false,
          attachments: index === lastIndex ? await refreshAttachmentUrls(msg.attachments) : msg.attachments,
        };
      }));

      if (chat.messages.length > 0) {
        chat.lastMessage = chat.messages[chat.messages.length - 1];
      }
    }
    chat.unreadCount = unreadCount;
    
    // Generate signed URLs for participant profile pictures
    if (chat.participants && Array.isArray(chat.participants)) {
      // For admin_support chats, ensure the official user is present even if missing in DB
      if (chat.type === 'admin_support') {
        const officialId = TAATOM_OFFICIAL_USER_ID ? TAATOM_OFFICIAL_USER_ID.toString() : '000000000000000000000001';
        const hasOfficialUser = chat.participants.some(p => p && p._id && p._id.toString() === officialId);
        if (!hasOfficialUser) {
          chat.participants.push({ ...TAATOM_OFFICIAL_USER });
        }
      }

      // Filter out null participants (deleted users that populate couldn't resolve)
      chat.participants = chat.participants.filter(p => p != null);
      
      const officialId = TAATOM_OFFICIAL_USER_ID ? TAATOM_OFFICIAL_USER_ID.toString() : '000000000000000000000001';
      await Promise.all(chat.participants.map(async (participant) => {
        // Special handling for Taatom Official user
        if (participant._id && participant._id.toString() === officialId) {
          participant.isVerified = true;
          participant.fullName = participant.fullName || TAATOM_OFFICIAL_USER.fullName;
          participant.profilePic = TAATOM_OFFICIAL_USER.profilePic;
        } else if (participant._id) {
          // Use centralized resolveProfilePic (handles storage key, legacy URLs, and stale signed URLs)
          participant.profilePic = await resolveProfilePic(participant);
        }
      }));
    }
  }));
  
  // Resolve connectPageId for connect_page chats
  for (const chat of chats) {
    if (chat.type === 'connect_page') {
      // If populate already resolved it, connectPageId will be an object with name
      if (chat.connectPageId && chat.connectPageId.name) {
        // Already populated — resolve signed URL if needed
        if (chat.connectPageId.profileImage && !chat.connectPageId.profileImage.startsWith('http')) {
          try {
            chat.connectPageId.profileImage = await generateSignedUrl(chat.connectPageId.profileImage, 'PROFILE');
          } catch { chat.connectPageId.profileImage = ''; }
        }
        continue;
      }
      // Backfill: look up ConnectPage by chatRoomId
      try {
        const page = await ConnectPage.findOne({ chatRoomId: chat._id, status: 'active' })
          .select('name profileImage followerCount status')
          .lean();
        if (page) {
          // Resolve signed URL for profileImage
          if (page.profileImage && !page.profileImage.startsWith('http')) {
            try {
              page.profileImage = await generateSignedUrl(page.profileImage, 'PROFILE');
            } catch { page.profileImage = ''; }
          }
          chat.connectPageId = page;
          // Persist so populate works next time
          Chat.updateOne({ _id: chat._id }, { connectPageId: page._id }).catch(() => {});
        }
      } catch (err) {
        logger.warn('Failed to backfill connectPageId for chat:', chat._id);
      }
    }
  }

  // Filter out orphaned chats:
  // 1. connect_page chats whose pages have been deleted/archived
  // 2. user_chat chats where the other participant doesn't exist (ghost chats)
  const filteredChats = [];
  for (const chat of chats) {
    if (chat.type === 'connect_page') {
      const pageStatus = chat.connectPageId?.status;
      // Archived/suspended communities must leave the Chats inbox
      if (pageStatus && pageStatus !== 'active') {
        logger.debug('[listChats] Skipping connect_page chat for non-active page:', chat._id);
        continue;
      }
      // If connectPageId wasn't resolved (page deleted), skip this chat
      if (!chat.connectPageId || !chat.connectPageId.name) {
        try {
          const pageExists = await ConnectPage.findOne({
            $or: [{ _id: chat.connectPageId?._id || chat.connectPageId }, { chatRoomId: chat._id }],
            status: 'active'
          }).select('_id').lean();
          if (!pageExists) {
            logger.debug('[listChats] Skipping connect_page chat with deleted/archived page:', chat._id);
            continue;
          }
        } catch {
          continue;
        }
      } else if (!pageStatus) {
        // Populate missed status — verify the page is still active
        try {
          const pageExists = await ConnectPage.findOne({
            $or: [{ _id: chat.connectPageId._id || chat.connectPageId }, { chatRoomId: chat._id }],
            status: 'active',
          })
            .select('_id')
            .lean();
          if (!pageExists) {
            logger.debug('[listChats] Skipping connect_page chat with inactive page:', chat._id);
            continue;
          }
        } catch {
          continue;
        }
      }
    } else if (chat.type === 'user_chat') {
      // Skip ghost chats where the other participant wasn't populated (user doesn't exist)
      const otherParticipant = chat.participants?.find(
        p => p._id && p._id.toString() !== userId.toString()
      );
      if (!otherParticipant || !otherParticipant.fullName) {
        logger.debug('[listChats] Skipping ghost user_chat with missing participant:', chat._id);
        continue;
      }
    }
    filteredChats.push(chat);
  }

  // Deduplicate chats: Group by participants (sorted) and keep only the most recent one
  // BUT: Keep admin_support chats separate from user_chat chats
  const chatMap = new Map();
  filteredChats.forEach(chat => {
    // For admin_support, use type + user as key to keep separate
    // For user_chat, use participants as key
    let key;
    if (chat.type === 'admin_support') {
      // Admin support chats: key by type + user
      key = `admin_support_${userId}`;
    } else if (chat.type === 'connect_page') {
      // Connect page chats: key by chat ID to keep each page separate
      key = `connect_page_${chat._id}`;
    } else {
      // User chats: key by sorted participant IDs
      const participantIds = chat.participants
        .map(p => p._id ? p._id.toString() : p.toString())
        .sort()
        .join('_');
      key = participantIds;
    }
    
    // If chat doesn't exist or this one is more recent, keep it
    if (!chatMap.has(key) || 
        new Date(chat.updatedAt) > new Date(chatMap.get(key).updatedAt)) {
      chatMap.set(key, chat);
    }
  });
  
  // Convert map back to array
  const uniqueChats = Array.from(chatMap.values());
  
  // Sort by updatedAt descending
  uniqueChats.sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  
  logger.debug('Chats found:', chats.length, 'Unique chats:', uniqueChats.length);
  return sendSuccess(res, 200, 'Chats fetched successfully', { chats: uniqueChats });
  } catch (error) {
    logger.error('Error in listChats:', error);
    return sendError(res, 'SRV_6001', 'Failed to fetch chats');
  }
};

/**
 * People the current user can start/search in chat:
 * followers ∪ following ∪ existing 1:1 chat partners, minus blocks and self.
 * Optional `q` matches fullName or username.
 */
exports.searchChatContacts = async (req, res) => {
  try {
    const userId = req.user._id;
    const userIdStr = userId.toString();
    const q = String(req.query.q || '').trim();
    const requestedLimit = parseInt(req.query.limit, 10);
    const defaultLimit = q ? 40 : 300;
    const maxLimit = q ? 80 : 500;
    const limit = Math.min(Math.max(Number.isFinite(requestedLimit) ? requestedLimit : defaultLimit, 1), maxLimit);

    const [currentUserDoc, whoBlockedMe, followingDocs, followerDocs, dmChats] = await Promise.all([
      User.findById(userId).select('blockedUsers').lean(),
      User.find({ blockedUsers: userId }).select('_id').lean(),
      Follow.find({ follower: userId }).select('following').lean(),
      Follow.find({ following: userId }).select('follower').lean(),
      Chat.find({
        participants: userId,
        type: { $in: DIRECT_CHAT_TYPES },
      })
        .select('participants')
        .lean(),
    ]);

    const blocked = new Set([
      userIdStr,
      ...(currentUserDoc?.blockedUsers || []).map((b) => b.toString()),
      ...whoBlockedMe.map((u) => u._id.toString()),
    ]);

    const eligible = new Set();
    const addEligible = (raw) => {
      const id = raw ? raw.toString() : '';
      if (id && !blocked.has(id)) eligible.add(id);
    };
    followingDocs.forEach((doc) => addEligible(doc.following));
    followerDocs.forEach((doc) => addEligible(doc.follower));
    dmChats.forEach((chat) => {
      (chat.participants || []).forEach((p) => addEligible(p));
    });

    if (eligible.size === 0) {
      return sendSuccess(res, 200, 'Chat contacts fetched', { users: [] });
    }

    const filter = {
      _id: { $in: Array.from(eligible).map((id) => new mongoose.Types.ObjectId(id)) },
    };
    if (q) {
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { fullName: { $regex: escaped, $options: 'i' } },
        { username: { $regex: escaped, $options: 'i' } },
      ];
    }

    const found = await User.find(filter)
      .select('fullName username profilePic profilePicStorageKey isVerified')
      .limit(limit)
      .lean();

    const officialId = TAATOM_OFFICIAL_USER_ID ? TAATOM_OFFICIAL_USER_ID.toString() : '000000000000000000000001';
    const users = await Promise.all(
      found.map(async (u) => {
        const id = u._id.toString();
        const isOfficial = id === officialId;
        return {
          _id: u._id,
          fullName: isOfficial ? u.fullName || TAATOM_OFFICIAL_USER.fullName : u.fullName,
          username: u.username,
          profilePic: isOfficial ? TAATOM_OFFICIAL_USER.profilePic : await resolveProfilePic(u),
          isVerified: isOfficial ? true : !!u.isVerified,
        };
      })
    );

    users.sort((a, b) =>
      String(a.fullName || a.username || '').localeCompare(String(b.fullName || b.username || ''), undefined, {
        sensitivity: 'base',
      })
    );

    return sendSuccess(res, 200, 'Chat contacts fetched', { users });
  } catch (error) {
    logger.error('Error in searchChatContacts:', error);
    return sendError(res, 'SRV_6001', 'Failed to search chat contacts');
  }
};

exports.getChat = async (req, res) => {
  try {
    const userId = req.user._id;
    const { otherUserId } = req.params;
    
    const officialId = TAATOM_OFFICIAL_USER_ID ? TAATOM_OFFICIAL_USER_ID.toString() : '000000000000000000000001';
    logger.info('🔍 [getChat] Request received', {
      userId: userId.toString(),
      otherUserId: otherUserId,
      officialId
    });
    
    if (!otherUserId || !mongoose.Types.ObjectId.isValid(otherUserId)) {
      logger.warn('❌ [getChat] Invalid otherUserId:', otherUserId);
      return sendError(res, 'VAL_2001', 'Invalid user');
    }
    
    // For admin_support chats, always allow (skip blocking check)
    // Normalize IDs for comparison (handle both ObjectId and string formats)
    const userIdStr = userId.toString();
    const otherUserIdStr = otherUserId.toString();
    const isTaatomOfficialChat = userIdStr === officialId || otherUserIdStr === officialId;
    
    logger.info('🔍 [getChat] Chat type check', {
      isTaatomOfficialChat,
      userIdStr,
      otherUserIdStr,
      officialId,
      comparison: {
        userIdMatch: userIdStr === officialId,
        otherUserIdMatch: otherUserIdStr === officialId
      }
    });
    
    if (!isTaatomOfficialChat) {
      // Check if users can chat (check for blocked users)
      const canChatResult = await canChat(userId, otherUserId);
      if (!canChatResult) {
        logger.warn('❌ [getChat] Cannot chat - blocked');
        return sendError(res, 'AUTH_1006', 'You cannot chat with this user. One of you may have blocked the other.');
      }
    }
    
    // Convert to ObjectIds for consistent querying
    const userIdObj = new mongoose.Types.ObjectId(userId);
    const otherUserIdObj = new mongoose.Types.ObjectId(otherUserId);
    const officialUserIdObj = new mongoose.Types.ObjectId(officialId);
    
    logger.info('🔍 [getChat] Querying chat', {
      userIdObj: userIdObj.toString(),
      otherUserIdObj: otherUserIdObj.toString(),
      officialId
    });
    
    // Check if either participant is Taatom Official
    const isOfficialParticipant = userIdStr === officialId || otherUserIdStr === officialId;
    
    let chat = null;
    
    if (isOfficialParticipant) {
      // First try to find admin_support chat
      logger.info('🔍 [getChat] Looking for admin_support chat first');
      chat = await Chat.findOne({
        type: 'admin_support',
        participants: { $all: [userIdObj, officialUserIdObj] }
      })
        .populate('participants', 'fullName username profilePic profilePicStorageKey')
        .select('+messages')
        .lean();
      
      if (!chat) {
        // Try general query (might be user_chat that needs conversion)
        logger.info('🔍 [getChat] Admin support not found, trying general query');
        chat = await Chat.findOne({ participants: { $all: [userIdObj, otherUserIdObj] } })
          .populate('participants', 'fullName username profilePic profilePicStorageKey')
          .select('+messages')
          .lean();
      }
    } else {
      // Regular user chat - exclude connect_page chats
      chat = await Chat.findOne({
        participants: { $all: [userIdObj, otherUserIdObj] },
        type: { $in: DIRECT_CHAT_TYPES }
      })
        .populate('participants', 'fullName username profilePic profilePicStorageKey')
        .select('+messages')
        .lean();
    }

    logger.info('🔍 [getChat] Query result', {
      found: !!chat,
      chatId: chat?._id?.toString(),
      chatType: chat?.type,
      messageCount: chat?.messages?.length || 0,
      participants: chat?.participants?.map(p => p._id ? p._id.toString() : p.toString()) || [],
      isOfficialParticipant
    });
    
    if (!chat) {
      logger.info('📝 [getChat] Chat not found, creating new one', {
        isTaatomOfficialChat,
        otherUserIdStr: otherUserId.toString()
      });
      try {
        // If messaging TO Taatom Official, create admin_support chat
        if (isTaatomOfficialChat && otherUserIdStr === officialId) {
          logger.info('📝 [getChat] Creating admin_support conversation', {
            userIdStr,
            otherUserIdStr,
            officialId
          });
          const { getOrCreateSupportConversation } = require('../services/adminSupportChatService');
          const convo = await getOrCreateSupportConversation({
            userId: userId.toString(),
            reason: 'support',
            refId: null
          });
          chat = await Chat.findById(convo._id)
            .populate('participants', 'fullName username profilePic profilePicStorageKey')
            .lean();
          logger.info('✅ [getChat] Created admin_support chat', {
            chatId: chat._id.toString(),
            messageCount: chat.messages?.length || 0
          });
        } else {
          // Regular user chat
          logger.info('📝 [getChat] Creating user_chat');
          const newChat = await findOrCreateUserChat(userIdObj, otherUserIdObj);
          // Populate the newly created chat
          chat = await Chat.findById(newChat._id)
            .populate('participants', 'fullName username profilePic profilePicStorageKey')
            .lean();
          logger.info('✅ [getChat] Created user_chat', {
            chatId: chat._id.toString()
          });
        }
        
        // Ensure messages array exists
        if (!chat.messages) {
          chat.messages = [];
        }
      } catch (error) {
        logger.error('❌ [getChat] Error creating chat:', error);
        logger.error('❌ [getChat] Error stack:', error.stack);
        return sendError(res, 'SRV_6001', 'Failed to create chat');
      }
    } else {
      logger.info('✅ [getChat] Found existing chat', {
        chatId: chat._id.toString(),
        type: chat.type,
        messageCount: chat.messages?.length || 0
      });
    }
    
    // Generate signed URLs for participant profile pictures
    if (chat.participants && Array.isArray(chat.participants)) {
      // For admin_support chats, ensure the official user is present even if missing in DB
      if (chat.type === 'admin_support') {
        const officialId = TAATOM_OFFICIAL_USER_ID ? TAATOM_OFFICIAL_USER_ID.toString() : '000000000000000000000001';
        const hasOfficialUser = chat.participants.some(p => p && p._id && p._id.toString() === officialId);
        if (!hasOfficialUser) {
          chat.participants.push({ ...TAATOM_OFFICIAL_USER });
        }
      }

      // Filter out null participants
      chat.participants = chat.participants.filter(p => p != null);

      const officialId = TAATOM_OFFICIAL_USER_ID ? TAATOM_OFFICIAL_USER_ID.toString() : '000000000000000000000001';
      for (const participant of chat.participants) {
        // Special handling for Taatom Official user
        if (participant._id && participant._id.toString() === officialId) {
          participant.isVerified = true;
          participant.fullName = participant.fullName || TAATOM_OFFICIAL_USER.fullName;
          participant.profilePic = TAATOM_OFFICIAL_USER.profilePic;
        } else if (participant._id) {
          // Use centralized resolveProfilePic (handles storage key, legacy URLs, and stale signed URLs)
          participant.profilePic = await resolveProfilePic(participant);
        }
      }
    }

    // Ensure messages are properly formatted
    const rawMessages = chat.messages || [];
    logger.info('📨 [getChat] Processing messages', {
      chatId: chat._id.toString(),
      rawMessageCount: rawMessages.length,
      firstMessage: rawMessages[0] ? {
        _id: rawMessages[0]._id?.toString(),
        sender: rawMessages[0].sender?.toString(),
        text: rawMessages[0].text?.substring(0, 50)
      } : null
    });
    
    if (rawMessages.length > 0 && Array.isArray(rawMessages)) {
      chat.messages = rawMessages.map((msg, index) => {
        const formatted = {
          _id: msg._id ? msg._id.toString() : null,
          sender: msg.sender ? (msg.sender._id ? msg.sender._id.toString() : msg.sender.toString()) : null,
          text: msg.text || '',
          timestamp: msg.timestamp || new Date(),
          seen: typeof msg.seen === 'boolean' ? msg.seen : false
        };
        
        if (index < 3) {
          logger.debug(`📨 [getChat] Message ${index}:`, formatted);
        }
        
        return formatted;
      });
    } else {
      chat.messages = [];
    }
    
    logger.info('✅ [getChat] Returning chat', {
      chatId: chat._id.toString(),
      messageCount: chat.messages.length,
      type: chat.type,
      participants: chat.participants?.map(p => p._id ? p._id.toString() : p.toString()) || []
    });
    
    return sendSuccess(res, 200, 'Chat fetched successfully', { chat });
  } catch (error) {
    logger.error('Error in getChat:', error);
    return sendError(res, 'SRV_6001', 'Failed to get chat');
  }
};

// Fetch a chat directly by its _id (used for connect_page group chats)
exports.getChatByRoomId = async (req, res) => {
  try {
    const userId = req.user._id;
    const { chatId } = req.params;

    if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
      return sendError(res, 'VAL_2001', 'Invalid chat ID');
    }

    // Messages are loaded via GET /chat/room/:id/messages — keep this endpoint light
    // so group-info / header open quickly (selecting +messages caused long hangs).
    let chat = await Chat.findById(chatId)
      .populate('participants', 'fullName username profilePic profilePicStorageKey')
      .populate('connectPageId', 'name profileImage followerCount userId communityRoles status')
      .lean();

    if (!chat) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Chat not found');
    }

    const communityGate = await assertChatCommunityActive(chat);
    if (!communityGate.ok) {
      return sendError(res, communityGate.error[0], communityGate.error[1]);
    }

    // Filter out null participants (e.g. admin-created pages with SuperAdmin userId)
    chat.participants = (chat.participants || []).filter(p => p != null);
    chat.messages = [];

    // Verify the requesting user is a participant. Connect group chats require
    // owner or *active* ConnectFollow — no auto-join (private pending must not bypass).
    // Community rooms use ensureCommunityRoomAccess (public join / staff / registrant).
    const { isCommunityChatType, ensureCommunityRoomAccess } = require('../utils/communityRoles');
    let isParticipant = chat.participants.some(
      (p) => (p._id || p).toString() === userId.toString()
    );
    if (!isParticipant) {
      if (chat.type === 'connect_page' && chat.connectPageId) {
        const ConnectFollow = require('../models/ConnectFollow');
        const pageId = chat.connectPageId._id || chat.connectPageId;
        const page = await ConnectPage.findById(pageId).select('userId type status').lean();
        if (!page || page.status !== 'active') {
          return sendError(res, 'RESOURCE_NOT_FOUND', 'This community was removed');
        }
        const isOwner = page?.userId && page.userId.toString() === userId.toString();
        let isActiveFollower = false;
        if (!isOwner && page) {
          const follow = await ConnectFollow.findOne({
            followerId: userId,
            connectPageId: pageId,
            status: 'active',
          }).select('_id').lean();
          isActiveFollower = !!follow;
        }
        const audienceOk =
          isOwner ||
          isActiveFollower ||
          (page && page.type !== 'private' && page.type !== 'followers');
        if (!audienceOk) {
          return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'You are not allowed to join this chat');
        }
        await Chat.findByIdAndUpdate(chatId, { $addToSet: { participants: userId } });
        const joiningUser = await mongoose.model('User').findById(userId).select('fullName username profilePic profilePicStorageKey').lean();
        if (joiningUser) chat.participants.push(joiningUser);
        isParticipant = true;
      } else if (isCommunityChatType(chat.type)) {
        const access = await ensureCommunityRoomAccess(chat, userId);
        if (!access.ok) {
          return sendError(res, access.error[0], access.error[1]);
        }
        const joiningUser = await mongoose.model('User').findById(userId).select('fullName username profilePic profilePicStorageKey').lean();
        if (joiningUser) chat.participants.push(joiningUser);
        isParticipant = true;
      } else {
        return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'You are not a participant of this chat');
      }
    }

    // Resolve signed URLs for participant profile pictures
    if (chat.participants && Array.isArray(chat.participants)) {
      const officialId = TAATOM_OFFICIAL_USER_ID ? TAATOM_OFFICIAL_USER_ID.toString() : '000000000000000000000001';
      for (const participant of chat.participants) {
        if (participant._id && participant._id.toString() === officialId) {
          participant.isVerified = true;
          participant.fullName = participant.fullName || TAATOM_OFFICIAL_USER.fullName;
          participant.profilePic = TAATOM_OFFICIAL_USER.profilePic;
        } else if (participant._id) {
          participant.profilePic = await resolveProfilePic(participant);
        }
      }
    }

    // Resolve connectPageId profile image signed URL (only if it's an S3 key, not already a URL)
    if (chat.connectPageId && chat.connectPageId.profileImage && !chat.connectPageId.profileImage.startsWith('http')) {
      try {
        const signedUrl = await generateSignedUrl(chat.connectPageId.profileImage, 'DEFAULT');
        if (signedUrl) {
          chat.connectPageId.profileImage = signedUrl;
        }
      } catch (err) {
        logger.warn('Failed to resolve connect page profile image:', err.message);
      }
    }

    const {
      ensureOwnerAdmin,
      attachGroupRolesToParticipants,
      resolveGroupRole,
      normalizeSendPermission,
      canRoleSendMessages,
    } = require('../utils/connectGroupAdmins');
    if (chat.type === 'connect_page') {
      const ConnectPage = require('../models/ConnectPage');
      const pageId = chat.connectPageId?._id || chat.connectPageId;
      const pageOwner = pageId
        ? await ConnectPage.findById(pageId).select('userId').lean()
        : null;
      const ownerId = pageOwner?.userId;
      if (!Array.isArray(chat.admins)) chat.admins = [];
      // Lazy backfill owner admin on legacy chats
      if (ownerId && ensureOwnerAdmin(chat, ownerId)) {
        await Chat.updateOne(
          { _id: chatId },
          { $set: { admins: chat.admins } }
        ).catch((e) => logger.warn('Failed to backfill chat admins:', e?.message));
      }
      chat.participants = attachGroupRolesToParticipants(chat.participants, chat.admins || []);
      chat.myGroupRole =
        ownerId && ownerId.toString() === userId.toString()
          ? 'owner'
          : resolveGroupRole(chat.admins || [], userId);
      chat.sendPermission = normalizeSendPermission(chat.sendPermission);
      chat.canSendMessages = canRoleSendMessages(chat.sendPermission, chat.myGroupRole);
      chat.pendingAdminChangeRequests = (chat.adminChangeRequests || [])
        .filter((r) => r.status === 'pending')
        .map((r) => ({
          _id: r._id?.toString?.() || String(r._id),
          type: r.type,
          payload: {
            sendPermission: r.payload?.sendPermission || null,
            targetUserId: r.payload?.targetUserId
              ? String(r.payload.targetUserId._id || r.payload.targetUserId)
              : null,
            targetName: r.payload?.targetName || '',
          },
          requestedBy: r.requestedBy
            ? String(r.requestedBy._id || r.requestedBy)
            : null,
          status: 'pending',
          createdAt: r.createdAt || null,
        }));
    } else if (isCommunityChatType(chat.type)) {
      const { canManageCommunity, ownerIdOf, resolveCommunityRole } = require('../utils/communityRoles');
      const pageDoc =
        chat.connectPageId && typeof chat.connectPageId === 'object'
          ? chat.connectPageId
          : null;
      const pageOwnerId = pageDoc ? ownerIdOf(pageDoc) : null;
      const staffRole = pageDoc ? resolveCommunityRole(pageDoc, userId) : null;
      const isPageOwner =
        !!(pageOwnerId && pageOwnerId.toString() === userId.toString()) || staffRole === 'owner';
      const isStaff = isPageOwner || canManageCommunity(pageDoc, userId);
      chat.sendPermission = 'everyone';
      chat.canSendMessages = true;
      chat.myGroupRole = isPageOwner ? 'owner' : isStaff ? 'admin' : 'member';
      if (Array.isArray(chat.participants)) {
        chat.participants = chat.participants.map((p) => {
          const pId = (p?._id || p)?.toString?.() || '';
          let groupRole = 'member';
          if (pageOwnerId && pId === pageOwnerId.toString()) groupRole = 'owner';
          else if (pageDoc && canManageCommunity(pageDoc, pId)) groupRole = 'admin';
          return {
            ...(typeof p === 'object' && p ? p : { _id: p }),
            groupRole,
          };
        });
      }
    }

    // Prefer room title for community chats (not a 1:1 peer)
    if (isCommunityChatType(chat.type) && chat.title) {
      if (!chat.connectPageId || typeof chat.connectPageId !== 'object') {
        chat.connectPageId = chat.connectPageId || {};
      }
      if (typeof chat.connectPageId === 'object' && !chat.connectPageId.name) {
        chat.connectPageId.name = chat.title;
      }
    }

    logger.info('✅ [getChatByRoomId] Returning chat', {
      chatId: chat._id.toString(),
      type: chat.type,
      participantCount: (chat.participants || []).length,
    });
    return sendSuccess(res, 200, 'Chat fetched successfully', { chat });
  } catch (error) {
    logger.error('Error in getChatByRoomId:', error);
    return sendError(res, 'SRV_6001', 'Failed to get chat');
  }
};

// Fetch messages for a chat by its _id (used for connect_page group chats)
exports.getMessagesByRoomId = async (req, res) => {
  try {
    const userId = req.user._id;
    const { chatId } = req.params;

    if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
      return sendError(res, 'VAL_2001', 'Invalid chat ID');
    }

    let chat = await Chat.findById(chatId)
      .select('messages participants type admins connectPageId title')
      .populate('participants', 'fullName username profilePic profilePicStorageKey')
      .lean();

    if (!chat) {
      return sendSuccess(res, 200, 'Messages fetched successfully', { messages: [] });
    }

    const messagesCommunityGate = await assertChatCommunityActive(chat);
    if (!messagesCommunityGate.ok) {
      return sendError(res, messagesCommunityGate.error[0], messagesCommunityGate.error[1]);
    }

    const { isCommunityChatType, ensureCommunityRoomAccess } = require('../utils/communityRoles');

    // Verify the requesting user is a participant (or may join community rooms)
    let isParticipant = (chat.participants || []).some(
      (p) => (p._id || p).toString() === userId.toString()
    );
    if (!isParticipant) {
      if (isCommunityChatType(chat.type)) {
        const access = await ensureCommunityRoomAccess(chat, userId);
        if (!access.ok) {
          return sendError(res, access.error[0], access.error[1]);
        }
        isParticipant = true;
        chat = await Chat.findById(chatId)
          .select('messages participants type admins connectPageId title')
          .populate('participants', 'fullName username profilePic profilePicStorageKey')
          .lean();
      } else {
        return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'You are not a participant of this chat');
      }
    }

    const { resolveGroupRole } = require('../utils/connectGroupAdmins');

    // Build participants map for sender info lookup (group chats)
    const participantsMap = {};
    const isGroupChat = chat.type === 'connect_page' || isCommunityChatType(chat.type);
    if (isGroupChat && chat.participants) {
      for (const p of chat.participants) {
        const pId = (p._id || p).toString();
        const profilePic = await resolveProfilePic(p);
        participantsMap[pId] = {
          fullName: p.fullName || '',
          profilePic: profilePic || '',
          groupRole:
            chat.type === 'connect_page'
              ? resolveGroupRole(chat.admins || [], pId)
              : 'member',
        };
      }
    }

    const rawMessages = chat.messages || [];
    const messages = await Promise.all(rawMessages.map(async (msg) => {
      const senderId = msg.sender ? (msg.sender._id ? msg.sender._id.toString() : msg.sender.toString()) : null;
      const formatted = {
        _id: msg._id ? msg._id.toString() : null,
        sender: senderId,
        text: msg.text || '',
        // Re-sign storage URLs on read — same fix as 1:1 getMessages above.
        attachments: await refreshAttachmentUrls(msg.attachments),
        timestamp: msg.timestamp || new Date(),
        createdAt: msg.timestamp || new Date(),
        seen: typeof msg.seen === 'boolean' ? msg.seen : false,
        status: msg.seen || msg.status === 'read' || msg.readAt
          ? 'read'
          : (msg.status || (msg.deliveredAt ? 'delivered' : 'sent')),
        deliveredAt: msg.deliveredAt || null,
        readAt: msg.readAt || null,
        isSystem: !!msg.isSystem,
      };
      // Include sender info and seenBy for group chats
      if (isGroupChat) {
        const senderInfo = participantsMap[senderId] || {};
        formatted.senderName = senderInfo.fullName || '';
        formatted.senderProfilePic = senderInfo.profilePic || '';
        formatted.senderGroupRole = senderInfo.groupRole || 'member';
        formatted.seenBy = Array.isArray(msg.seenBy) ? msg.seenBy.map(id => id.toString()) : [];
      }
      return formatted;
    }));

    logger.info('✅ [getMessagesByRoomId] Returning messages', { chatId, messageCount: messages.length });
    return sendSuccess(res, 200, 'Messages fetched successfully', { messages });
  } catch (error) {
    logger.error('Error in getMessagesByRoomId:', error);
    return sendError(res, 'SRV_6001', 'Failed to get messages');
  }
};

/**
 * Send a message to a chat room (for connect_page group chats).
 * POST /chat/room/:chatId/messages  { text: string }
 */
exports.sendMessageToRoom = async (req, res) => {
  const userId = req.user._id;
  const { chatId } = req.params;
  const { text, attachments } = req.body;

  try {
    if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
      return sendError(res, 'VAL_2001', 'Invalid chat ID');
    }
    if (!text && (!attachments || attachments.length === 0)) {
      return sendError(res, 'VAL_2001', 'Text or attachments required');
    }

    const chat = await Chat.findById(chatId);
    if (!chat) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Chat not found');
    }

    const sendCommunityGate = await assertChatCommunityActive(chat);
    if (!sendCommunityGate.ok) {
      return sendError(res, sendCommunityGate.error[0], sendCommunityGate.error[1]);
    }

    // Verify user is a participant (community rooms may soft-join first)
    const { isCommunityChatType, ensureCommunityRoomAccess } = require('../utils/communityRoles');
    let participantIds = chat.participants.map(p => p.toString());
    if (!participantIds.includes(userId.toString())) {
      if (isCommunityChatType(chat.type)) {
        const access = await ensureCommunityRoomAccess(chat, userId);
        if (!access.ok) {
          return sendError(res, access.error[0], access.error[1]);
        }
        chat.participants.push(userId);
        participantIds = chat.participants.map(p => p.toString());
      } else {
        return sendError(res, 'AUTH_1006', 'You are not a participant of this chat');
      }
    }

    // Enforce who-can-send for connect group chats
    let senderGroupRole = 'member';
    if (chat.type === 'connect_page') {
      const {
        ensureOwnerAdmin,
        resolveGroupRole,
        normalizeSendPermission,
        canRoleSendMessages,
      } = require('../utils/connectGroupAdmins');
      const ConnectPage = require('../models/ConnectPage');
      const page = chat.connectPageId
        ? await ConnectPage.findById(chat.connectPageId).select('userId').lean()
        : null;
      if (page?.userId) {
        if (!Array.isArray(chat.admins)) chat.admins = [];
        if (ensureOwnerAdmin(chat, page.userId)) {
          await chat.save();
        }
      }
      senderGroupRole = resolveGroupRole(chat.admins || [], userId);
      if (page?.userId && page.userId.toString() === userId.toString()) {
        senderGroupRole = 'owner';
      }
      const sendPermission = normalizeSendPermission(chat.sendPermission);
      if (!canRoleSendMessages(sendPermission, senderGroupRole)) {
        const msg =
          sendPermission === 'owner'
            ? 'Only the owner can send messages in this group'
            : 'Only admins can send messages in this group';
        return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', msg);
      }
    }

    // Add message
    const clientMessageId = readClientRequestId(req);
    if (clientMessageId) {
      const existingMsg = (chat.messages || []).find(
        (m) => String(m.clientMessageId || '') === clientMessageId
      );
      if (existingMsg) {
        return sendSuccess(res, 200, 'Message already sent', {
          message: existingMsg,
          chatId: chat._id,
          idempotent: true,
        });
      }
    }
    const message = { sender: userId, text: text || '', timestamp: new Date() };
    if (attachments && attachments.length > 0) {
      message.attachments = attachments;
    }
    if (clientMessageId) message.clientMessageId = clientMessageId;
    chat.messages.push(message);
    await chat.save();

    // Get the saved message with its _id
    const savedChat = await Chat.findById(chatId);
    let savedMessage = savedChat.messages[savedChat.messages.length - 1];

    if (!savedMessage || !savedMessage._id) {
      logger.warn('[sendMessageToRoom] Message _id not found after save, creating fallback');
      savedMessage = { ...message, _id: new mongoose.Types.ObjectId() };
    }

    const chatIdStr = chat._id.toString();

    // Fetch sender info for group chat message display
    let senderName = '';
    let senderProfilePic = '';
    try {
      const senderUser = await User.findById(userId).select('fullName profilePic profilePicStorageKey').lean();
      if (senderUser) {
        senderName = senderUser.fullName || '';
        senderProfilePic = await resolveProfilePic(senderUser) || '';
      }
    } catch (err) {
      logger.warn('[sendMessageToRoom] Failed to fetch sender info:', err.message);
    }

    const messageToEmit = {
      _id: savedMessage._id.toString(),
      sender: savedMessage.sender.toString(),
      text: savedMessage.text || '',
      attachments: savedMessage.attachments || [],
      timestamp: savedMessage.timestamp,
      seen: savedMessage.seen || false,
      status: savedMessage.status || 'sent',
      senderName,
      senderProfilePic,
      senderGroupRole,
      seenBy: [],
    };

    // Emit socket events to ALL participants (group chat)
    try {
      const io = getSocketInstance();
      if (io && io.of('/app')) {
        const nsp = io.of('/app');
        for (const participantId of participantIds) {
          if (participantId === userId.toString()) {
            // Sender gets message:sent
            nsp.to(`user:${participantId}`).emit('message:sent', { chatId: chatIdStr, message: messageToEmit });
          } else {
            // Other participants get message:new
            nsp.to(`user:${participantId}`).emit('message:new', { chatId: chatIdStr, message: messageToEmit });
          }
          const roomLastMsg = messageToEmit.text || (messageToEmit.attachments.length > 0 ? `📎 ${messageToEmit.attachments[0].type === 'image' ? 'Photo' : messageToEmit.attachments[0].type === 'video' ? 'Video' : 'Attachment'}` : '');
          nsp.to(`user:${participantId}`).emit('chat:update', { chatId: chatIdStr, lastMessage: roomLastMsg, timestamp: messageToEmit.timestamp });
        }
        logger.info('✅ [sendMessageToRoom] Socket events emitted to all participants', { chatId: chatIdStr, participantCount: participantIds.length });
      }
    } catch (socketError) {
      logger.error('[sendMessageToRoom] Socket error:', socketError);
    }

    // Push notifications to other participants
    try {
      const otherParticipantIds = participantIds.filter(p => p !== userId.toString());
      const recipients = await User.find({ _id: { $in: otherParticipantIds } }).select('mutedChats').lean();

      // Get page name for notification title
      let pageName = 'Group Chat';
      if (chat.connectPageId) {
        const page = await ConnectPage.findById(chat.connectPageId).select('name').lean();
        if (page) pageName = page.name;
      }

      const roomPreview = `${req.user.fullName || 'Someone'}: ${messagePushPreview(text, attachments)}`;
      for (const recipient of recipients) {
        if (isChatMuted(recipient, chatIdStr)) continue;
        sendNotificationToUser({
          userId: recipient._id.toString(),
          title: pageName,
          body: roomPreview,
          data: {
            type: 'message',
            chatId: chatIdStr,
            entityId: chatIdStr,
            senderId: userId.toString(),
          },
        }).catch((pushErr) => logger.error('[sendMessageToRoom] Push notification failed for', recipient._id, pushErr));
      }
    } catch (pushError) {
      logger.error('[sendMessageToRoom] Push notifications error:', pushError);
    }

    return sendSuccess(res, 200, 'Message sent successfully', { message: savedMessage });
  } catch (error) {
    logger.error('Error in sendMessageToRoom:', error);
    return sendError(res, 'SRV_6001', 'Failed to send message');
  }
};

exports.getMessages = async (req, res) => {
  try {
    const userId = req.user._id;
    const { otherUserId } = req.params;

    const officialId = TAATOM_OFFICIAL_USER_ID ? TAATOM_OFFICIAL_USER_ID.toString() : '000000000000000000000001';
    logger.info('🔍 [getMessages] Request received', {
      userId: userId.toString(),
      otherUserId: otherUserId,
      officialId
    });
    
    if (!otherUserId || !mongoose.Types.ObjectId.isValid(otherUserId)) {
      logger.warn('❌ [getMessages] Invalid otherUserId:', otherUserId);
      return sendError(res, 'VAL_2001', 'Invalid user');
    }
    
    // For admin_support chats, always allow (skip blocking check)
    // Normalize IDs for comparison (handle both ObjectId and string formats)
    const userIdStr = userId.toString();
    const otherUserIdStr = otherUserId.toString();
    const isTaatomOfficialChat = userIdStr === officialId || otherUserIdStr === officialId;
    
    logger.info('🔍 [getMessages] Chat type check', {
      isTaatomOfficialChat,
      userIdStr,
      otherUserIdStr,
      officialId,
      comparison: {
        userIdMatch: userIdStr === officialId,
        otherUserIdMatch: otherUserIdStr === officialId
      }
    });
    
    if (!isTaatomOfficialChat && !(await canChat(userId, otherUserId))) {
      logger.warn('❌ [getMessages] Cannot chat - blocked or invalid');
      return sendError(res, 'AUTH_1006', 'You cannot chat with this user. One of you may have blocked the other.');
    }
    
    // Convert to ObjectIds for consistent querying
    const userIdObj = new mongoose.Types.ObjectId(userId);
    const otherUserIdObj = new mongoose.Types.ObjectId(otherUserId);
    const officialUserIdObj = new mongoose.Types.ObjectId(officialId);
    
    logger.info('🔍 [getMessages] Querying chat', {
      userIdObj: userIdObj.toString(),
      otherUserIdObj: otherUserIdObj.toString(),
      officialId
    });
    
    // Check if either participant is Taatom Official
    const isOfficialParticipant = userIdStr === officialId || otherUserIdStr === officialId;
    
    let chat = null;
    
    if (isOfficialParticipant) {
      // First try to find admin_support chat
      logger.info('🔍 [getMessages] Looking for admin_support chat first');
      chat = await Chat.findOne({
        type: 'admin_support',
        participants: { $all: [userIdObj, officialUserIdObj] }
      })
        .select('messages type participants')
        .lean();
      
      if (!chat) {
        // Try general query (might be user_chat)
        logger.info('🔍 [getMessages] Admin support not found, trying general query');
        chat = await Chat.findOne({ participants: { $all: [userIdObj, otherUserIdObj] } })
          .select('messages type participants')
          .lean();
      }
    } else {
      // Regular user chat - exclude connect_page chats
      chat = await Chat.findOne({
        participants: { $all: [userIdObj, otherUserIdObj] },
        type: { $in: DIRECT_CHAT_TYPES }
      })
        .select('messages type participants')
        .lean();
    }

    logger.info('🔍 [getMessages] Query result', {
      found: !!chat,
      chatId: chat?._id?.toString(),
      chatType: chat?.type,
      messageCount: chat?.messages?.length || 0,
      participants: chat?.participants?.map(p => p._id ? p._id.toString() : p.toString()) || [],
      isOfficialParticipant
    });
    
    if (!chat) {
      logger.warn('❌ [getMessages] No chat found', { 
        userId: userId.toString(), 
        otherUserId: otherUserId.toString(),
        isTaatomOfficialChat
      });
      return sendSuccess(res, 200, 'Messages fetched successfully', { messages: [] });
    }
    
    // Ensure messages array exists and is properly formatted
    const rawMessages = chat.messages || [];
    logger.info('📨 [getMessages] Processing messages', {
      chatId: chat._id.toString(),
      rawMessageCount: rawMessages.length,
      firstMessage: rawMessages[0] ? {
        _id: rawMessages[0]._id?.toString(),
        sender: rawMessages[0].sender?.toString(),
        text: rawMessages[0].text?.substring(0, 50)
      } : null
    });
    
    // Auto-mark unread messages as read when recipient opens conversation
    const unreadMessageIds = [];
    rawMessages.forEach(msg => {
      const senderId = msg.sender ? (msg.sender._id ? msg.sender._id.toString() : msg.sender.toString()) : null;
      if (senderId && senderId !== userId.toString() && (!msg.seen || msg.status !== 'read')) {
        unreadMessageIds.push(msg._id);
        msg.seen = true;
        msg.status = 'read';
        msg.readAt = new Date();
      }
    });

    if (unreadMessageIds.length > 0) {
      Chat.updateOne(
        { _id: chat._id },
        {
          $set: {
            'messages.$[elem].seen': true,
            'messages.$[elem].status': 'read',
            'messages.$[elem].readAt': new Date()
          }
        },
        { arrayFilters: [{ 'elem._id': { $in: unreadMessageIds } }] }
      ).catch(err => logger.warn('Failed to update seen in getMessages:', err));

      const io = getSocketInstance();
      if (io && io.of('/app')) {
        const nsp = io.of('/app');
        nsp.to(`user:${otherUserId}`).emit('chat:seen', {
          chatId: chat._id.toString(),
          userId: userId.toString()
        });
        nsp.to(`user:${otherUserId}`).emit('message:status_changed', {
          chatId: chat._id.toString(),
          messageIds: unreadMessageIds.map(id => id.toString()),
          status: 'read'
        });
        nsp.to(`user:${userId}`).emit('chat:unread_count_updated', {
          chatId: chat._id.toString(),
          unreadCount: 0
        });
      }
    }

    const messages = await Promise.all(rawMessages.map(async (msg, index) => {
      const isDel = msg.isDeleted === true;
      const formatted = {
        _id: msg._id ? msg._id.toString() : null,
        sender: msg.sender ? (msg.sender._id ? msg.sender._id.toString() : msg.sender.toString()) : null,
        text: isDel ? '' : (msg.text || ''),
        attachments: isDel ? [] : await refreshAttachmentUrls(msg.attachments),
        timestamp: msg.timestamp || new Date(),
        createdAt: msg.timestamp || new Date(),
        status: msg.seen || msg.status === 'read' || msg.readAt
          ? 'read'
          : (msg.status || (msg.deliveredAt ? 'delivered' : 'sent')),
        deliveredAt: msg.deliveredAt || null,
        readAt: msg.readAt || null,
        seen: typeof msg.seen === 'boolean' ? msg.seen : false,
        isEdited: msg.isEdited === true,
        editedAt: msg.editedAt || null,
        isDeleted: isDel,
        deletedAt: msg.deletedAt || null
      };

      if (index < 3) {
        logger.debug(`📨 [getMessages] Message ${index}:`, formatted);
      }

      return formatted;
    }));
    
    logger.info('✅ [getMessages] Returning messages', { 
      chatId: chat._id.toString(), 
      messageCount: messages.length,
      chatType: chat.type
    });
    
    return sendSuccess(res, 200, 'Messages fetched successfully', { messages });
  } catch (error) {
    logger.error('❌ [getMessages] Error:', error);
    logger.error('❌ [getMessages] Error stack:', error.stack);
    return sendError(res, 'SRV_6001', 'Failed to get messages');
  }
};

exports.sendMessage = async (req, res) => {
  const userId = req.user._id;
  const { otherUserId } = req.params;
  const { text, attachments } = req.body;

  try {
    const officialId = TAATOM_OFFICIAL_USER_ID ? TAATOM_OFFICIAL_USER_ID.toString() : '000000000000000000000001';
    const userIdStr = userId.toString();
    const otherUserIdStr = otherUserId ? otherUserId.toString() : null;

    logger.info('📤 [sendMessage] Request received', {
      userId: userIdStr,
      otherUserId: otherUserId,
      textLength: text?.length,
      attachmentCount: attachments?.length || 0,
      officialId,
      userRole: req.user.role,
      isSuperAdmin: !!req.superAdmin
    });

    if (!otherUserId || !mongoose.Types.ObjectId.isValid(otherUserId)) {
      logger.warn('❌ [sendMessage] Invalid otherUserId:', otherUserId);
      return sendError(res, 'VAL_2001', 'Invalid user');
    }
    if (!text && (!attachments || attachments.length === 0)) {
      logger.warn('❌ [sendMessage] Text or attachments required');
      return sendError(res, 'VAL_2001', 'Text or attachments required');
    }
    
    // Use constant from imports (handles fallback logic)
    // Normalize IDs for comparison
    const isTaatomOfficialRecipient = otherUserIdStr === officialId;
    
    logger.info('🔍 [sendMessage] Recipient check', {
      isTaatomOfficialRecipient,
      otherUserIdStr,
      officialId,
      comparison: otherUserIdStr === officialId
    });
    
    // Safety: Prevent user from sending messages AS Taatom Official (spoofing)
    // Only system/admin can send messages as Taatom Official
    // Note: Regular users CAN send messages TO Taatom Official (for support)
    const messageSenderId = userId.toString();
    if (messageSenderId === officialId && req.user.role !== 'admin' && req.user.role !== 'system' && !req.superAdmin) {
      logger.warn(`❌ [sendMessage] User ${userId} attempted to send message as Taatom Official`);
      return sendError(res, 'AUTH_1006', 'Not allowed to send as system user');
    }
    
    // For admin_support chats (messages TO Taatom Official), skip blocking check
    // For user_chat, check blocking
    if (!isTaatomOfficialRecipient && !(await canChat(userId, otherUserId))) {
      logger.warn('❌ [sendMessage] Cannot chat - blocked');
      return sendError(res, 'AUTH_1006', 'You cannot message this user. One of you may have blocked the other.');
    }
    
    // Convert to ObjectIds for consistent querying
    const userIdObj = new mongoose.Types.ObjectId(userId);
    const otherUserIdObj = new mongoose.Types.ObjectId(otherUserId);
    
    logger.info('🔍 [sendMessage] Querying for chat', {
      userIdObj: userIdObj.toString(),
      otherUserIdObj: otherUserIdObj.toString()
    });
    
    // Check if either participant is Taatom Official (by checking actual participant IDs)
    const officialUserIdObj = new mongoose.Types.ObjectId(officialId);
    const isOfficialParticipant = userIdStr === officialId || otherUserIdStr === officialId;
    
    logger.info('🔍 [sendMessage] Official participant check', {
      userIdStr,
      otherUserIdStr,
      officialId,
      isOfficialParticipant
    });
    
    // Find or create chat - prioritize admin_support if messaging Taatom Official
    let chat = null;
    
    if (isOfficialParticipant) {
      // First try to find admin_support chat
      logger.info('🔍 [sendMessage] Looking for admin_support chat first', {
        userIdObj: userIdObj.toString(),
        otherUserIdObj: otherUserIdObj.toString(),
        officialId
      });
      
      chat = await Chat.findOne({
        type: 'admin_support',
        participants: { $all: [userIdObj, officialUserIdObj] }
      });
      
      if (chat) {
        logger.info('✅ [sendMessage] Found admin_support chat', {
          chatId: chat._id.toString(),
          type: chat.type
        });
      } else {
        // Try general query (might be user_chat that needs conversion)
        logger.info('🔍 [sendMessage] Admin support not found, trying general query');
        chat = await Chat.findOne({ participants: { $all: [userIdObj, otherUserIdObj] } });
        
        if (chat && chat.type === 'user_chat') {
          logger.info('🔄 [sendMessage] Found user_chat with Taatom Official, converting to admin_support', {
            chatId: chat._id.toString()
          });
          chat.type = 'admin_support';
          if (!chat.relatedEntity) {
            chat.relatedEntity = { type: 'support', refId: null };
          }
          await chat.save();
          logger.info('✅ [sendMessage] Converted chat to admin_support');
        }
      }
    } else {
      // Regular user chat - find by participants AND type (exclude connect_page chats)
      chat = await Chat.findOne({
        participants: { $all: [userIdObj, otherUserIdObj] },
        type: { $in: DIRECT_CHAT_TYPES }
      });
    }
    
    logger.info('🔍 [sendMessage] Query result', {
      found: !!chat,
      chatId: chat?._id?.toString(),
      chatType: chat?.type,
      messageCount: chat?.messages?.length || 0,
      isOfficialParticipant
    });
    
    if (!chat) {
      logger.info('📝 [sendMessage] Creating new chat', { isOfficialParticipant });
      // If messaging TO/FROM Taatom Official, create admin_support chat
      if (isOfficialParticipant) {
        try {
          const { getOrCreateSupportConversation } = require('../services/adminSupportChatService');
          const actualUserId = userIdStr === officialId ? otherUserIdStr : userIdStr;
          logger.info('📝 [sendMessage] Creating admin_support conversation', {
            actualUserId,
            userIdStr,
            otherUserIdStr,
            officialId
          });
          
          const convo = await getOrCreateSupportConversation({
            userId: actualUserId,
            reason: 'support',
            refId: null
          });
          
          if (!convo || !convo._id) {
            logger.error('❌ [sendMessage] getOrCreateSupportConversation returned invalid result:', convo);
            return sendError(res, 'SRV_6001', 'Failed to create support conversation');
          }
          
          chat = await Chat.findById(convo._id);
          
          if (!chat) {
            logger.error('❌ [sendMessage] Chat not found after creation:', convo._id);
            return sendError(res, 'SRV_6001', 'Chat not found after creation');
          }
          
          logger.info('✅ [sendMessage] Created admin_support chat', {
            chatId: chat._id.toString(),
            type: chat.type
          });
        } catch (error) {
          logger.error('❌ [sendMessage] Error creating admin_support conversation:', error);
          logger.error('❌ [sendMessage] Error stack:', error.stack);
          return sendError(res, 'SRV_6001', `Failed to create support conversation: ${error.message}`);
        }
      } else {
        // Regular user chat
        logger.info('📝 [sendMessage] Creating user_chat');
        chat = await findOrCreateUserChat(userIdObj, otherUserIdObj);
        logger.info('✅ [sendMessage] Created user_chat', {
          chatId: chat._id.toString()
        });
      }
    } else {
      logger.info('✅ [sendMessage] Found existing chat', {
        chatId: chat._id.toString(),
        type: chat.type,
        messageCount: chat.messages.length
      });
    }
    
    // Permission check: Users cannot send messages to admin_support chats if they're not the user
    const participantIds = chat.participants.map(p => p.toString());
    logger.info('🔍 [sendMessage] Permission check', {
      chatType: chat.type,
      participantIds,
      userIdStr: userId.toString(),
      isParticipant: participantIds.includes(userId.toString())
    });
    
    if (chat.type === 'admin_support' && !participantIds.includes(userId.toString())) {
      logger.warn('❌ [sendMessage] User not in participants list');
      return sendError(res, 'AUTH_1006', 'Not allowed to send messages to this conversation');
    }
    
    logger.info('📝 [sendMessage] Creating message', {
      sender: userId.toString(),
      textLength: (text || '').length,
      attachmentCount: attachments?.length || 0,
      chatId: chat._id.toString()
    });

    const clientMessageId = readClientRequestId(req);
    if (clientMessageId) {
      const existingMsg = (chat.messages || []).find(
        (m) => String(m.clientMessageId || '') === clientMessageId
      );
      if (existingMsg) {
        return sendSuccess(res, 200, 'Message already sent', {
          message: existingMsg,
          chatId: chat._id,
          idempotent: true,
        });
      }
    }
    const message = { sender: userId, text: text || '', timestamp: new Date() };
    if (attachments && attachments.length > 0) {
      message.attachments = attachments;
    }
    if (clientMessageId) message.clientMessageId = clientMessageId;
    chat.messages.push(message);
    
    // Update conversation status for admin_support chats
    if (chat.type === 'admin_support' && chat.status !== 'resolved') {
      // When user replies, set status to 'open'
      chat.status = 'open';
      logger.info('🔄 [sendMessage] Updated admin_support status to open');
    }
    
    logger.info('💾 [sendMessage] Saving chat', {
      chatId: chat._id.toString(),
      messageCount: chat.messages.length
    });
    
    await chat.save();
    
    logger.info('✅ [sendMessage] Chat saved successfully', {
      chatId: chat._id.toString(),
      messageCount: chat.messages.length
    });

    // CRITICAL: Get the saved message with _id from the database
    // After save(), MongoDB assigns _id to subdocuments, but we need to get it from the saved document
    logger.info('🔍 [sendMessage] Fetching saved chat to get message _id', {
      chatId: chat._id.toString()
    });
    
    const savedChat = await Chat.findById(chat._id);
    let savedMessage = savedChat.messages[savedChat.messages.length - 1]; // Get the last message (the one we just added)
    
    logger.info('📨 [sendMessage] Saved message details', {
      hasMessage: !!savedMessage,
      messageId: savedMessage?._id?.toString(),
      sender: savedMessage?.sender?.toString(),
      textLength: savedMessage?.text?.length,
      totalMessages: savedChat.messages.length
    });
    
    // Ensure message has _id - if not, create one manually (fallback)
    if (!savedMessage || !savedMessage._id) {
      logger.warn('⚠️ [sendMessage] Message _id not found after save, creating fallback ID');
      // Fallback: use the message we created and add a temporary ID
      const mongoose = require('mongoose');
      savedMessage = { ...message, _id: new mongoose.Types.ObjectId() };
    }

    // Emit real-time socket events for immediate updates
    try {
      logger.info('📡 [sendMessage] Attempting to emit socket events', {
        chatId: chat._id.toString(),
        chatType: chat.type
      });
      
      const io = getSocketInstance();
      logger.info('📡 [sendMessage] Socket instance check', {
        hasIo: !!io,
        hasNamespace: !!(io && io.of('/app'))
      });
      
      if (io && io.of('/app')) {
        const nsp = io.of('/app');
        logger.info('📡 [sendMessage] Socket namespace available');
        
        // CRITICAL: Convert chat._id to string for consistent comparison on frontend
        const chatIdStr = chat._id.toString();
        
        // CRITICAL: Ensure message has all required fields including _id
        const messageToEmit = {
          _id: savedMessage._id.toString(),
          sender: savedMessage.sender.toString(),
          text: savedMessage.text || '',
          attachments: savedMessage.attachments || [],
          timestamp: savedMessage.timestamp,
          seen: savedMessage.seen || false,
          status: savedMessage.status || 'sent',
          deliveredAt: savedMessage.deliveredAt || null,
          readAt: savedMessage.readAt || null
        };
        
        // Emit to recipient (all devices)
        logger.info('📡 [sendMessage] Emitting message:new to recipient', {
          recipient: otherUserId.toString(),
          chatId: chatIdStr,
          messageId: messageToEmit._id,
          room: `user:${otherUserId}`
        });
        nsp.to(`user:${otherUserId}`).emit('message:new', { chatId: chatIdStr, message: messageToEmit });
        
        // Emit ack to sender (all devices)
        logger.info('📡 [sendMessage] Emitting message:sent to sender', {
          sender: userId.toString(),
          chatId: chatIdStr,
          messageId: messageToEmit._id,
          room: `user:${userId}`
        });
        nsp.to(`user:${userId}`).emit('message:sent', { chatId: chatIdStr, message: messageToEmit });
        
        // Emit chat list update to both users
        const lastMessagePreview = messageToEmit.text || (messageToEmit.attachments.length > 0 ? `📎 ${messageToEmit.attachments[0].type === 'image' ? 'Photo' : messageToEmit.attachments[0].type === 'video' ? 'Video' : 'Attachment'}` : '');
        logger.info('📡 [sendMessage] Emitting chat:update to both users', {
          recipient: otherUserId.toString(),
          sender: userId.toString(),
          chatId: chatIdStr,
          lastMessage: lastMessagePreview.substring(0, 50)
        });
        nsp.to(`user:${otherUserId}`).emit('chat:update', { chatId: chatIdStr, lastMessage: lastMessagePreview, timestamp: messageToEmit.timestamp });
        nsp.to(`user:${userId}`).emit('chat:update', { chatId: chatIdStr, lastMessage: lastMessagePreview, timestamp: messageToEmit.timestamp });
        
        // For admin_support conversations, also emit to admin rooms
        if (chat.type === 'admin_support') {
          logger.info('📡 [sendMessage] Emitting admin_support events', {
            chatId: chatIdStr,
            userId: userId.toString(),
            otherUserId: otherUserId.toString()
          });
          // Emit to admin support room for real-time updates in admin panel
          nsp.to('admin_support').emit('admin_support:message:new', { 
            chatId: chatIdStr, 
            message: messageToEmit,
            userId: userId.toString(),
            otherUserId: otherUserId.toString()
          });
          nsp.to('admin_support').emit('admin_support:chat:update', {
            chatId: chatIdStr,
            lastMessage: lastMessagePreview,
            timestamp: messageToEmit.timestamp,
            userId: userId.toString()
          });
          logger.info('✅ [sendMessage] Emitted admin_support socket events', { chatId: chatIdStr });
        }
        
        logger.info('✅ [sendMessage] All socket events emitted successfully', {
          messageId: messageToEmit._id,
          sender: userId.toString(),
          recipient: otherUserId.toString(),
          chatId: chatIdStr,
          chatType: chat.type
        });
      } else {
        logger.debug('Socket not available, skipping real-time events');
      }
    } catch (socketError) {
      logger.error('Error emitting socket events:', socketError);
      // Don't fail the request if socket fails
    }

    // Send push notification to recipient
    try {
      const recipient = await User.findById(otherUserId).select('mutedChats').lean();
      if (recipient && !isChatMuted(recipient, chat._id)) {
        sendNotificationToUser({
          userId: otherUserId.toString(),
          title: req.user.fullName || 'New Message',
          body: messagePushPreview(text, attachments),
          data: {
            type: 'message',
            chatWith: userId.toString(),
            chatId: chat._id.toString(),
            entityId: chat._id.toString(),
            senderId: userId.toString(),
          },
        }).catch((err) => logger.error('Failed to send push notification:', err));
      } else {
        logger.debug('Push notification skipped: recipient missing or chat muted');
      }
    } catch (err) {
      logger.error('Failed to send push notification:', err);
    }

    return sendSuccess(res, 200, 'Message sent successfully', { message: savedMessage });
  } catch (error) {
    logger.error('Error in sendMessage:', error);
    return sendError(res, 'SRV_6001', 'Failed to send message');
  }
};

// Mark a message as seen
exports.markMessageSeen = async (chatId, messageId, userId) => {
  logger.debug('[markMessageSeen] called with:', { chatId, messageId, userId });
  if (!chatId || !messageId || !userId) return;
  try {
    const chat = await Chat.findById(chatId);
    if (!chat) {
      logger.debug('[markMessageSeen] chat not found');
      return;
    }
    // Only allow if user is a participant
    const participantIds = chat.participants.map(id => id.toString());
    if (!participantIds.includes(userId.toString())) {
      logger.debug('[markMessageSeen] user not a participant');
      return;
    }
    const msg = chat.messages.id(messageId);
    if (!msg) {
      logger.debug('[markMessageSeen] message not found');
      return;
    }

    // For group chats (connect_page): use seenBy array
    if (chat.type === 'connect_page') {
      if (!Array.isArray(msg.seenBy)) msg.seenBy = [];
      const alreadySeen = msg.seenBy.some(id => id.toString() === userId.toString());
      if (!alreadySeen) {
        msg.seenBy.push(userId);
        // Mark boolean seen as true when ALL other participants have seen it
        const otherParticipants = participantIds.filter(id => id !== msg.sender.toString());
        const allSeen = otherParticipants.every(pId => msg.seenBy.some(sId => sId.toString() === pId));
        if (allSeen) {
          msg.seen = true;
          msg.status = 'read';
          msg.readAt = msg.readAt || new Date();
        }
        await chat.save();
        logger.debug('[markMessageSeen] group message seenBy updated:', { messageId, seenByCount: msg.seenBy.length, allSeen });
      } else {
        logger.debug('[markMessageSeen] user already in seenBy');
      }
      return;
    }

    // For 1:1 chats: use boolean seen (existing behavior)
    if (!msg.seen || msg.status !== 'read') {
      msg.seen = true;
      msg.status = 'read';
      msg.readAt = msg.readAt || new Date();
      if (msg.status === 'read' && !msg.deliveredAt) {
        msg.deliveredAt = msg.readAt;
      }
      await chat.save();
      logger.debug('[markMessageSeen] message marked as seen:', { messageId });
    } else {
      logger.debug('[markMessageSeen] message already seen');
    }
  } catch (error) {
    logger.error('Error in markMessageSeen:', error);
  }
};

// Mark all messages from the other user as seen
exports.markAllMessagesSeen = async (req, res) => {
  const userId = req.user._id;
  const { otherUserId } = req.params;
  const chat = await Chat.findOne({ participants: { $all: [userId, otherUserId] }, type: { $in: DIRECT_CHAT_TYPES } });
  if (!chat) return sendSuccess(res, 200, 'No chat found', { message: 'No messages to mark' });
  const seenMessageIds = [];
  const now = new Date();
  chat.messages.forEach(msg => {
    if (msg.sender.toString() === otherUserId.toString() && (!msg.seen || msg.status !== 'read')) {
      msg.seen = true;
      msg.status = 'read';
      msg.readAt = msg.readAt || now;
      if (!msg.deliveredAt) msg.deliveredAt = msg.readAt;
      seenMessageIds.push(msg._id.toString());
    }
  });
  if (seenMessageIds.length > 0) {
    await chat.save();
    // Notify the sender via socket so their read receipts update in real-time
    const io = getSocketInstance();
    const nsp = io && io.of('/app');
    if (nsp) {
      const fromId = userId.toString();
      nsp.to(`user:${otherUserId}`).emit('seen', { from: fromId, messageIds: seenMessageIds });
      nsp.to(`user:${otherUserId}`).emit('message:status_changed', {
        chatId: chat._id.toString(),
        messageIds: seenMessageIds,
        status: 'read'
      });
      nsp.to(`user:${otherUserId}`).emit('chat:seen', {
        chatId: chat._id.toString(),
        userId: fromId
      });
    }
  }
  return sendSuccess(res, 200, 'Messages marked as seen');
};

/**
 * Mark all messages as seen in a group/room chat
 * POST /api/v1/chat/room/:chatId/mark-all-seen
 */
exports.markAllMessagesSeenInRoom = async (req, res) => {
  const userId = req.user._id;
  const { chatId } = req.params;

  try {
    if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
      return sendError(res, 'VAL_2001', 'Invalid chat ID');
    }

    const chat = await Chat.findById(chatId);
    if (!chat) {
      return sendSuccess(res, 200, 'No chat found', { message: 'No messages to mark' });
    }

    // Verify user is a participant
    const participantIds = chat.participants.map(p => p.toString());
    if (!participantIds.includes(userId.toString())) {
      return sendError(res, 'AUTH_1006', 'You are not a participant of this chat');
    }

    const seenMessageIds = [];
    const userIdStr = userId.toString();

    chat.messages.forEach(msg => {
      // Skip own messages
      if (msg.sender.toString() === userIdStr) return;

      // Initialize seenBy if needed
      if (!Array.isArray(msg.seenBy)) msg.seenBy = [];

      // Add user to seenBy if not already there
      const alreadySeen = msg.seenBy.some(id => id.toString() === userIdStr);
      if (!alreadySeen) {
        msg.seenBy.push(userId);
        seenMessageIds.push(msg._id.toString());

        // Check if ALL other participants have now seen it
        const otherParticipants = participantIds.filter(id => id !== msg.sender.toString());
        const allSeen = otherParticipants.every(pId =>
          msg.seenBy.some(sId => sId.toString() === pId)
        );
        if (allSeen) {
          msg.seen = true;
          msg.status = 'read';
          msg.readAt = msg.readAt || new Date();
        }
      }
    });

    if (seenMessageIds.length > 0) {
      await chat.save();

      // Notify all other participants via socket so their read receipts update
      try {
        const io = getSocketInstance();
        if (io && io.of('/app')) {
          const nsp = io.of('/app');
          const chatIdStr = chat._id.toString();

          for (const messageId of seenMessageIds) {
            // Build current seenBy for this message
            const msg = chat.messages.find(m => m._id.toString() === messageId);
            const seenBy = msg ? (msg.seenBy || []).map(id => id.toString()) : [userIdStr];

            for (const pId of participantIds) {
              if (pId !== userIdStr) {
                nsp.to(`user:${pId}`).emit('seen', {
                  from: userIdStr,
                  messageId,
                  chatId: chatIdStr,
                  seenBy
                });
              }
            }
          }
        }
      } catch (socketError) {
        logger.error('[markAllMessagesSeenInRoom] Socket error:', socketError);
      }
    }

    return sendSuccess(res, 200, 'Messages marked as seen', { markedCount: seenMessageIds.length });
  } catch (error) {
    logger.error('Error in markAllMessagesSeenInRoom:', error);
    return sendError(res, 'SRV_6001', 'Failed to mark messages as seen');
  }
};

// Clear all messages in a chat
exports.clearChat = async (req, res) => {
  try {
    const userId = req.user._id;
    const { otherUserId } = req.params;
    
    if (!otherUserId || !mongoose.Types.ObjectId.isValid(otherUserId)) {
      return sendError(res, 'VAL_2001', 'Invalid user');
    }
    
    const chat = await Chat.findOne({ participants: { $all: [userId, otherUserId] }, type: { $in: DIRECT_CHAT_TYPES } });
    if (!chat) {
      return sendError(res, 'RES_3001', 'Chat not found');
    }

    // Clear all messages
    chat.messages = [];
    await chat.save();
    
    // Emit socket event to update chat list
    try {
      const io = getSocketInstance();
      if (io && io.of('/app')) {
        const nsp = io.of('/app');
        nsp.to(`user:${userId}`).emit('chat:cleared', { chatId: chat._id });
        nsp.to(`user:${otherUserId}`).emit('chat:cleared', { chatId: chat._id });
      }
    } catch (socketError) {
      logger.error('Error emitting socket events:', socketError);
    }
    
    return sendSuccess(res, 200, 'Chat cleared successfully');
  } catch (error) {
    logger.error('Error clearing chat:', error);
    return sendError(res, 'SRV_6001', 'Failed to clear chat');
  }
};

/**
 * Delete a chat entirely by its ID.
 * DELETE /chat/room/:chatId
 * Only participants can delete. Removes the chat document from the database.
 */
exports.deleteChatById = async (req, res) => {
  try {
    const userId = req.user._id;
    const { chatId } = req.params;

    if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
      return sendError(res, 'VAL_2001', 'Invalid chat ID');
    }

    const chat = await Chat.findById(chatId);
    if (!chat) {
      return sendError(res, 'RES_3001', 'Chat not found');
    }

    // Verify user is a participant
    const isParticipant = chat.participants.some(
      p => p.toString() === userId.toString()
    );
    if (!isParticipant) {
      return sendError(res, 'AUTH_1006', 'You are not a participant of this chat');
    }

    await Chat.findByIdAndDelete(chatId);
    logger.info('[deleteChatById] Chat deleted:', chatId, 'by user:', userId.toString());

    return sendSuccess(res, 200, 'Chat deleted successfully');
  } catch (error) {
    logger.error('Error deleting chat:', error);
    return sendError(res, 'SRV_6001', 'Failed to delete chat');
  }
};

// Mute or unmute chat notifications
exports.toggleMuteChat = async (req, res) => {
  try {
    const userId = req.user._id;
    const { otherUserId } = req.params;
    
    if (!otherUserId || !mongoose.Types.ObjectId.isValid(otherUserId)) {
      return sendError(res, 'VAL_2001', 'Invalid user');
    }
    
    const chat = await Chat.findOne({ participants: { $all: [userId, otherUserId] }, type: { $in: DIRECT_CHAT_TYPES } });
    if (!chat) {
      return sendError(res, 'RES_3001', 'Chat not found');
    }

    const user = await User.findById(userId);
    const muteIndex = user.mutedChats.findIndex(
      m => m.chatId.toString() === chat._id.toString()
    );
    
    if (muteIndex >= 0) {
      // Unmute
      user.mutedChats.splice(muteIndex, 1);
      await user.save();
      return sendSuccess(res, 200, 'Chat unmuted successfully', { muted: false });
    } else {
      // Mute
      user.mutedChats.push({ chatId: chat._id, mutedAt: new Date() });
      await user.save();
      return sendSuccess(res, 200, 'Chat muted successfully', { muted: true });
    }
  } catch (error) {
    logger.error('Error toggling mute:', error);
    return sendError(res, 'SRV_6001', 'Failed to toggle mute');
  }
};

// Get mute status for a chat
exports.getMuteStatus = async (req, res) => {
  try {
    const userId = req.user._id;
    const { otherUserId } = req.params;
    
    if (!otherUserId || !mongoose.Types.ObjectId.isValid(otherUserId)) {
      return sendError(res, 'VAL_2001', 'Invalid user');
    }
    
    const chat = await Chat.findOne({ participants: { $all: [userId, otherUserId] }, type: { $in: DIRECT_CHAT_TYPES } });
    if (!chat) {
      // No 1:1 chat exists yet — default to not muted
      return sendSuccess(res, 200, 'Mute status fetched successfully', { muted: false });
    }

    const user = await User.findById(userId);
    const isMuted = user.mutedChats.some(
      m => m.chatId.toString() === chat._id.toString()
    );

    return sendSuccess(res, 200, 'Mute status fetched successfully', { muted: isMuted });
  } catch (error) {
    logger.error('Error getting mute status:', error);
    return sendError(res, 'SRV_6001', 'Failed to get mute status');
  }
};

// Mute or unmute a group/room chat (connect page / community)
exports.toggleMuteRoom = async (req, res) => {
  try {
    const userId = req.user._id;
    const { chatId } = req.params;

    if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
      return sendError(res, 'VAL_2001', 'Invalid chat ID');
    }

    const chat = await Chat.findById(chatId).select('_id participants type').lean();
    if (!chat) {
      return sendError(res, 'RES_3001', 'Chat not found');
    }

    const isParticipant = (chat.participants || []).some(
      (p) => (p._id || p).toString() === userId.toString()
    );
    if (!isParticipant) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'You are not a participant of this chat');
    }

    const user = await User.findById(userId);
    if (!user) {
      return sendError(res, 'RES_3001', 'User not found');
    }

    const muteIndex = (user.mutedChats || []).findIndex(
      (m) => m.chatId && m.chatId.toString() === chat._id.toString()
    );

    if (muteIndex >= 0) {
      user.mutedChats.splice(muteIndex, 1);
      await user.save();
      return sendSuccess(res, 200, 'Chat unmuted successfully', { muted: false });
    }

    user.mutedChats.push({ chatId: chat._id, mutedAt: new Date() });
    await user.save();
    return sendSuccess(res, 200, 'Chat muted successfully', { muted: true });
  } catch (error) {
    logger.error('Error toggling room mute:', error);
    return sendError(res, 'SRV_6001', 'Failed to toggle mute');
  }
};

// Get mute status for a group/room chat
exports.getRoomMuteStatus = async (req, res) => {
  try {
    const userId = req.user._id;
    const { chatId } = req.params;

    if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
      return sendError(res, 'VAL_2001', 'Invalid chat ID');
    }

    const user = await User.findById(userId).select('mutedChats').lean();
    const isMuted = !!(user?.mutedChats || []).some(
      (m) => m.chatId && m.chatId.toString() === chatId.toString()
    );

    return sendSuccess(res, 200, 'Mute status fetched successfully', { muted: isMuted });
  } catch (error) {
    logger.error('Error getting room mute status:', error);
    return sendError(res, 'SRV_6001', 'Failed to get mute status');
  }
};

/**
 * Upload media/files for chat attachments
 * POST /api/v1/chat/upload
 * Accepts multipart form data with up to 5 files
 * Returns array of attachment metadata objects ready to include in a message
 */
exports.uploadChatMedia = async (req, res) => {
  const userId = req.user._id;

  try {
    if (!req.files || req.files.length === 0) {
      return sendError(res, 'VAL_2001', 'No files provided');
    }

    // Parse optional metadata sent alongside files (duration, width, height)
    let fileMetadata = [];
    try {
      if (req.body && req.body.metadata) {
        fileMetadata = JSON.parse(req.body.metadata);
      }
    } catch (e) {
      logger.warn('[uploadChatMedia] Failed to parse metadata:', e.message);
    }

    logger.info('[uploadChatMedia] Uploading files', {
      userId: userId.toString(),
      fileCount: req.files.length,
      hasMetadata: fileMetadata.length > 0
    });

    const attachments = [];

    for (let i = 0; i < req.files.length; i++) {
      const file = req.files[i];
      const meta = fileMetadata[i] || {};
      const extension = file.originalname.split('.').pop() || 'bin';
      const storageKey = buildMediaKey({
        type: 'chat',
        userId: userId.toString(),
        filename: file.originalname,
        extension
      });

      // Upload to storage
      const { key } = await uploadObject(file.buffer, storageKey, file.mimetype);

      // Generate a download URL (7 day expiry for chat media)
      const url = await getDownloadUrl(key, 604800);

      // Determine attachment type from mimetype
      let attachmentType = 'file';
      if (file.mimetype.startsWith('image/')) {
        attachmentType = 'image';
      } else if (file.mimetype.startsWith('video/')) {
        attachmentType = 'video';
      }

      const attachment = {
        type: attachmentType,
        url,
        storageKey: key,
        fileName: file.originalname,
        fileSize: file.size,
        mimeType: file.mimetype,
        // Include media metadata from frontend (duration, dimensions)
        ...(meta.duration != null && { duration: Number(meta.duration) }),
        ...(meta.width != null && { width: Number(meta.width) }),
        ...(meta.height != null && { height: Number(meta.height) }),
      };

      attachments.push(attachment);

      logger.info('[uploadChatMedia] File uploaded', {
        type: attachmentType,
        fileName: file.originalname,
        size: file.size,
        key,
        duration: meta.duration,
        width: meta.width,
        height: meta.height
      });
    }

    return sendSuccess(res, 200, 'Files uploaded successfully', { attachments });
  } catch (error) {
    logger.error('Error in uploadChatMedia:', error);
    return sendError(res, 'SRV_6001', 'Failed to upload files');
  }
};

/**
 * Share/forward a post to a chat
 * POST /api/v1/chat/share-post
 * Body: { postId, otherUserId (for 1:1) OR chatId (for group) }
 */
exports.sharePost = async (req, res) => {
  const userId = req.user._id;
  const { postId, otherUserId, chatId } = req.body;

  try {
    if (!postId || !mongoose.Types.ObjectId.isValid(postId)) {
      return sendError(res, 'VAL_2001', 'Invalid post ID');
    }

    if (!otherUserId && !chatId) {
      return sendError(res, 'VAL_2001', 'Must provide either otherUserId or chatId');
    }

    // Fetch the post
    const post = await Post.findById(postId)
      .populate('user', 'fullName profilePic profilePicStorageKey')
      .lean();

    if (!post) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Post not found');
    }

    // Build post preview for attachment
    const authorProfilePic = post.user ? (await resolveProfilePic(post.user) || '') : '';

    // Get first image URL from post media — prefer YouTube thumb for Watch posts
    let postImageUrl = '';
    if (post.type === 'long_video') {
      postImageUrl = post.thumbnailUrl || post.imageUrl || '';
    } else if (post.media && post.media.length > 0) {
      const firstMedia = post.media[0];
      if (firstMedia.storageKey) {
        postImageUrl = await generateSignedUrl(firstMedia.storageKey, 'IMAGE') || '';
      } else if (firstMedia.url) {
        postImageUrl = firstMedia.url;
      }
    }
    if (!postImageUrl) {
      postImageUrl = post.thumbnailUrl || post.imageUrl || '';
    }

    const attachment = {
      type: 'post',
      postId: post._id,
      postPreview: {
        caption: (post.caption || '').substring(0, 150),
        imageUrl: postImageUrl,
        authorName: post.user?.fullName || 'Unknown',
        authorProfilePic,
        contentType: post.type || 'photo',
      }
    };

    const message = {
      sender: userId,
      text: '',
      attachments: [attachment],
      timestamp: new Date()
    };

    let chat;

    if (chatId) {
      // Group chat
      if (!mongoose.Types.ObjectId.isValid(chatId)) {
        return sendError(res, 'VAL_2001', 'Invalid chat ID');
      }
      chat = await Chat.findById(chatId);
      if (!chat) {
        return sendError(res, 'RESOURCE_NOT_FOUND', 'Chat not found');
      }
      const participantIds = chat.participants.map(p => p.toString());
      if (!participantIds.includes(userId.toString())) {
        return sendError(res, 'AUTH_1006', 'You are not a participant of this chat');
      }
    } else {
      // 1:1 chat
      if (!mongoose.Types.ObjectId.isValid(otherUserId)) {
        return sendError(res, 'VAL_2001', 'Invalid user ID');
      }

      const userIdObj = new mongoose.Types.ObjectId(userId);
      const otherUserIdObj = new mongoose.Types.ObjectId(otherUserId);

      chat = await Chat.findOne({
        participants: { $all: [userIdObj, otherUserIdObj] },
        type: { $in: DIRECT_CHAT_TYPES }
      });

      if (!chat) {
        chat = await Chat.create({
          type: 'user_chat',
          participants: [userIdObj, otherUserIdObj],
          messages: []
        });
      }
    }

    chat.messages.push(message);
    await chat.save();

    // Get saved message with _id
    const savedChat = await Chat.findById(chat._id);
    const savedMessage = savedChat.messages[savedChat.messages.length - 1];

    const chatIdStr = chat._id.toString();

    // Emit socket events
    try {
      const io = getSocketInstance();
      if (io && io.of('/app')) {
        const nsp = io.of('/app');
        const messageToEmit = {
          _id: savedMessage._id.toString(),
          sender: savedMessage.sender.toString(),
          text: savedMessage.text || '',
          attachments: savedMessage.attachments || [],
          timestamp: savedMessage.timestamp,
          seen: savedMessage.seen || false
        };

        if (chatId) {
          // Group chat - emit to all participants
          const participantIds = chat.participants.map(p => p.toString());
          for (const participantId of participantIds) {
            if (participantId === userId.toString()) {
              nsp.to(`user:${participantId}`).emit('message:sent', { chatId: chatIdStr, message: messageToEmit });
            } else {
              nsp.to(`user:${participantId}`).emit('message:new', { chatId: chatIdStr, message: messageToEmit });
            }
            nsp.to(`user:${participantId}`).emit('chat:update', { chatId: chatIdStr, lastMessage: '📷 Shared a post', timestamp: messageToEmit.timestamp });
          }
        } else {
          // 1:1 chat
          nsp.to(`user:${otherUserId}`).emit('message:new', { chatId: chatIdStr, message: messageToEmit });
          nsp.to(`user:${userId}`).emit('message:sent', { chatId: chatIdStr, message: messageToEmit });
          nsp.to(`user:${otherUserId}`).emit('chat:update', { chatId: chatIdStr, lastMessage: '📷 Shared a post', timestamp: messageToEmit.timestamp });
          nsp.to(`user:${userId}`).emit('chat:update', { chatId: chatIdStr, lastMessage: '📷 Shared a post', timestamp: messageToEmit.timestamp });
        }
      }
    } catch (socketError) {
      logger.error('[sharePost] Socket error:', socketError);
    }

    return sendSuccess(res, 201, 'Post shared successfully', { message: savedMessage });
  } catch (error) {
    logger.error('Error in sharePost:', error);
    return sendError(res, 'SRV_6001', 'Failed to share post');
  }
};

/**
 * Edit message text
 * PATCH /api/v1/chat/:chatId/messages/:messageId
 */
exports.editMessage = async (req, res) => {
  try {
    const userId = req.user._id.toString();
    const { chatId, messageId } = req.params;
    const { text } = req.body;

    if (!text || typeof text !== 'string' || !text.trim()) {
      return sendError(res, 'VAL_2001', 'Message text is required');
    }

    const chat = await Chat.findOne({
      _id: chatId,
      participants: req.user._id
    });

    if (!chat) {
      return sendError(res, 'RES_4004', 'Chat not found or access denied');
    }

    const message = chat.messages.id(messageId);
    if (!message) {
      return sendError(res, 'RES_4004', 'Message not found');
    }

    if (message.sender.toString() !== userId) {
      return sendError(res, 'AUTH_1006', 'You can only edit your own messages');
    }

    if (message.isDeleted) {
      return sendError(res, 'VAL_2001', 'Cannot edit a deleted message');
    }

    message.text = text.trim();
    message.isEdited = true;
    message.editedAt = new Date();

    await chat.save();

    const nsp = global.socketIO?.of?.('/app');
    if (nsp) {
      chat.participants.forEach(pId => {
        nsp.to(`user:${pId.toString()}`).emit('chat:message_edited', {
          chatId: chat._id.toString(),
          messageId: message._id.toString(),
          text: message.text,
          isEdited: true,
          editedAt: message.editedAt
        });
      });
    }

    return sendSuccess(res, 200, 'Message edited successfully', {
      message: {
        _id: message._id.toString(),
        text: message.text,
        isEdited: true,
        editedAt: message.editedAt
      }
    });
  } catch (error) {
    logger.error('Error in editMessage:', error);
    return sendError(res, 'SRV_6001', 'Failed to edit message');
  }
};

/**
 * Delete a message (soft delete)
 * DELETE /api/v1/chat/:chatId/messages/:messageId
 */
exports.deleteMessage = async (req, res) => {
  try {
    const userId = req.user._id.toString();
    const { chatId, messageId } = req.params;

    const chat = await Chat.findOne({
      _id: chatId,
      participants: req.user._id
    });

    if (!chat) {
      return sendError(res, 'RES_4004', 'Chat not found or access denied');
    }

    const message = chat.messages.id(messageId);
    if (!message) {
      return sendError(res, 'RES_4004', 'Message not found');
    }

    if (message.sender.toString() !== userId) {
      return sendError(res, 'AUTH_1006', 'You can only delete your own messages');
    }

    message.isDeleted = true;
    message.deletedAt = new Date();
    message.text = '';
    message.attachments = [];

    await chat.save();

    const nsp = global.socketIO?.of?.('/app');
    if (nsp) {
      chat.participants.forEach(pId => {
        nsp.to(`user:${pId.toString()}`).emit('chat:message_deleted', {
          chatId: chat._id.toString(),
          messageId: message._id.toString(),
          isDeleted: true,
          deletedAt: message.deletedAt
        });
      });
    }

    return sendSuccess(res, 200, 'Message deleted successfully', {
      messageId: message._id.toString(),
      isDeleted: true
    });
  } catch (error) {
    logger.error('Error in deleteMessage:', error);
    return sendError(res, 'SRV_6001', 'Failed to delete message');
  }
};

/**
 * Mark message as delivered
 * POST /api/v1/chat/:chatId/messages/:messageId/delivered
 */
exports.markMessageDelivered = async (req, res) => {
  try {
    const userId = req.user._id.toString();
    const { chatId, messageId } = req.params;

    const chat = await Chat.findOne({
      _id: chatId,
      participants: req.user._id
    });

    if (!chat) {
      return sendError(res, 'RES_4004', 'Chat not found');
    }

    const message = chat.messages.id(messageId);
    if (!message) {
      return sendError(res, 'RES_4004', 'Message not found');
    }

    if (message.sender.toString() !== userId && message.status === 'sent') {
      message.status = 'delivered';
      message.deliveredAt = new Date();
      await chat.save();

      const nsp = global.socketIO?.of?.('/app');
      if (nsp) {
        nsp.to(`user:${message.sender.toString()}`).emit('message:status_changed', {
          chatId: chat._id.toString(),
          messageIds: [message._id.toString()],
          status: 'delivered'
        });
      }
    }

    return sendSuccess(res, 200, 'Message marked as delivered');
  } catch (error) {
    logger.error('Error in markMessageDelivered:', error);
    return sendError(res, 'SRV_6001', 'Failed to mark delivered');
  }
};

// ─────────────────────────────────────────────
// Connect group admins (WhatsApp-style)
// ─────────────────────────────────────────────

const loadConnectGroupChat = async (chatId, userId) => {
  const {
    ensureOwnerAdmin,
    findAdminEntry,
    resolveGroupRole,
  } = require('../utils/connectGroupAdmins');
  const ConnectPage = require('../models/ConnectPage');
  const { isCommunityChatType, canManageCommunity, ownerIdOf, resolveCommunityRole } = require('../utils/communityRoles');

  const chat = await Chat.findById(chatId);
  if (!chat) {
    return { error: ['RESOURCE_NOT_FOUND', 'Group chat not found'] };
  }

  const isLegacyConnectGroup = chat.type === 'connect_page';
  const isCommunityRoom = isCommunityChatType(chat.type);
  if (!isLegacyConnectGroup && !isCommunityRoom) {
    return { error: ['RESOURCE_NOT_FOUND', 'Group chat not found'] };
  }

  const page = await ConnectPage.findById(chat.connectPageId)
    .select('userId name communityRoles')
    .lean();
  if (!page) {
    return { error: ['RESOURCE_NOT_FOUND', 'Connect page not found'] };
  }

  const ownerId = ownerIdOf(page) || page.userId?._id || page.userId;
  const isPageOwner = !!(ownerId && ownerId.toString() === userId.toString());
  let isParticipant = (chat.participants || []).some(
    (p) => p && p.toString() === userId.toString()
  );
  // Page owner must always be able to manage admins even if participants drifted
  if (!isParticipant && isPageOwner) {
    chat.participants = [...(chat.participants || []), userId];
    chat.markModified('participants');
    isParticipant = true;
    await chat.save();
  }
  if (!isParticipant) {
    return { error: ['BUSINESS_INSUFFICIENT_PERMISSIONS', 'You are not a participant of this chat'] };
  }

  if (isLegacyConnectGroup) {
    if (!Array.isArray(chat.admins)) chat.admins = [];
    if (ensureOwnerAdmin(chat, ownerId)) {
      await chat.save();
    }
  }

  const staffRole = resolveCommunityRole(page, userId);
  const myRole = isPageOwner
    ? 'owner'
    : isLegacyConnectGroup
      ? resolveGroupRole(chat.admins, userId)
      : canManageCommunity(page, userId) || staffRole === 'admin'
        ? 'admin'
        : 'member';

  return {
    chat,
    page,
    myRole,
    findAdminEntry,
    isCommunityRoom,
  };
};

const appendSystemMessage = async (chat, actorId, text) => {
  chat.messages.push({
    sender: actorId,
    text,
    timestamp: new Date(),
    status: 'sent',
    seen: false,
    isSystem: true,
  });
  chat.markModified('messages');
};

/** Push the latest system line to all participants so open threads update live. */
const emitLastSystemMessage = (chat) => {
  try {
    const last = chat.messages?.[chat.messages.length - 1];
    if (!last || !last.isSystem) return;
    const io = getSocketInstance();
    if (!io || !io.of) return;
    const nsp = io.of('/app');
    const chatIdStr = chat._id.toString();
    const senderId = (last.sender?._id || last.sender)?.toString?.() || String(last.sender || '');
    const messageToEmit = {
      _id: last._id ? last._id.toString() : null,
      sender: senderId,
      text: last.text || '',
      timestamp: last.timestamp || new Date(),
      seen: false,
      status: 'sent',
      isSystem: true,
      seenBy: [],
    };
    for (const p of chat.participants || []) {
      const pid = (p?._id || p)?.toString?.();
      if (!pid) continue;
      nsp.to(`user:${pid}`).emit('message:new', { chatId: chatIdStr, message: messageToEmit });
      nsp.to(`user:${pid}`).emit('chat:update', {
        chatId: chatIdStr,
        lastMessage: messageToEmit.text,
        timestamp: messageToEmit.timestamp,
      });
    }
  } catch (err) {
    logger.warn('emitLastSystemMessage failed:', err?.message || err);
  }
};

const saveChatAndEmitSystem = async (chat) => {
  await chat.save();
  emitLastSystemMessage(chat);
};

/** In-app + push for Connect page co-admin changes (non-fatal). */
const notifyConnectAdminChange = async ({
  type,
  fromUserId,
  toUserId,
  page,
  chatId,
  title,
  body,
}) => {
  if (!toUserId || !fromUserId || !page?._id) return;
  if (String(toUserId) === String(fromUserId)) return;
  const Notification = require('../models/Notification');
  const pageId = page._id.toString();
  const pageName = page.name || 'community';
  try {
    await Notification.createNotification({
      type,
      fromUser: fromUserId,
      toUser: toUserId,
      metadata: {
        connectPageId: pageId,
        pageName,
        chatId: chatId ? String(chatId) : undefined,
        kind: 'connect_admin',
        // Keep in-app copy identical to push body
        message: body,
      },
    });
    await sendNotificationToUser({
      userId: toUserId.toString(),
      title,
      body,
      data: {
        type,
        connectPageId: pageId,
        pageName,
        chatId: chatId ? String(chatId) : undefined,
        fromUserId: fromUserId.toString(),
        kind: 'connect_admin',
      },
    });
  } catch (notifyErr) {
    logger.warn('Connect admin notify failed (non-fatal):', notifyErr?.message || notifyErr);
  }
};

/**
 * Owner → active co-admin; Co-admin → pending nomination
 * POST /api/v1/chat/room/:chatId/admins/promote
 */
exports.promoteGroupAdmin = async (req, res) => {
  try {
    const actorId = req.user._id;
    const { chatId } = req.params;
    const { userId: targetUserId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(chatId) || !mongoose.Types.ObjectId.isValid(targetUserId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid chat or user ID');
    }

    const loaded = await loadConnectGroupChat(chatId, actorId);
    if (loaded.error) return sendError(res, loaded.error[0], loaded.error[1]);
    const { chat, page, myRole, findAdminEntry, isCommunityRoom } = loaded;
    if (isCommunityRoom || chat.type !== 'connect_page') {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        'Use community roles for community chats'
      );
    }
    const { MAX_CO_ADMINS, countActiveCoAdmins } = require('../utils/connectGroupAdmins');

    if (myRole !== 'owner' && myRole !== 'admin') {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only admins can promote members');
    }

    let targetIsParticipant = (chat.participants || []).some(
      (p) => p && p.toString() === targetUserId.toString()
    );
    // Members list can show active followers who never got synced into chat.participants
    if (!targetIsParticipant) {
      const ConnectFollow = require('../models/ConnectFollow');
      const activeFollow = await ConnectFollow.findOne({
        connectPageId: chat.connectPageId,
        followerId: targetUserId,
        status: 'active',
      }).select('_id').lean();
      if (!activeFollow) {
        return sendError(res, 'VALIDATION_FAILED', 'User must be a group participant');
      }
      chat.participants = [...(chat.participants || []), targetUserId];
      chat.markModified('participants');
      targetIsParticipant = true;
    }

    const existing = findAdminEntry(chat.admins, targetUserId);
    if (existing?.role === 'owner') {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'Page owner is already the group owner');
    }
    if (existing?.status === 'active' && existing.role === 'admin') {
      return sendError(res, 'RESOURCE_ALREADY_EXISTS', 'User is already an admin');
    }
    if (existing?.status === 'pending') {
      return sendSuccess(res, 200, 'Admin nomination already pending', {
        groupRole: 'pending_admin',
      });
    }

    if (countActiveCoAdmins(chat.admins) >= MAX_CO_ADMINS) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'This group already has 2 co-admins');
    }

    const User = require('../models/User');
    const [targetUser, actorUser] = await Promise.all([
      User.findById(targetUserId).select('fullName username').lean(),
      User.findById(actorId).select('fullName username').lean(),
    ]);
    const targetName = targetUser?.fullName || targetUser?.username || 'Member';
    const actorName = actorUser?.fullName || actorUser?.username || 'Someone';
    const pageName = page?.name || 'community';
    const ownerId = page?.userId?._id || page?.userId;

    if (myRole === 'owner') {
      chat.admins.push({
        userId: targetUserId,
        role: 'admin',
        promotedBy: actorId,
        status: 'active',
        createdAt: new Date(),
      });
      await appendSystemMessage(chat, actorId, `${targetName} is now an admin`);
      await saveChatAndEmitSystem(chat);
      await notifyConnectAdminChange({
        type: 'connect_admin_accepted',
        fromUserId: actorId,
        toUserId: targetUserId,
        page,
        chatId: chat._id,
        title: 'You are now a co-admin',
        body: `${actorName} made you a co-admin of ${pageName}`,
      });
      return sendSuccess(res, 200, 'Member promoted to admin', {
        groupRole: 'admin',
        admins: chat.admins,
      });
    }

    // Co-admin nominates → pending until owner accepts
    chat.admins.push({
      userId: targetUserId,
      role: 'admin',
      promotedBy: actorId,
      status: 'pending',
      createdAt: new Date(),
    });
    await appendSystemMessage(chat, actorId, `${targetName} was nominated as admin (awaiting owner approval)`);
    await saveChatAndEmitSystem(chat);
    if (ownerId) {
      await notifyConnectAdminChange({
        type: 'connect_admin_nomination',
        fromUserId: actorId,
        toUserId: ownerId,
        page,
        chatId: chat._id,
        title: 'Co-admin nomination',
        body: `${actorName} nominated ${targetName} as co-admin of ${pageName}`,
      });
    }
    return sendSuccess(res, 200, 'Admin nomination sent', {
      groupRole: 'pending_admin',
      admins: chat.admins,
    });
  } catch (error) {
    logger.error('Error promoting group admin:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to promote admin');
  }
};

/**
 * Owner accepts a pending nomination
 * POST /api/v1/chat/room/:chatId/admins/accept
 */
exports.acceptGroupAdmin = async (req, res) => {
  try {
    const actorId = req.user._id;
    const { chatId } = req.params;
    const { userId: targetUserId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(chatId) || !mongoose.Types.ObjectId.isValid(targetUserId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid chat or user ID');
    }

    const loaded = await loadConnectGroupChat(chatId, actorId);
    if (loaded.error) return sendError(res, loaded.error[0], loaded.error[1]);
    const { chat, page, myRole, findAdminEntry, isCommunityRoom } = loaded;
    if (isCommunityRoom || chat.type !== 'connect_page') {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        'Use community roles for community chats'
      );
    }
    const { MAX_CO_ADMINS, countActiveCoAdmins } = require('../utils/connectGroupAdmins');

    if (myRole !== 'owner') {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only the page owner can approve admin nominations');
    }

    const entry = findAdminEntry(chat.admins, targetUserId);
    if (!entry || entry.status !== 'pending') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'No pending admin nomination for this user');
    }

    if (countActiveCoAdmins(chat.admins) >= MAX_CO_ADMINS) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'This group already has 2 co-admins');
    }

    const nominatorId = entry.promotedBy;
    entry.status = 'active';
    entry.createdAt = new Date();
    chat.markModified('admins');

    const User = require('../models/User');
    const [targetUser, actorUser] = await Promise.all([
      User.findById(targetUserId).select('fullName username').lean(),
      User.findById(actorId).select('fullName username').lean(),
    ]);
    const targetName = targetUser?.fullName || targetUser?.username || 'Member';
    const actorName = actorUser?.fullName || actorUser?.username || 'Someone';
    const pageName = page?.name || 'community';
    await appendSystemMessage(chat, actorId, `${targetName} is now an admin`);
    await saveChatAndEmitSystem(chat);

    await notifyConnectAdminChange({
      type: 'connect_admin_accepted',
      fromUserId: actorId,
      toUserId: targetUserId,
      page,
      chatId: chat._id,
      title: 'You are now a co-admin',
      body: `${actorName} approved you as co-admin of ${pageName}`,
    });
    if (nominatorId && String(nominatorId) !== String(targetUserId) && String(nominatorId) !== String(actorId)) {
      await notifyConnectAdminChange({
        type: 'connect_admin_accepted',
        fromUserId: actorId,
        toUserId: nominatorId,
        page,
        chatId: chat._id,
        title: 'Co-admin approved',
        body: `${actorName} approved ${targetName} as co-admin of ${pageName}`,
      });
    }

    return sendSuccess(res, 200, 'Admin nomination accepted', {
      groupRole: 'admin',
      admins: chat.admins,
    });
  } catch (error) {
    logger.error('Error accepting group admin:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to accept admin nomination');
  }
};

/**
 * Owner rejects pending nomination; nominator may cancel their own nomination
 * POST /api/v1/chat/room/:chatId/admins/reject
 */
exports.rejectGroupAdmin = async (req, res) => {
  try {
    const actorId = req.user._id;
    const { chatId } = req.params;
    const { userId: targetUserId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(chatId) || !mongoose.Types.ObjectId.isValid(targetUserId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid chat or user ID');
    }

    const loaded = await loadConnectGroupChat(chatId, actorId);
    if (loaded.error) return sendError(res, loaded.error[0], loaded.error[1]);
    const { chat, page, myRole, findAdminEntry, isCommunityRoom } = loaded;
    if (isCommunityRoom || chat.type !== 'connect_page') {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        'Use community roles for community chats'
      );
    }

    const entry = findAdminEntry(chat.admins, targetUserId);
    if (!entry || entry.status !== 'pending') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'No pending admin nomination for this user');
    }

    const isNominator =
      entry.promotedBy && entry.promotedBy.toString() === actorId.toString();
    if (myRole !== 'owner' && !isNominator) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only the owner or nominator can cancel this nomination');
    }

    chat.admins = chat.admins.filter(
      (a) => (a.userId?._id || a.userId).toString() !== targetUserId.toString() || a.status !== 'pending'
    );
    chat.markModified('admins');
    await chat.save();

    // Owner rejection notifies the nominee; nominator cancel is silent for the nominee.
    if (myRole === 'owner') {
      const User = require('../models/User');
      const actorUser = await User.findById(actorId).select('fullName username').lean();
      const actorName = actorUser?.fullName || actorUser?.username || 'Someone';
      const pageName = page?.name || 'community';
      await notifyConnectAdminChange({
        type: 'connect_admin_rejected',
        fromUserId: actorId,
        toUserId: targetUserId,
        page,
        chatId: chat._id,
        title: 'Co-admin nomination declined',
        body: `${actorName} declined your co-admin nomination for ${pageName}`,
      });
    }

    return sendSuccess(res, 200, 'Admin nomination rejected');
  } catch (error) {
    logger.error('Error rejecting group admin:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to reject admin nomination');
  }
};

/**
 * Owner demotes an active co-admin
 * POST /api/v1/chat/room/:chatId/admins/demote
 */
exports.demoteGroupAdmin = async (req, res) => {
  try {
    const actorId = req.user._id;
    const { chatId } = req.params;
    const { userId: targetUserId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(chatId) || !mongoose.Types.ObjectId.isValid(targetUserId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid chat or user ID');
    }

    const loaded = await loadConnectGroupChat(chatId, actorId);
    if (loaded.error) return sendError(res, loaded.error[0], loaded.error[1]);
    const { chat, myRole, findAdminEntry, isCommunityRoom } = loaded;
    if (isCommunityRoom || chat.type !== 'connect_page') {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        'Use community roles for community chats'
      );
    }

    if (myRole !== 'owner') {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only the page owner can demote admins');
    }

    const entry = findAdminEntry(chat.admins, targetUserId);
    if (!entry) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'User is not an admin');
    }
    if (entry.role === 'owner') {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'Cannot demote the page owner');
    }

    chat.admins = chat.admins.filter(
      (a) => (a.userId?._id || a.userId).toString() !== targetUserId.toString()
    );
    chat.markModified('admins');

    const User = require('../models/User');
    const targetUser = await User.findById(targetUserId).select('fullName username').lean();
    const targetName = targetUser?.fullName || targetUser?.username || 'Member';
    await appendSystemMessage(chat, actorId, `${targetName} is no longer an admin`);
    await saveChatAndEmitSystem(chat);

    return sendSuccess(res, 200, 'Admin demoted', { groupRole: 'member' });
  } catch (error) {
    logger.error('Error demoting group admin:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to demote admin');
  }
};

/**
 * Leave a connect group chat (unfollow + leave chat). Owner cannot leave.
 * POST /api/v1/chat/room/:chatId/leave
 */
exports.leaveGroupChat = async (req, res) => {
  try {
    const actorId = req.user._id;
    const { chatId } = req.params;

    if (!mongoose.Types.ObjectId.isValid(chatId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid chat ID');
    }

    const loaded = await loadConnectGroupChat(chatId, actorId);
    if (loaded.error) return sendError(res, loaded.error[0], loaded.error[1]);
    const { chat, page, myRole, isCommunityRoom } = loaded;

    if (myRole === 'owner' && !isCommunityRoom) {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        'Page owners cannot leave the group. Transfer ownership or archive the community instead.'
      );
    }
    if (myRole === 'owner' && isCommunityRoom) {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        'Community owners cannot leave this chat. Archive or remove the chat instead.'
      );
    }

    const ConnectFollow = require('../models/ConnectFollow');
    const ConnectPage = require('../models/ConnectPage');
    const pageId = chat.connectPageId;

    const User = require('../models/User');
    const actor = await User.findById(actorId).select('fullName username').lean();
    const actorName = actor?.fullName || actor?.username || 'A member';

    chat.participants = (chat.participants || []).filter(
      (p) => p && p.toString() !== actorId.toString()
    );
    chat.admins = (chat.admins || []).filter(
      (a) => (a.userId?._id || a.userId)?.toString() !== actorId.toString()
    );
    chat.markModified('participants');
    chat.markModified('admins');
    await appendSystemMessage(chat, actorId, `${actorName} left`);
    await saveChatAndEmitSystem(chat);

    if (isCommunityRoom) {
      // Leave this chat only — stay a community member / follower.
      try {
        const CommunityGroupChat = require('../models/CommunityGroupChat');
        if (chat.relatedEntity?.refId) {
          await CommunityGroupChat.findByIdAndUpdate(chat.relatedEntity.refId, {
            $set: { memberCount: Math.max(0, (chat.participants || []).length) },
          });
        }
      } catch (syncErr) {
        logger.warn('leaveGroupChat community memberCount sync failed:', syncErr?.message);
      }
    } else {
      await ConnectFollow.deleteOne({
        followerId: actorId,
        connectPageId: pageId,
      });

      try {
        const liveCount = await ConnectFollow.countDocuments({
          connectPageId: pageId,
          status: 'active',
        });
        await ConnectPage.findByIdAndUpdate(pageId, { $set: { followerCount: liveCount } });
      } catch (syncErr) {
        logger.warn('leaveGroupChat followerCount sync failed:', syncErr?.message);
      }
    }

    return sendSuccess(res, 200, 'Left the group', {
      chatId,
      pageId: pageId?.toString?.() || pageId,
      pageName: page?.name || '',
      leftCommunity: !isCommunityRoom,
    });
  } catch (error) {
    logger.error('Error leaving group chat:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to leave group');
  }
};

const ensureConnectPageAdminChat = (loaded) => {
  const { chat, isCommunityRoom } = loaded;
  if (isCommunityRoom || chat.type !== 'connect_page') {
    return ['BUSINESS_INVALID_OPERATION', 'Use community roles for community chats'];
  }
  return null;
};

const pendingAdminChangeRequests = (chat) =>
  (chat.adminChangeRequests || []).filter((r) => r.status === 'pending');

const serializeAdminChangeRequest = (reqDoc) => ({
  _id: reqDoc._id?.toString?.() || String(reqDoc._id),
  type: reqDoc.type,
  payload: {
    sendPermission: reqDoc.payload?.sendPermission || null,
    targetUserId: reqDoc.payload?.targetUserId
      ? String(reqDoc.payload.targetUserId._id || reqDoc.payload.targetUserId)
      : null,
    targetName: reqDoc.payload?.targetName || '',
  },
  requestedBy: reqDoc.requestedBy
    ? String(reqDoc.requestedBy._id || reqDoc.requestedBy)
    : null,
  status: reqDoc.status || 'pending',
  createdAt: reqDoc.createdAt || null,
});

const applySendPermissionChange = async (chat, actorId, next) => {
  const { normalizeSendPermission } = require('../utils/connectGroupAdmins');
  const normalized = normalizeSendPermission(next);
  chat.sendPermission = normalized;
  const label =
    normalized === 'owner'
      ? 'Only the owner can send messages'
      : normalized === 'admins'
        ? 'Only admins can send messages'
        : 'Everyone can send messages';
  await appendSystemMessage(chat, actorId, label);
  await saveChatAndEmitSystem(chat);
  try {
    const io = getSocketInstance();
    if (io && io.of('/app')) {
      const nsp = io.of('/app');
      const chatIdStr = chat._id.toString();
      for (const p of chat.participants || []) {
        const pid = (p?._id || p)?.toString?.();
        if (!pid) continue;
        nsp.to(`user:${pid}`).emit('chat:update', {
          chatId: chatIdStr,
          sendPermission: normalized,
        });
      }
    }
  } catch (socketErr) {
    logger.warn('applySendPermissionChange socket notify failed:', socketErr?.message);
  }
  return normalized;
};

const applyRemoveMemberChange = async (chat, actorId, targetUserId, targetNameHint) => {
  const ConnectFollow = require('../models/ConnectFollow');
  const User = require('../models/User');
  const pageId = chat.connectPageId;
  const targetUser = await User.findById(targetUserId).select('fullName username').lean();
  const targetName =
    targetNameHint || targetUser?.fullName || targetUser?.username || 'Member';

  chat.participants = (chat.participants || []).filter(
    (p) => p && p.toString() !== targetUserId.toString()
  );
  chat.admins = (chat.admins || []).filter(
    (a) => (a.userId?._id || a.userId)?.toString() !== targetUserId.toString()
  );
  chat.markModified('participants');
  chat.markModified('admins');
  await appendSystemMessage(chat, actorId, `${targetName} was removed`);
  await saveChatAndEmitSystem(chat);

  await ConnectFollow.deleteOne({
    followerId: targetUserId,
    connectPageId: pageId,
  });

  try {
    const ConnectPage = require('../models/ConnectPage');
    const liveCount = await ConnectFollow.countDocuments({
      connectPageId: pageId,
      status: 'active',
    });
    await ConnectPage.findByIdAndUpdate(pageId, { $set: { followerCount: liveCount } });
  } catch (syncErr) {
    logger.warn('applyRemoveMemberChange followerCount sync failed:', syncErr?.message);
  }

  return { removedUserId: targetUserId, targetName };
};

const queueAdminChangeRequest = async ({
  chat,
  page,
  actorId,
  actorName,
  type,
  payload,
  title,
  body,
}) => {
  if (!Array.isArray(chat.adminChangeRequests)) chat.adminChangeRequests = [];
  // Dedup identical pending requests from same actor
  const exists = chat.adminChangeRequests.find((r) => {
    if (r.status !== 'pending' || r.type !== type) return false;
    if (String(r.requestedBy) !== String(actorId)) return false;
    if (type === 'send_permission') {
      return r.payload?.sendPermission === payload.sendPermission;
    }
    return String(r.payload?.targetUserId || '') === String(payload.targetUserId || '');
  });
  if (exists) {
    return { request: exists, created: false };
  }

  chat.adminChangeRequests.push({
    type,
    payload,
    requestedBy: actorId,
    status: 'pending',
    createdAt: new Date(),
  });
  chat.markModified('adminChangeRequests');
  await chat.save();
  const request = chat.adminChangeRequests[chat.adminChangeRequests.length - 1];

  const ownerId = page?.userId?._id || page?.userId;
  if (ownerId) {
    await notifyConnectAdminChange({
      type: 'connect_admin_change_request',
      fromUserId: actorId,
      toUserId: ownerId,
      page,
      chatId: chat._id,
      title,
      body,
    });
  }

  return { request, created: true, actorName };
};

/**
 * Remove a member from a connect group (owner immediate; co-admin → host approval).
 * POST /api/v1/chat/room/:chatId/members/remove  { userId }
 */
exports.removeGroupMember = async (req, res) => {
  try {
    const actorId = req.user._id;
    const { chatId } = req.params;
    const { userId: targetUserId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(chatId) || !mongoose.Types.ObjectId.isValid(targetUserId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid chat or user ID');
    }

    if (actorId.toString() === targetUserId.toString()) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'Use leave to exit the group yourself');
    }

    const loaded = await loadConnectGroupChat(chatId, actorId);
    if (loaded.error) return sendError(res, loaded.error[0], loaded.error[1]);
    const typeErr = ensureConnectPageAdminChat(loaded);
    if (typeErr) return sendError(res, typeErr[0], typeErr[1]);
    const { chat, page, myRole, findAdminEntry } = loaded;

    if (myRole !== 'owner' && myRole !== 'admin') {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only admins can remove members');
    }

    const targetEntry = findAdminEntry(chat.admins, targetUserId);
    if (targetEntry?.role === 'owner') {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'Cannot remove the page owner');
    }
    // Co-admins may only request removal of regular members (not other admins)
    if (myRole === 'admin' && targetEntry && (targetEntry.role === 'admin' || targetEntry.status === 'pending')) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only the owner can remove admins');
    }

    const isParticipant = (chat.participants || []).some(
      (p) => p && p.toString() === targetUserId.toString()
    );
    const ConnectFollow = require('../models/ConnectFollow');
    const pageId = chat.connectPageId;
    const hasFollow = await ConnectFollow.findOne({
      connectPageId: pageId,
      followerId: targetUserId,
    }).select('_id').lean();

    if (!isParticipant && !hasFollow) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'User is not in this group');
    }

    const User = require('../models/User');
    const [targetUser, actorUser] = await Promise.all([
      User.findById(targetUserId).select('fullName username').lean(),
      User.findById(actorId).select('fullName username').lean(),
    ]);
    const targetName = targetUser?.fullName || targetUser?.username || 'Member';
    const actorName = actorUser?.fullName || actorUser?.username || 'Someone';
    const pageName = page?.name || 'community';

    // Co-admin → request host approval instead of removing immediately
    if (myRole === 'admin') {
      const { request, created } = await queueAdminChangeRequest({
        chat,
        page,
        actorId,
        actorName,
        type: 'remove_member',
        payload: { targetUserId, targetName },
        title: 'Member removal request',
        body: `${actorName} requested to remove ${targetName} from ${pageName}`,
      });
      return sendSuccess(
        res,
        200,
        created ? 'Removal requested — waiting for host approval' : 'Removal already pending host approval',
        {
          pending: true,
          request: serializeAdminChangeRequest(request),
          pendingAdminChangeRequests: pendingAdminChangeRequests(chat).map(serializeAdminChangeRequest),
        }
      );
    }

    const result = await applyRemoveMemberChange(chat, actorId, targetUserId, targetName);
    return sendSuccess(res, 200, 'Member removed', {
      removedUserId: result.removedUserId,
      chatId,
      pending: false,
    });
  } catch (error) {
    logger.error('Error removing group member:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to remove member');
  }
};

/**
 * Set who can send messages in a connect group chat.
 * Owner applies immediately; co-admin requests host approval.
 * PATCH /api/v1/chat/room/:chatId/send-permission  { sendPermission }
 */
exports.updateGroupSendPermission = async (req, res) => {
  try {
    const actorId = req.user._id;
    const { chatId } = req.params;
    const { sendPermission } = req.body;

    if (!mongoose.Types.ObjectId.isValid(chatId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid chat ID');
    }

    const { normalizeSendPermission } = require('../utils/connectGroupAdmins');
    const next = normalizeSendPermission(sendPermission);
    if (!['everyone', 'admins', 'owner'].includes(sendPermission)) {
      return sendError(res, 'VALIDATION_FAILED', 'sendPermission must be everyone, admins, or owner');
    }

    const loaded = await loadConnectGroupChat(chatId, actorId);
    if (loaded.error) return sendError(res, loaded.error[0], loaded.error[1]);
    const typeErr = ensureConnectPageAdminChat(loaded);
    if (typeErr) return sendError(res, typeErr[0], typeErr[1]);
    const { chat, page, myRole } = loaded;

    if (myRole !== 'owner' && myRole !== 'admin') {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only admins can change who can send messages');
    }

    const prev = normalizeSendPermission(chat.sendPermission);
    if (prev === next) {
      return sendSuccess(res, 200, 'Send permission unchanged', {
        sendPermission: next,
        pending: false,
      });
    }

    if (myRole === 'admin') {
      const User = require('../models/User');
      const actorUser = await User.findById(actorId).select('fullName username').lean();
      const actorName = actorUser?.fullName || actorUser?.username || 'Someone';
      const pageName = page?.name || 'community';
      const nextLabel =
        next === 'owner' ? 'only owner' : next === 'admins' ? 'only admins' : 'everyone';
      const { request, created } = await queueAdminChangeRequest({
        chat,
        page,
        actorId,
        actorName,
        type: 'send_permission',
        payload: { sendPermission: next },
        title: 'Chat setting change request',
        body: `${actorName} requested who can send in ${pageName} → ${nextLabel}`,
      });
      return sendSuccess(
        res,
        200,
        created
          ? 'Send permission change requested — waiting for host approval'
          : 'Send permission change already pending host approval',
        {
          pending: true,
          sendPermission: prev,
          request: serializeAdminChangeRequest(request),
          pendingAdminChangeRequests: pendingAdminChangeRequests(chat).map(serializeAdminChangeRequest),
        }
      );
    }

    const applied = await applySendPermissionChange(chat, actorId, next);
    return sendSuccess(res, 200, 'Send permission updated', {
      sendPermission: applied,
      pending: false,
    });
  } catch (error) {
    logger.error('Error updating group send permission:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to update send permission');
  }
};

/**
 * Owner accepts a co-admin management change request.
 * POST /api/v1/chat/room/:chatId/admin-changes/accept  { requestId }
 */
exports.acceptAdminChangeRequest = async (req, res) => {
  try {
    const actorId = req.user._id;
    const { chatId } = req.params;
    const { requestId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(chatId) || !mongoose.Types.ObjectId.isValid(requestId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid chat or request ID');
    }

    const loaded = await loadConnectGroupChat(chatId, actorId);
    if (loaded.error) return sendError(res, loaded.error[0], loaded.error[1]);
    const typeErr = ensureConnectPageAdminChat(loaded);
    if (typeErr) return sendError(res, typeErr[0], typeErr[1]);
    const { chat, page, myRole } = loaded;

    if (myRole !== 'owner') {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only the page owner can approve change requests');
    }

    const request = (chat.adminChangeRequests || []).find(
      (r) => String(r._id) === String(requestId) && r.status === 'pending'
    );
    if (!request) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'No pending change request found');
    }

    const User = require('../models/User');
    const actorUser = await User.findById(actorId).select('fullName username').lean();
    const actorName = actorUser?.fullName || actorUser?.username || 'Someone';
    const pageName = page?.name || 'community';
    const requesterId = request.requestedBy;

    if (request.type === 'send_permission') {
      const applied = await applySendPermissionChange(
        chat,
        actorId,
        request.payload?.sendPermission
      );
      request.status = 'accepted';
      chat.markModified('adminChangeRequests');
      await chat.save();
      if (requesterId) {
        await notifyConnectAdminChange({
          type: 'connect_admin_change_accepted',
          fromUserId: actorId,
          toUserId: requesterId,
          page,
          chatId: chat._id,
          title: 'Change approved',
          body: `${actorName} approved your send-permission change for ${pageName}`,
        });
      }
      return sendSuccess(res, 200, 'Change request approved', {
        sendPermission: applied,
        pendingAdminChangeRequests: pendingAdminChangeRequests(chat).map(serializeAdminChangeRequest),
      });
    }

    if (request.type === 'remove_member') {
      const targetUserId = request.payload?.targetUserId;
      if (!targetUserId) {
        return sendError(res, 'VALIDATION_FAILED', 'Remove request is missing a target member');
      }
      const result = await applyRemoveMemberChange(
        chat,
        actorId,
        targetUserId,
        request.payload?.targetName
      );
      request.status = 'accepted';
      // Drop any other pending remove requests for the same member
      chat.adminChangeRequests = (chat.adminChangeRequests || []).map((r) => {
        if (
          r.status === 'pending' &&
          r.type === 'remove_member' &&
          String(r.payload?.targetUserId || '') === String(targetUserId)
        ) {
          r.status = 'accepted';
        }
        return r;
      });
      chat.markModified('adminChangeRequests');
      await chat.save();
      if (requesterId) {
        await notifyConnectAdminChange({
          type: 'connect_admin_change_accepted',
          fromUserId: actorId,
          toUserId: requesterId,
          page,
          chatId: chat._id,
          title: 'Change approved',
          body: `${actorName} approved removing ${result.targetName} from ${pageName}`,
        });
      }
      return sendSuccess(res, 200, 'Member removal approved', {
        removedUserId: result.removedUserId,
        pendingAdminChangeRequests: pendingAdminChangeRequests(chat).map(serializeAdminChangeRequest),
      });
    }

    return sendError(res, 'VALIDATION_FAILED', 'Unknown change request type');
  } catch (error) {
    logger.error('Error accepting admin change request:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to approve change request');
  }
};

/**
 * Owner rejects a co-admin management change request (or requester cancels).
 * POST /api/v1/chat/room/:chatId/admin-changes/reject  { requestId }
 */
exports.rejectAdminChangeRequest = async (req, res) => {
  try {
    const actorId = req.user._id;
    const { chatId } = req.params;
    const { requestId } = req.body;

    if (!mongoose.Types.ObjectId.isValid(chatId) || !mongoose.Types.ObjectId.isValid(requestId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid chat or request ID');
    }

    const loaded = await loadConnectGroupChat(chatId, actorId);
    if (loaded.error) return sendError(res, loaded.error[0], loaded.error[1]);
    const typeErr = ensureConnectPageAdminChat(loaded);
    if (typeErr) return sendError(res, typeErr[0], typeErr[1]);
    const { chat, page, myRole } = loaded;

    const request = (chat.adminChangeRequests || []).find(
      (r) => String(r._id) === String(requestId) && r.status === 'pending'
    );
    if (!request) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'No pending change request found');
    }

    const isRequester = String(request.requestedBy) === String(actorId);
    if (myRole !== 'owner' && !isRequester) {
      return sendError(
        res,
        'BUSINESS_INSUFFICIENT_PERMISSIONS',
        'Only the owner or requester can cancel this change request'
      );
    }

    request.status = 'rejected';
    chat.markModified('adminChangeRequests');
    await chat.save();

    if (myRole === 'owner' && request.requestedBy && String(request.requestedBy) !== String(actorId)) {
      const User = require('../models/User');
      const actorUser = await User.findById(actorId).select('fullName username').lean();
      const actorName = actorUser?.fullName || actorUser?.username || 'Someone';
      const pageName = page?.name || 'community';
      await notifyConnectAdminChange({
        type: 'connect_admin_change_rejected',
        fromUserId: actorId,
        toUserId: request.requestedBy,
        page,
        chatId: chat._id,
        title: 'Change declined',
        body: `${actorName} declined your change request for ${pageName}`,
      });
    }

    return sendSuccess(res, 200, 'Change request rejected', {
      pendingAdminChangeRequests: pendingAdminChangeRequests(chat).map(serializeAdminChangeRequest),
    });
  } catch (error) {
    logger.error('Error rejecting admin change request:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to reject change request');
  }
};

/**
 * POST /chat/rooms/unread  { chatIds: string[] }
 * Unread message count per room for the caller (event chat / announcements / team chat badges).
 * Rooms the caller isn't a participant of are simply omitted.
 */
exports.getRoomUnreadCounts = async (req, res) => {
  try {
    const raw = Array.isArray(req.body?.chatIds) ? req.body.chatIds : [];
    const ids = [...new Set(raw.map(String))]
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .slice(0, 60);
    if (ids.length === 0) return sendSuccess(res, 200, 'OK', { counts: {} });
    const chats = await Chat.find({ _id: { $in: ids }, participants: req.user._id })
      .select('messages.sender messages.seenBy messages.isDeleted')
      .lean();
    const counts = {};
    for (const c of chats) counts[String(c._id)] = countUnreadForUser(c.messages, req.user._id);
    return sendSuccess(res, 200, 'OK', { counts });
  } catch (error) {
    logger.error('Error in getRoomUnreadCounts:', error);
    return sendError(res, 'SRV_6001', 'Failed to load unread counts');
  }
};
