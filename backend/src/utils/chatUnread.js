/**
 * Per-user unread count for a group-style chat (event chat, announcements, team chat).
 * A message is unread for a user until the user's id is in its `seenBy` list — so it clears for
 * that user only, the moment they open the room (mark-all-seen), and stays for everyone else.
 */
function countUnreadForUser(messages, userId) {
  if (!Array.isArray(messages) || !userId) return 0;
  const uid = String(userId);
  let n = 0;
  for (const m of messages) {
    if (!m || m.isDeleted) continue;
    if (m.sender && String(m.sender) === uid) continue;
    const seen = Array.isArray(m.seenBy) && m.seenBy.some((id) => String(id) === uid);
    if (!seen) n += 1;
  }
  return n;
}

module.exports = { countUnreadForUser };
