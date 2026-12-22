/**
 * Polls community events / competitions and sends reminder pushes:
 * - Event start T-24h and T-1h → community_event_reminder
 * - Competition submissions close T-2h → community_competition_closing
 *
 * Idempotent via remindersSent flags on the documents.
 */
const CommunityEvent = require('../models/CommunityEvent');
const CommunityEventCompetition = require('../models/CommunityEventCompetition');
const CommunityEventRegistration = require('../models/CommunityEventRegistration');
const ConnectPage = require('../models/ConnectPage');
const { notifyUsersOnce } = require('../utils/notifyOnce');
const CommunityEventQuizQuestion = require('../models/CommunityEventQuizQuestion');
const { isQuizOnlyMedia } = require('../utils/communityEventUpload');
const { quizAvailability, QUIZ_GRACE_MS, QUIZ_COPY } = require('../utils/quizAvailability');
const { eventReadiness } = require('../utils/eventReadiness');
const {
  eventStaffRecipientIds,
  appendSystemChatMessage,
  notifyRecipients,
} = require('../utils/adminCommunityModeration');
const logger = require('../utils/logger');

const POLL_INTERVAL_MS = 5 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_RECIPIENTS = 200;

async function notifyRegistrants({
  event,
  pageName,
  type,
  title,
  body,
  kind,
  changeKind,
}) {
  const cursor = CommunityEventRegistration.find({
    eventId: event._id,
    status: 'active',
    userId: { $ne: null },
  })
    .select('userId')
    .sort({ _id: 1 })
    .lean()
    .cursor();

  // Process ALL recipients in chunks of MAX_RECIPIENTS (never silently drop)
  let chunk = [];
  for await (const reg of cursor) {
    chunk.push(reg);
    if (chunk.length >= MAX_RECIPIENTS) {
      await notifyRegistrantChunk({
        event,
        pageName,
        type,
        title,
        body,
        kind,
        changeKind,
        regs: chunk,
      });
      chunk = [];
    }
  }
  if (chunk.length) {
    await notifyRegistrantChunk({
      event,
      pageName,
      type,
      title,
      body,
      kind,
      changeKind,
      regs: chunk,
    });
  }
}

async function notifyRegistrantChunk({ event, pageName, type, title, body, kind, changeKind, regs }) {
  const userIds = [
    ...new Set(regs.map((reg) => String(reg.userId?._id || reg.userId || '')).filter(Boolean)),
  ];
  await notifyUsersOnce({
    type,
    fromUser: event.createdBy,
    userIds,
    metadata: {
      kind,
      changeKind: changeKind || kind,
      connectPageId: event.connectPageId.toString(),
      eventId: event._id.toString(),
      pageName,
      eventTitle: event.title,
      message: body.replace(/^[^ ]+ /, ''),
    },
    title,
    body,
    data: {
      connectPageId: event.connectPageId.toString(),
      eventId: event._id.toString(),
      pageName,
      eventTitle: event.title,
      kind,
      changeKind: changeKind || kind,
    },
  });
}


/** "about 3 hours" / "about 40 minutes" */
function humanUntil(ms) {
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins >= 90) return `about ${Math.round(mins / 60)} hours`;
  if (mins >= 60) return 'about 1 hour';
  return `about ${mins} minute${mins === 1 ? '' : 's'}`;
}

// Biggest tier first. The current tier is the smallest one that still covers the time left.
const QUIZ_MISSING_TIERS = [
  { key: 'quizMissing24h', thresholdMs: 25 * HOUR_MS },
  { key: 'quizMissing1h', thresholdMs: 75 * 60 * 1000 },
  { key: 'quizMissing10m', thresholdMs: 15 * 60 * 1000 },
];

async function markReminder(eventId, keys) {
  const $set = {};
  const now = new Date();
  keys.forEach((k) => {
    $set[`remindersSent.${k}`] = now;
  });
  await CommunityEvent.updateOne({ _id: eventId }, { $set });
}

/**
 * Quiz events with no questions:
 *  - before start: nudge the hosts (≈24h, 1h, 10 min)
 *  - just started: tell hosts the quiz goes on hold in N minutes
 *  - grace over: put it on hold, tell participants (push + chat) and hosts once
 * Idempotent via remindersSent flags.
 */
async function pollQuizReadiness(now = Date.now()) {
  const events = await CommunityEvent.find({
    status: 'published',
    allowedEntryMedia: 'quiz',
    startsAt: { $gte: new Date(now - 7 * 24 * HOUR_MS), $lte: new Date(now + 25 * HOUR_MS) },
  }).limit(200);

  for (const event of events) {
    try {
      if (!isQuizOnlyMedia(event.allowedEntryMedia)) continue;
      const count = await CommunityEventQuizQuestion.countDocuments({ eventId: event._id });
      if (count > 0) continue;
      const reminders = event.remindersSent || {};
      const startMs = new Date(event.startsAt).getTime();
      const msUntil = startMs - now;
      const page = await ConnectPage.findById(event.connectPageId).select('name').lean();
      const pageName = page?.name || 'community';
      const staffIds = await eventStaffRecipientIds(page || { _id: event.connectPageId }, event);
      const meta = {
        connectPageId: String(event.connectPageId),
        eventId: String(event._id),
        pageName,
        eventTitle: event.title,
      };
      const state = quizAvailability(event, 0, now).state;

      if (state === 'scheduled') {
        // Smallest tier that still covers the time left (tiers are ordered largest → smallest).
        let current = -1;
        QUIZ_MISSING_TIERS.forEach((t, i) => {
          if (msUntil <= t.thresholdMs) current = i;
        });
        if (current >= 0 && !reminders[QUIZ_MISSING_TIERS[current].key]) {
          const body = `${event.title} starts in ${humanUntil(
            msUntil
          )}, but no quiz questions have been added yet. Add them from Manage event → Quiz so participants can start on time.`;
          await notifyRecipients({
            recipientIds: staffIds,
            type: 'community_event_reminder',
            title: 'Quiz questions missing',
            body,
            metadata: { ...meta, kind: 'community_event_reminder', changeKind: QUIZ_MISSING_TIERS[current].key },
          });
          await markReminder(
            event._id,
            QUIZ_MISSING_TIERS.slice(0, current + 1).map((t) => t.key)
          );
          logger.info(`Quiz missing reminder (${QUIZ_MISSING_TIERS[current].key}) for ${event._id}`);
        }
      } else if (state === 'preparing') {
        if (!reminders.quizStartedEmpty) {
          const minsLeft = Math.max(1, Math.ceil((startMs + QUIZ_GRACE_MS - now) / 60000));
          await notifyRecipients({
            recipientIds: staffIds,
            type: 'community_event_reminder',
            title: 'Your quiz has started with no questions',
            body: `${event.title} has started but has no questions. Add them within ${minsLeft} min or the quiz goes on hold for participants.`,
            metadata: { ...meta, kind: 'community_event_reminder', changeKind: 'quizStartedEmpty' },
          });
          await markReminder(event._id, ['quizStartedEmpty']);
        }
      } else if (state === 'on_hold' && !reminders.quizHold) {
        const holdBody = `${event.title}: ${QUIZ_COPY.onHoldParticipant}`;
        await notifyRegistrants({
          event,
          pageName,
          type: 'community_event_settings_updated',
          title: 'Quiz on hold',
          body: holdBody,
          kind: 'community_event_settings_updated',
          changeKind: 'quiz_on_hold',
        });
        await notifyRecipients({
          recipientIds: staffIds,
          type: 'community_event_reminder',
          title: 'Your quiz is on hold',
          body: `${event.title} is on hold — participants are waiting. Add the questions, then tap Release quiz in Manage event.`,
          metadata: { ...meta, kind: 'community_event_reminder', changeKind: 'quizHold' },
        });
        const chatText = `Quiz on hold · ${event.title}\n${QUIZ_COPY.onHoldParticipant}`;
        await appendSystemChatMessage(event.announcementChatId, chatText);
        await appendSystemChatMessage(event.chatId, chatText);
        await markReminder(event._id, ['quizStartedEmpty', 'quizHold']);
        logger.info(`Quiz put on hold for ${event._id}`);
      }
    } catch (err) {
      logger.warn(`pollQuizReadiness failed for ${event._id}:`, err?.message || err);
    }
  }
}

/**
 * Setup problems that strand participants (scoring never turned on, nobody joined): tell the hosts
 * once each, before the event (last hour) or as soon as we notice while it is live.
 */
async function pollEventSetup(now = Date.now()) {
  const events = await CommunityEvent.find({
    status: 'published',
    startsAt: { $gte: new Date(now - 7 * 24 * HOUR_MS), $lte: new Date(now + HOUR_MS) },
  }).limit(200);

  for (const event of events) {
    try {
      const reminders = event.remindersSent || {};
      if (reminders.setupScoring && reminders.setupNoParticipants) continue;
      const [competition, registrationCount] = await Promise.all([
        CommunityEventCompetition.findOne({ eventId: event._id }).lean(),
        CommunityEventRegistration.countDocuments({ eventId: event._id, status: 'active' }),
      ]);
      const issues = eventReadiness({
        event,
        competition,
        registrationCount,
        isQuiz: isQuizOnlyMedia(event.allowedEntryMedia),
        now,
      });
      if (!issues.length) continue;
      const page = await ConnectPage.findById(event.connectPageId).select('name').lean();
      const pageName = page?.name || 'community';
      const staffIds = await eventStaffRecipientIds(page || { _id: event.connectPageId }, event);
      const meta = {
        connectPageId: String(event.connectPageId),
        eventId: String(event._id),
        pageName,
        eventTitle: event.title,
      };
      for (const issue of issues) {
        const flag = issue.code === 'scoring_not_started' ? 'setupScoring' : 'setupNoParticipants';
        if (reminders[flag]) continue;
        await notifyRecipients({
          recipientIds: staffIds,
          type: 'community_event_reminder',
          title: issue.title,
          body: `${event.title}: ${issue.message}`,
          metadata: { ...meta, kind: 'community_event_reminder', changeKind: flag },
        });
        await markReminder(event._id, [flag]);
        logger.info(`Event setup nudge (${flag}) for ${event._id}`);
      }
    } catch (err) {
      logger.warn(`pollEventSetup failed for ${event._id}:`, err?.message || err);
    }
  }
}

const pollEventReminders = async () => {
  try {
    const now = Date.now();

    // --- Event start reminders ---
    const upcoming = await CommunityEvent.find({
      status: 'published',
      startsAt: {
        $gte: new Date(now),
        $lte: new Date(now + 25 * HOUR_MS),
      },
    }).limit(100);

    for (const event of upcoming) {
      const msUntil = new Date(event.startsAt).getTime() - now;
      const page = await ConnectPage.findById(event.connectPageId).select('name').lean();
      const pageName = page?.name || 'community';
      const reminders = event.remindersSent || {};

      // T-24h window: between 23h and 25h before start
      if (
        !reminders.start24h &&
        msUntil <= 25 * HOUR_MS &&
        msUntil > 23 * HOUR_MS
      ) {
        await notifyRegistrants({
          event,
          pageName,
          type: 'community_event_reminder',
          title: 'Event tomorrow',
          body: `${event.title} starts in about 24 hours`,
          kind: 'community_event_reminder',
          changeKind: 'start24h',
        });
        event.remindersSent = { ...reminders, start24h: new Date() };
        await event.save();
        logger.info(`Event reminder 24h sent for ${event._id}`);
      }

      // T-1h window: between 45m and 75m before start
      if (
        !reminders.start1h &&
        msUntil <= 75 * 60 * 1000 &&
        msUntil > 45 * 60 * 1000
      ) {
        await notifyRegistrants({
          event,
          pageName,
          type: 'community_event_reminder',
          title: 'Event starting soon',
          body: `${event.title} starts in about 1 hour`,
          kind: 'community_event_reminder',
          changeKind: 'start1h',
        });
        event.remindersSent = {
          ...(event.remindersSent || {}),
          start1h: new Date(),
        };
        await event.save();
        logger.info(`Event reminder 1h sent for ${event._id}`);
      }
    }

    // --- Competition submissions closing T-2h ---
    const closingComps = await CommunityEventCompetition.find({
      enabled: true,
      submissionsOpen: true,
      frozen: false,
      endsAt: {
        $gte: new Date(now),
        $lte: new Date(now + 2.5 * HOUR_MS),
      },
      $or: [
        { 'remindersSent.submissions2h': null },
        { 'remindersSent.submissions2h': { $exists: false } },
        { remindersSent: { $exists: false } },
      ],
    }).limit(50);

    for (const competition of closingComps) {
      const msUntil = new Date(competition.endsAt).getTime() - now;
      if (msUntil > 2.25 * HOUR_MS || msUntil <= 1.75 * HOUR_MS) continue;

      const event = await CommunityEvent.findById(competition.eventId);
      if (!event || event.status === 'cancelled') continue;
      const page = await ConnectPage.findById(event.connectPageId).select('name').lean();
      const pageName = page?.name || 'community';

      await notifyRegistrants({
        event,
        pageName,
        type: 'community_competition_closing',
        title: 'Submissions closing soon',
        body: `Competition for ${event.title} closes in about 2 hours`,
        kind: 'community_competition_closing',
        changeKind: 'submissions2h',
      });
      competition.remindersSent = {
        ...(competition.remindersSent || {}),
        submissions2h: new Date(),
      };
      await competition.save();
      logger.info(`Competition closing reminder sent for ${competition._id}`);
    }
  } catch (err) {
    logger.error('Event reminder poll failed:', err);
  }
  await pollQuizReadiness().catch((err) => logger.error('Quiz readiness poll failed:', err));
  await pollEventSetup().catch((err) => logger.error('Event setup poll failed:', err));
};

const startEventReminderPollJob = () => {
  setInterval(pollEventReminders, POLL_INTERVAL_MS);
  // Kick once shortly after boot
  setTimeout(pollEventReminders, 20_000).unref?.();
  logger.info('Event reminder poll job started (runs every 5 minutes)');
};

module.exports = { startEventReminderPollJob, pollEventReminders, pollQuizReadiness, pollEventSetup };
