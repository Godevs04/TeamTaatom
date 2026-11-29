/**
 * SuperAdmin community / event deletion helpers:
 * notify host + co-admins and post a system chat message with the admin reason.
 */

const Notification = require('../models/Notification');
const ChatModel = require('../models/Chat');
const { sendNotificationToUser } = require('./sendNotification');
const { ownerIdOf, listStaff } = require('./communityRoles');
const { TAATOM_OFFICIAL_USER_ID } = require('../constants/taatomOfficial');
const logger = require('./logger');

function uniqueIds(ids = []) {
  const out = [];
  const seen = new Set();
  for (const raw of ids) {
    const id = (raw?._id || raw)?.toString?.();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Page host (owner) + communityRoles admins + connect group chat co-admins. */
async function pageStaffRecipientIds(page) {
  const ids = [ownerIdOf(page)];
  for (const entry of listStaff(page)) {
    if (entry.role === 'admin' && (!entry.status || entry.status === 'active')) {
      ids.push(entry.userId);
    }
  }
  const chatId = page?.chatRoomId?._id || page?.chatRoomId;
  if (chatId) {
    try {
      const chat = await ChatModel.findById(chatId).select('admins').lean();
      for (const a of chat?.admins || []) {
        if (a.status && a.status !== 'active') continue;
        if (a.role === 'admin' || a.role === 'owner') {
          ids.push(a.userId);
        }
      }
    } catch (_) {
      /* non-critical */
    }
  }
  return uniqueIds(ids);
}

/** Event hosts + page host/co-admins. */
async function eventStaffRecipientIds(page, event) {
  const ids = await pageStaffRecipientIds(page);
  if (event?.createdBy) ids.push(event.createdBy);
  for (const h of event?.hostIds || []) ids.push(h);
  return uniqueIds(ids);
}

async function appendSystemChatMessage(chatId, text, actorId) {
  if (!chatId || !text) return;
  try {
    const chat = await ChatModel.findById(chatId);
    if (!chat) return;
    const sender = actorId || TAATOM_OFFICIAL_USER_ID;
    chat.messages.push({
      sender,
      text: String(text).slice(0, 2000),
      timestamp: new Date(),
      status: 'sent',
      seen: false,
      isSystem: true,
    });
    chat.markModified('messages');
    await chat.save();

    try {
      const { getSocket } = require('../socket');
      const io = getSocket();
      if (!io?.of) return;
      const nsp = io.of('/app');
      const last = chat.messages[chat.messages.length - 1];
      const chatIdStr = chat._id.toString();
      const messageToEmit = {
        _id: last._id ? last._id.toString() : null,
        sender: String(sender),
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
        });
      }
    } catch (_) {
      /* non-critical */
    }
  } catch (err) {
    logger.warn('appendSystemChatMessage failed:', err?.message || err);
  }
}

async function notifyRecipients({
  recipientIds,
  type,
  title,
  body,
  metadata = {},
  fromUserId = TAATOM_OFFICIAL_USER_ID,
}) {
  const from = fromUserId || TAATOM_OFFICIAL_USER_ID;
  for (const toUser of uniqueIds(recipientIds)) {
    try {
      await Notification.createNotification({
        type,
        fromUser: from,
        toUser,
        metadata: {
          ...metadata,
          message: metadata.message || body,
        },
      });
      await sendNotificationToUser({
        userId: toUser,
        title,
        body,
        data: {
          type,
          connectPageId: metadata.connectPageId || '',
          eventId: metadata.eventId || '',
          fromUserId: String(from),
          kind: type,
          reason: metadata.reason || '',
          pageName: metadata.pageName || '',
          eventTitle: metadata.eventTitle || '',
        },
      });
    } catch (err) {
      logger.warn(`notifyRecipients ${type} → ${toUser}:`, err?.message || err);
    }
  }
}

/**
 * Soft-delete a community: archive page, cancel open events, notify staff, system msgs.
 */
async function adminDeleteCommunity(page, reason) {
  const trimmed = String(reason || '').trim().slice(0, 1000);
  if (!trimmed) {
    const err = new Error('A deletion reason is required');
    err.code = 'VALIDATION_FAILED';
    throw err;
  }

  const CommunityEvent = require('../models/CommunityEvent');
  const pageName = page.name || 'your community';
  const pageId = page._id.toString();
  const recipients = await pageStaffRecipientIds(page);

  page.status = 'archived';
  page.adminDeleteReason = trimmed;
  page.adminDeletedAt = new Date();
  await page.save();

  const openEvents = await CommunityEvent.find({
    connectPageId: page._id,
    status: { $ne: 'cancelled' },
  }).select('_id title chatId announcementChatId hostIds createdBy status');

  for (const event of openEvents) {
    event.status = 'cancelled';
    event.adminCancelReason = trimmed;
    event.adminCancelledAt = new Date();
    await event.save();

    const eventMsg = `Taatom Admin cancelled event "${event.title}" because the community "${pageName}" was removed. Reason: ${trimmed}`;
    await appendSystemChatMessage(event.chatId, eventMsg);
    await appendSystemChatMessage(event.announcementChatId, eventMsg);
  }

  const body = `Taatom Admin removed "${pageName}". Reason: ${trimmed}`;
  await appendSystemChatMessage(page.chatRoomId, body);

  await notifyRecipients({
    recipientIds: recipients,
    type: 'community_admin_removed',
    title: 'Community removed by Admin',
    body,
    metadata: {
      kind: 'community_admin_removed',
      connectPageId: pageId,
      pageName,
      reason: trimmed,
      message: `removed "${pageName}". Reason: ${trimmed}`,
    },
  });

  return { recipientsNotified: recipients.length, eventsCancelled: openEvents.length };
}

/**
 * Cancel a single event with reason; notify hosts + community co-admins; system msgs.
 */
async function adminCancelEvent(page, event, reason) {
  const trimmed = String(reason || '').trim().slice(0, 1000);
  if (!trimmed) {
    const err = new Error('A cancellation reason is required');
    err.code = 'VALIDATION_FAILED';
    throw err;
  }

  const pageName = page.name || 'your community';
  const eventTitle = event.title || 'your event';
  const pageId = (page._id || page)?.toString?.();
  const recipients = await eventStaffRecipientIds(page, event);

  event.status = 'cancelled';
  event.adminCancelReason = trimmed;
  event.adminCancelledAt = new Date();
  await event.save();

  const body = `Taatom Admin cancelled event "${eventTitle}" in "${pageName}". Reason: ${trimmed}`;
  await appendSystemChatMessage(event.chatId, body);
  await appendSystemChatMessage(event.announcementChatId, body);
  await appendSystemChatMessage(page.chatRoomId, body);

  await notifyRecipients({
    recipientIds: recipients,
    type: 'community_event_admin_cancelled',
    title: 'Event cancelled by Admin',
    body,
    metadata: {
      kind: 'community_event_admin_cancelled',
      connectPageId: pageId,
      eventId: event._id.toString(),
      pageName,
      eventTitle,
      reason: trimmed,
      message: `cancelled event "${eventTitle}". Reason: ${trimmed}`,
    },
  });

  return { recipientsNotified: recipients.length };
}

module.exports = {
  pageStaffRecipientIds,
  eventStaffRecipientIds,
  adminDeleteCommunity,
  adminCancelEvent,
  appendSystemChatMessage,
  notifyRecipients,
};
