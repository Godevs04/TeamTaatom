/**
 * Quiz readiness for quiz-only events.
 *
 *  scheduled → before the start time
 *  preparing → started, no questions yet, still inside the grace window (host is finishing up)
 *  on_hold   → grace over and the host has not published questions (or published them late and
 *              has not released yet). Participants wait; nothing is lost.
 *  live      → participants can take the quiz
 *
 * Quizzes whose questions exist by the end of the grace window go live automatically. Anything
 * later needs an explicit host "Release". Events created before this feature (questions present,
 * no timestamps) are treated as live so nothing already running changes.
 *
 * Pure functions: no DB, no clock except the `now` argument.
 */

const QUIZ_GRACE_MS = 10 * 60 * 1000;

function toMs(v) {
  if (!v) return null;
  const ms = new Date(v).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/**
 * @param {object} event  startsAt, quizFirstQuestionsAt, quizReleasedAt
 * @param {number} questionCount  authoritative number of saved questions
 * @param {number} [now]
 * @returns {{ state: 'scheduled'|'preparing'|'on_hold'|'live', hasQuestions: boolean,
 *   readyToRelease: boolean, graceEndsAt: number|null, missingQuestions: boolean }}
 */
function quizAvailability(event, questionCount, now = Date.now()) {
  const startMs = toMs(event?.startsAt);
  const graceEnds = startMs == null ? null : startMs + QUIZ_GRACE_MS;
  const hasQuestions = Number(questionCount) > 0;
  const base = {
    hasQuestions,
    graceEndsAt: graceEnds,
    missingQuestions: !hasQuestions,
    readyToRelease: false,
  };

  if (startMs == null || now < startMs) return { ...base, state: 'scheduled' };
  if (toMs(event?.quizReleasedAt) != null) return { ...base, state: 'live' };

  if (!hasQuestions) {
    return { ...base, state: now < graceEnds ? 'preparing' : 'on_hold' };
  }

  const firstAt = toMs(event?.quizFirstQuestionsAt);
  // Legacy events (no timestamp) or questions that were ready in time → live.
  if (firstAt == null || firstAt <= graceEnds) return { ...base, state: 'live' };
  // Questions arrived after the grace window → wait for an explicit release.
  return { ...base, state: 'on_hold', readyToRelease: true };
}

/** Can the host still add / edit questions? */
function canEditQuizQuestions(event, questionCount, now = Date.now()) {
  const { state } = quizAvailability(event, questionCount, now);
  return state === 'scheduled' || state === 'preparing' || state === 'on_hold';
}

/** Friendly copy shared by API errors, chat lines, and clients. */
const QUIZ_COPY = {
  preparing:
    'The quiz is about to begin — the host is finishing the last setup. Please check back in a few minutes.',
  onHoldParticipant:
    "The host hasn't published the questions yet. We'll let you know the moment it opens — the end time moves out, so no time is lost.",
  onHoldReadyParticipant:
    'The host has added the questions and will release the quiz shortly. We will notify you as soon as it opens.',
  scheduled: 'The quiz opens at the event start time.',
};

module.exports = {
  QUIZ_GRACE_MS,
  quizAvailability,
  canEditQuizQuestions,
  QUIZ_COPY,
};
