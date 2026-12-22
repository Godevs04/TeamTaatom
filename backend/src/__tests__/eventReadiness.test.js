const fs = require('fs');
const path = require('path');
const { eventReadiness, READINESS_COPY } = require('../utils/eventReadiness');

const HOUR = 3600 * 1000;
const NOW = Date.UTC(2027, 0, 12, 12, 0, 0);
const ev = (startOffsetH, extra = {}) => ({
  status: 'published',
  startsAt: new Date(NOW + startOffsetH * HOUR).toISOString(),
  endsAt: new Date(NOW + (startOffsetH + 3) * HOUR).toISOString(),
  ...extra,
});
const codes = (p) => eventReadiness({ now: NOW, ...p }).map((i) => i.code);

describe('event readiness (host setup checks)', () => {
  it('is quiet for a healthy event', () => {
    expect(codes({ event: ev(-1), competition: { enabled: true }, registrationCount: 5 })).toEqual([]);
  });

  it('flags missing or disabled scoring, before and during the event', () => {
    expect(codes({ event: ev(2), competition: null, registrationCount: 3 })).toEqual(['scoring_not_started']);
    expect(
      codes({ event: ev(-1), competition: { enabled: false }, registrationCount: 3, isQuiz: true })
    ).toEqual(['scoring_not_started']);
    const live = eventReadiness({
      now: NOW,
      event: ev(-1),
      competition: { enabled: false },
      registrationCount: 1,
      isQuiz: true,
    })[0];
    expect(live.message).toBe(READINESS_COPY.scoringLive);
    expect(live.action).toBe('start_competition');
  });

  it('respects a deliberate scoring-off choice on non-quiz events, but not a missing record', () => {
    expect(codes({ event: ev(-1), competition: { enabled: false }, registrationCount: 3 })).toEqual([]);
    expect(codes({ event: ev(-1), competition: null, registrationCount: 3 })).toEqual(['scoring_not_started']);
    const missing = eventReadiness({ now: NOW, event: ev(2), competition: null, registrationCount: 0 })[0];
    expect(missing.message).toBe(READINESS_COPY.scoringMissing);
  });

  it('only flags "nobody joined" once the event is live for a while', () => {
    expect(codes({ event: ev(2), competition: { enabled: true }, registrationCount: 0 })).toEqual([]);
    expect(codes({ event: ev(-0.05), competition: { enabled: true }, registrationCount: 0 })).toEqual([]);
    expect(codes({ event: ev(-1), competition: { enabled: true }, registrationCount: 0 })).toEqual([
      'no_participants',
    ]);
  });

  it('ignores cancelled, ended and invalid events', () => {
    expect(codes({ event: ev(-1, { status: 'cancelled' }), competition: null })).toEqual([]);
    expect(codes({ event: ev(-10), competition: null })).toEqual([]);
    expect(codes({ event: { status: 'published', startsAt: 'nope' }, competition: null })).toEqual([]);
  });
});

describe('readiness wiring (source guards)', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  it('exposes the endpoint and polls for setup problems', () => {
    expect(read('routes/connectRoutes.js')).toMatch(/events\/:eventId\/readiness/);
    expect(read('jobs/eventReminderPoll.js')).toMatch(/pollEventSetup/);
  });
  it('quiz start tells participants to wait when the host turned scoring off', () => {
    expect(read('controllers/communityController.js')).toMatch(/participantWaiting/);
  });
  it('re-enabling scoring after the start notifies registrants', () => {
    expect(read('controllers/communityController.js')).toMatch(/changeKind: 'competition_enabled'/);
  });
});
