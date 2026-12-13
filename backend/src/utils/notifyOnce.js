const Notification = require('../models/Notification');
const { sendNotificationToUser } = require('./sendNotification');

function idStr(value) {
  return String(value?._id || value || '');
}

function uniqueRecipientIds(userIds, fromId) {
  return [
    ...new Set(
      (userIds || [])
        .map((id) => idStr(id))
        .filter((id) => id && id !== fromId)
    ),
  ];
}

function buildDedupeQuery({
  type,
  toUser,
  fromUser,
  metadata = {},
  extraMatch = {},
  matchFromUser = false,
  since,
}) {
  const query = { type, toUser, createdAt: { $gte: since } };
  if (matchFromUser && fromUser) query.fromUser = fromUser;
  const keys = [
    'eventId',
    'changeKind',
    'teamId',
    'groupChatId',
    'submissionId',
    'inviteStatus',
    'registrationId',
    'connectPageId',
  ];
  keys.forEach((key) => {
    if (metadata[key] != null && metadata[key] !== '') {
      query[`metadata.${key}`] = String(metadata[key]);
    }
  });
  return { ...query, ...extraMatch };
}

/**
 * One in-app + push per recipient (optionally per actor) for the same
 * type + metadata keys within dedupeHours. Stops double-tap / double-save
 * from stacking identical rows.
 */
async function notifyUsersOnce({
  type,
  fromUser,
  userIds = [],
  metadata = {},
  title,
  body,
  data = {},
  post,
  comment,
  dedupeHours = 24,
  extraMatch = {},
  matchFromUser = false,
}) {
  const fromId = idStr(fromUser);
  const unique = uniqueRecipientIds(userIds, fromId);
  if (!unique.length || !type) return 0;
  const since = new Date(Date.now() - Math.max(1, Number(dedupeHours) || 24) * 60 * 60 * 1000);
  let sent = 0;
  await Promise.all(
    unique.map(async (toUser) => {
      const already = await Notification.exists(
        buildDedupeQuery({
          type,
          toUser,
          fromUser: fromUser?._id || fromUser,
          metadata,
          extraMatch,
          matchFromUser,
          since,
        })
      );
      if (already) return;
      const payload = {
        type,
        fromUser: fromUser._id || fromUser,
        toUser,
        metadata,
      };
      if (post) payload.post = post;
      if (comment) payload.comment = comment;
      await Notification.createNotification(payload).catch(() => null);
      await sendNotificationToUser({
        userId: toUser,
        title,
        body,
        data: { type, ...data, fromUserId: fromId },
      }).catch(() => null);
      sent += 1;
    })
  );
  return sent;
}

module.exports = {
  notifyUsersOnce,
  uniqueRecipientIds,
  buildDedupeQuery,
};
