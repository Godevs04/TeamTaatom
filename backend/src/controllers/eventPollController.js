/**
 * Live polls for community events.
 * The host asks one question during the event; members vote; results update live (clients poll
 * `GET …/polls/current` every few seconds while the poll is on screen).
 */
const mongoose = require('mongoose');
const ConnectPage = require('../models/ConnectPage');
const ConnectFollow = require('../models/ConnectFollow');
const CommunityEvent = require('../models/CommunityEvent');
const CommunityEventRegistration = require('../models/CommunityEventRegistration');
const CommunityEventPoll = require('../models/CommunityEventPoll');
const CommunityEventPollVote = require('../models/CommunityEventPollVote');
const { sendSuccess, sendError } = require('../utils/errorCodes');
const logger = require('../utils/logger');
const { ownerIdOf, resolveCommunityRole, canManageCommunity, isEventHost } = require('../utils/communityRoles');
const { generateSignedUrl } = require('../services/mediaService');
const { uploadObject, buildMediaKey } = require('../services/storage');
const { notifyUsersOnce } = require('../utils/notifyOnce');
const { appendSystemChatMessage } = require('../utils/adminCommunityModeration');
const {
  validatePollInput,
  pollEndState,
  buildResults,
  composeLaunchMessage,
  composeResultMessage,
} = require('../utils/livePoll');

const isObjectId = (v) => mongoose.Types.ObjectId.isValid(String(v || ''));

async function isCommunityMember(page, userId) {
  const uid = String(userId);
  if (ownerIdOf(page) === uid || resolveCommunityRole(page, uid)) return true;
  const follow = await ConnectFollow.exists({
    connectPageId: page._id,
    followerId: userId,
    status: 'active',
  });
  return !!follow;
}

/** Who is asking? host = event host or community manager; voter = member or registered. */
async function resolveViewer(event, page, userId) {
  const host = canManageCommunity(page, userId) || isEventHost(event, userId);
  if (host) return { host: true, canVote: true };
  const [member, registered] = await Promise.all([
    isCommunityMember(page, userId),
    CommunityEventRegistration.exists({ eventId: event._id, userId, status: 'active' }),
  ]);
  return { host: false, canVote: !!(member || registered) };
}

async function resolveImage(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  try {
    const signed = await generateSignedUrl(value, 'IMAGE');
    return signed && /^https?:\/\//i.test(signed) ? signed : '';
  } catch (e) {
    logger.warn('poll image sign failed:', e?.message);
    return '';
  }
}

async function countVotes(pollId) {
  const rows = await CommunityEventPollVote.aggregate([
    { $match: { pollId: new mongoose.Types.ObjectId(String(pollId)) } },
    { $group: { _id: '$optionKey', n: { $sum: 1 } } },
  ]);
  const counts = {};
  rows.forEach((r) => {
    counts[r._id] = r.n;
  });
  return counts;
}

/** Close a poll that ran out of time / whose event ended, and post the result once. */
async function finalizeIfExpired(poll, event) {
  if (!poll || poll.status !== 'live') return poll;
  const reason = pollEndState(poll, event);
  if (!reason) return poll;
  const closed = await CommunityEventPoll.findOneAndUpdate(
    { _id: poll._id, status: 'live' },
    { $set: { status: 'closed', closedAt: new Date(), closeReason: reason } },
    { new: true }
  );
  const doc = closed || (await CommunityEventPoll.findById(poll._id));
  if (closed) await postResult(doc, event);
  return doc;
}

/** Post the final result to both event chats exactly once. */
async function postResult(poll, event) {
  try {
    const claimed = await CommunityEventPoll.findOneAndUpdate(
      { _id: poll._id, resultPostedAt: null },
      { $set: { resultPostedAt: new Date() } },
      { new: true }
    );
    if (!claimed) return;
    const results = buildResults(poll.options, await countVotes(poll._id));
    const text = composeResultMessage({ eventTitle: event.title, question: poll.question, results });
    await appendSystemChatMessage(event.announcementChatId, text);
    await appendSystemChatMessage(event.chatId, text);
  } catch (e) {
    logger.warn('poll result post failed:', e?.message);
  }
}

async function serializePoll(poll, event, userId) {
  const [counts, mine] = await Promise.all([
    countVotes(poll._id),
    userId
      ? CommunityEventPollVote.findOne({ pollId: poll._id, userId }).select('optionKey').lean()
      : null,
  ]);
  const results = buildResults(poll.options, counts);
  const options = await Promise.all(
    results.rows.map(async (r) => ({ ...r, imageUrl: await resolveImage(r.image), image: undefined }))
  );
  const open = poll.status === 'live' && !pollEndState(poll, event);
  return {
    _id: String(poll._id),
    eventId: String(poll.eventId),
    question: poll.question,
    options,
    status: open ? 'live' : 'closed',
    totalVotes: results.total,
    winnerKeys: open ? [] : results.winnerKeys,
    myVote: mine?.optionKey || null,
    launchedAt: poll.createdAt,
    closesAt: poll.closesAt || null,
    closedAt: poll.closedAt || null,
    closeReason: open ? null : poll.closeReason || pollEndState(poll, event) || 'host',
    serverNow: new Date().toISOString(),
  };
}

async function loadEventAndPage(eventId) {
  if (!isObjectId(eventId)) return { error: ['VALIDATION_FAILED', 'Invalid event'] };
  const event = await CommunityEvent.findById(eventId);
  if (!event) return { error: ['RESOURCE_NOT_FOUND', 'Event not found'] };
  const page = await ConnectPage.findById(event.connectPageId);
  if (!page) return { error: ['RESOURCE_NOT_FOUND', 'Community not found'] };
  return { event, page };
}

/** Anyone who can see the event: the live poll, or the latest finished one. */
const getCurrentPoll = async (req, res) => {
  try {
    const { event, page, error } = await loadEventAndPage(req.params.eventId);
    if (error) return sendError(res, error[0], error[1]);
    const viewer = await resolveViewer(event, page, req.user._id);
    if (event.visibility !== 'public' && !viewer.canVote) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Join this community to see the poll');
    }
    let poll = await CommunityEventPoll.findOne({ eventId: event._id, status: 'live' });
    if (poll) poll = await finalizeIfExpired(poll, event);
    if (!poll || poll.status !== 'live') {
      poll = await CommunityEventPoll.findOne({ eventId: event._id }).sort({ createdAt: -1 });
    }
    const now = Date.now();
    const startMs = new Date(event.startsAt).getTime();
    const endMs = event.endsAt ? new Date(event.endsAt).getTime() : null;
    const eventLive =
      event.status === 'published' && now >= startMs && (endMs == null || now <= endMs);
    return sendSuccess(res, 200, 'Live poll', {
      poll: poll ? await serializePoll(poll, event, req.user._id) : null,
      canHost: viewer.host,
      canVote: viewer.canVote,
      eventLive,
    });
  } catch (err) {
    logger.error('getCurrentPoll error:', err);
    return sendError(res, 'SERVER_ERROR', 'Failed to load the poll');
  }
};

const createPoll = async (req, res) => {
  try {
    const { event, page, error } = await loadEventAndPage(req.params.eventId);
    if (error) return sendError(res, error[0], error[1]);
    const viewer = await resolveViewer(event, page, req.user._id);
    if (!viewer.host) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only hosts can start a live poll');
    }
    if (event.status !== 'published') {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'This event is not running');
    }
    const now = Date.now();
    if (now < new Date(event.startsAt).getTime()) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'Live polls open when the event starts.');
    }
    if (event.endsAt && now > new Date(event.endsAt).getTime()) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'This event has ended.');
    }
    const parsed = validatePollInput(req.body || {});
    if (!parsed.ok) return sendError(res, 'VALIDATION_FAILED', parsed.error);

    // A poll that already timed out must not block the next one.
    const live = await CommunityEventPoll.findOne({ eventId: event._id, status: 'live' });
    if (live) {
      const after = await finalizeIfExpired(live, event);
      if (after.status === 'live') {
        return sendError(
          res,
          'BUSINESS_INVALID_OPERATION',
          'A poll is already live. End it before starting a new one.'
        );
      }
    }

    const { question, options, durationSec } = parsed.value;
    let poll;
    try {
      poll = await CommunityEventPoll.create({
        eventId: event._id,
        connectPageId: event.connectPageId,
        createdBy: req.user._id,
        question,
        options,
        closesAt: durationSec ? new Date(now + durationSec * 1000) : null,
      });
    } catch (e) {
      if (e?.code === 11000) {
        return sendError(
          res,
          'BUSINESS_INVALID_OPERATION',
          'A poll is already live. End it before starting a new one.'
        );
      }
      throw e;
    }

    // Tell people: chat card + a single push / in-app note per registered member.
    try {
      const text = composeLaunchMessage({
        eventTitle: event.title,
        question,
        options,
        durationSec,
        actorName: req.user.fullName || req.user.username || '',
      });
      await appendSystemChatMessage(event.announcementChatId, text, req.user._id);
      await appendSystemChatMessage(event.chatId, text, req.user._id);
      const regs = await CommunityEventRegistration.find({
        eventId: event._id,
        status: 'active',
        userId: { $ne: null },
      })
        .select('userId')
        .limit(5000)
        .lean();
      await notifyUsersOnce({
        type: 'community_event_settings_updated',
        fromUser: req.user._id,
        userIds: regs.map((r) => r.userId),
        metadata: {
          kind: 'community_event_settings_updated',
          changeKind: 'live_poll',
          connectPageId: String(event.connectPageId),
          eventId: String(event._id),
          pollId: String(poll._id),
          pageName: page.name || '',
          eventTitle: event.title || '',
          message: `Live poll: ${question}`,
        },
        title: 'Live poll — vote now',
        body: question,
        data: {
          kind: 'community_event_settings_updated',
          changeKind: 'live_poll',
          connectPageId: String(event.connectPageId),
          eventId: String(event._id),
          pageName: page.name || '',
          eventTitle: event.title || '',
        },
        dedupeHours: 1,
        extraMatch: { 'metadata.pollId': String(poll._id) },
      });
    } catch (e) {
      logger.warn('poll launch announce failed:', e?.message);
    }

    return sendSuccess(res, 201, 'Live poll started', {
      poll: await serializePoll(poll, event, req.user._id),
    });
  } catch (err) {
    logger.error('createPoll error:', err);
    return sendError(res, 'SERVER_ERROR', 'Failed to start the poll');
  }
};

const votePoll = async (req, res) => {
  try {
    const { event, page, error } = await loadEventAndPage(req.params.eventId);
    if (error) return sendError(res, error[0], error[1]);
    if (!isObjectId(req.params.pollId)) return sendError(res, 'VALIDATION_FAILED', 'Invalid poll');
    let poll = await CommunityEventPoll.findOne({ _id: req.params.pollId, eventId: event._id });
    if (!poll) return sendError(res, 'RESOURCE_NOT_FOUND', 'Poll not found');
    const viewer = await resolveViewer(event, page, req.user._id);
    if (!viewer.canVote) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Join this community to vote');
    }
    poll = await finalizeIfExpired(poll, event);
    if (poll.status !== 'live') {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'This poll has ended.');
    }
    const optionKey = String(req.body?.optionKey || '').trim().toUpperCase();
    if (!poll.options.some((o) => o.key === optionKey)) {
      return sendError(res, 'VALIDATION_FAILED', 'Pick one of the options');
    }
    await CommunityEventPollVote.findOneAndUpdate(
      { pollId: poll._id, userId: req.user._id },
      { $set: { optionKey, eventId: event._id } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    return sendSuccess(res, 200, 'Vote saved', {
      poll: await serializePoll(poll, event, req.user._id),
    });
  } catch (err) {
    if (err?.code === 11000) {
      // Two taps at once: the vote exists, just return the current state.
      return getCurrentPoll(req, res);
    }
    logger.error('votePoll error:', err);
    return sendError(res, 'SERVER_ERROR', 'Failed to save your vote');
  }
};

const closePoll = async (req, res) => {
  try {
    const { event, page, error } = await loadEventAndPage(req.params.eventId);
    if (error) return sendError(res, error[0], error[1]);
    if (!isObjectId(req.params.pollId)) return sendError(res, 'VALIDATION_FAILED', 'Invalid poll');
    const viewer = await resolveViewer(event, page, req.user._id);
    if (!viewer.host) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only hosts can end a poll');
    }
    const closed = await CommunityEventPoll.findOneAndUpdate(
      { _id: req.params.pollId, eventId: event._id, status: 'live' },
      { $set: { status: 'closed', closedAt: new Date(), closedBy: req.user._id, closeReason: 'host' } },
      { new: true }
    );
    const poll = closed || (await CommunityEventPoll.findOne({ _id: req.params.pollId, eventId: event._id }));
    if (!poll) return sendError(res, 'RESOURCE_NOT_FOUND', 'Poll not found');
    if (closed) await postResult(poll, event); // already-closed polls: idempotent, no second post
    return sendSuccess(res, 200, 'Poll ended', {
      poll: await serializePoll(poll, event, req.user._id),
    });
  } catch (err) {
    logger.error('closePoll error:', err);
    return sendError(res, 'SERVER_ERROR', 'Failed to end the poll');
  }
};

/** Host: optional picture for an option (e.g. two logos to compare). */
const uploadPollImage = async (req, res) => {
  try {
    const { event, page, error } = await loadEventAndPage(req.params.eventId);
    if (error) return sendError(res, error[0], error[1]);
    const viewer = await resolveViewer(event, page, req.user._id);
    if (!viewer.host) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only hosts can add poll images');
    }
    const file = req.file;
    if (!file) return sendError(res, 'VALIDATION_FAILED', 'No image file provided');
    const extension = file.originalname?.split('.').pop() || 'jpg';
    const storageKey = buildMediaKey({
      type: 'quiz-question',
      userId: req.user._id.toString(),
      entityId: String(event._id),
      filename: file.originalname || 'poll.jpg',
      extension,
    });
    await uploadObject(file.buffer, storageKey, file.mimetype);
    const signedUrl = await generateSignedUrl(storageKey, 'IMAGE');
    return sendSuccess(res, 200, 'Poll image uploaded', { storageKey, signedUrl: signedUrl || '' });
  } catch (err) {
    logger.error('uploadPollImage error:', err);
    return sendError(res, 'SERVER_ERROR', 'Failed to upload the image');
  }
};

module.exports = { getCurrentPoll, createPoll, votePoll, closePoll, uploadPollImage };
