const Chat = require('../models/Chat');
const { sortedPairKey } = require('./clientRequestId');

async function findOrCreateUserChat(userId, otherUserId) {
  const dmPairKey = sortedPairKey(userId, otherUserId);
  if (!dmPairKey) return null;
  const existing = await Chat.findOne({ type: 'user_chat', dmPairKey });
  if (existing) return existing;
  try {
    return await Chat.create({
      type: 'user_chat',
      participants: [userId, otherUserId],
      messages: [],
      dmPairKey,
    });
  } catch (err) {
    if (err?.code === 11000) {
      return Chat.findOne({ type: 'user_chat', dmPairKey });
    }
    throw err;
  }
}

module.exports = { findOrCreateUserChat };
