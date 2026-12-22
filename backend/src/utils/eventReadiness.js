/**
 * Host-facing "is this event actually ready?" checks (everything except quiz questions, which
 * have their own hold/release flow in quizAvailability.js).
 *
 * Why: a host can forget a prerequisite (turn scoring on, get anyone to join…) and participants
 * then hit a dead end. These checks let us tell the HOST early, and give participants a clear
 * "waiting for the host" message instead of a bare error.
 *
 * Pure — no DB. Callers pass the facts.
 *
 * Scoring: a host may deliberately create a NON-quiz event with scoring off (a plain meet-up), so a
 * disabled competition is only a problem for quiz events (a quiz without scoring has no results).
 * A MISSING competition record is always a problem — it means setup after create never finished.
 *
 * Judges are intentionally NOT checked: the event host and community managers can always score
 * (see canJudgeCompetition), so "no judges" is never a dead end.
 */

const READINESS_COPY = {
  scoringBefore:
    'Scoring is not turned on yet, so members cannot submit entries or appear on the leaderboard once the event starts. Turn it on from Manage event.',
  scoringLive:
    'The event is live but scoring is off, so members cannot submit entries or appear on the leaderboard. Turn it on from Manage event.',
  participantWaiting:
    "The host hasn't opened entries yet. We'll let you know the moment they do.",
  scoringMissing:
    "Scoring isn't set up yet, so members can't submit entries or appear on the leaderboard. Open Manage event and choose how entries are ranked.",
  noParticipants:
    'The event has started but nobody has joined. Registration closed at the start time — you can cancel the event or share it for the next one.',
};

/**
 * @param {object} p
 * @param {object} p.event            published event (startsAt, endsAt, status)
 * @param {object|null} p.competition competition doc (or null)
 * @param {number} p.registrationCount active registrations
 * @param {boolean} [p.isQuiz]       quiz-only event
 * @param {number} [p.now]
 * @returns {{code:string, severity:'warn'|'info', title:string, message:string, action:string|null}[]}
 */
function eventReadiness({ event, competition, registrationCount = 0, isQuiz = false, now = Date.now() }) {
  const issues = [];
  if (!event || event.status !== 'published') return issues;
  const startMs = new Date(event.startsAt).getTime();
  const endMs = event.endsAt ? new Date(event.endsAt).getTime() : null;
  if (!Number.isFinite(startMs)) return issues;
  const ended = endMs != null && now > endMs;
  const started = now >= startMs;
  if (ended) return issues;

  const scoringMissing = !competition;
  const scoringOffQuiz = !!competition && competition.enabled !== true && isQuiz;
  if (scoringMissing || scoringOffQuiz) {
    issues.push({
      code: 'scoring_not_started',
      severity: 'warn',
      title: started ? 'Scoring is off while your event is live' : 'Scoring is not turned on',
      message: scoringMissing
        ? READINESS_COPY.scoringMissing
        : started
          ? READINESS_COPY.scoringLive
          : READINESS_COPY.scoringBefore,
      action: 'start_competition',
    });
  }

  if (started && now >= startMs + 10 * 60 * 1000 && registrationCount === 0) {
    issues.push({
      code: 'no_participants',
      severity: 'info',
      title: 'Nobody has joined yet',
      message: READINESS_COPY.noParticipants,
      action: null,
    });
  }
  return issues;
}

module.exports = { eventReadiness, READINESS_COPY };
