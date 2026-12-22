const fs = require('fs');
const path = require('path');
const {
  validatePollInput,
  pollEndState,
  buildResults,
  composeLaunchMessage,
  composeResultMessage,
} = require('../utils/livePoll');

describe('live poll input', () => {
  it('accepts a two-option poll and labels the options A/B', () => {
    const r = validatePollInput({
      question: '  Which logo do you like more? ',
      options: [{ text: 'Logo A' }, { text: 'Logo B', imageKey: 'k/b.jpg' }, { text: '' }],
      durationSec: 300,
    });
    expect(r.ok).toBe(true);
    expect(r.value.question).toBe('Which logo do you like more?');
    expect(r.value.options.map((o) => [o.key, o.text, o.image])).toEqual([
      ['A', 'Logo A', ''],
      ['B', 'Logo B', 'k/b.jpg'],
    ]);
    expect(r.value.durationSec).toBe(300);
  });

  it('rejects empty questions, too few / too many / duplicate options and odd timers', () => {
    expect(validatePollInput({ question: '', options: ['a', 'b'] }).ok).toBe(false);
    expect(validatePollInput({ question: 'q', options: ['only'] }).ok).toBe(false);
    expect(validatePollInput({ question: 'q', options: ['a', 'b', 'c', 'd', 'e'] }).ok).toBe(false);
    expect(validatePollInput({ question: 'q', options: ['Same', ' same '] }).ok).toBe(false);
    expect(validatePollInput({ question: 'q', options: ['a', 'b'], durationSec: 7 }).ok).toBe(false);
    expect(validatePollInput({ question: 'x'.repeat(141), options: ['a', 'b'] }).ok).toBe(false);
    expect(validatePollInput({ question: 'q', options: ['a', 'b'] }).value.durationSec).toBeNull();
  });
});

describe('live poll lifecycle', () => {
  const NOW = Date.UTC(2027, 0, 12, 12, 0, 0);
  const live = (extra = {}) => ({ status: 'live', closesAt: null, ...extra });
  const event = { status: 'published', endsAt: new Date(NOW + 3600e3).toISOString() };

  it('stays open until the timer, the event end, or the host closes it', () => {
    expect(pollEndState(live(), event, NOW)).toBeNull();
    expect(pollEndState(live({ closesAt: new Date(NOW - 1) }), event, NOW)).toBe('timer');
    expect(pollEndState(live(), event, NOW + 2 * 3600e3)).toBe('event_ended');
    expect(pollEndState(live(), { ...event, status: 'cancelled' }, NOW)).toBe('event_ended');
    expect(pollEndState({ status: 'closed', closeReason: 'host' }, event, NOW)).toBe('host');
  });
});

describe('live poll results', () => {
  const options = [
    { key: 'A', text: 'Logo A' },
    { key: 'B', text: 'Logo B' },
  ];
  it('computes votes, percentages and the winner', () => {
    const r = buildResults(options, { A: 31, B: 19 });
    expect(r.total).toBe(50);
    expect(r.rows.map((x) => x.percent)).toEqual([62, 38]);
    expect(r.winnerKeys).toEqual(['A']);
  });
  it('handles no votes and ties', () => {
    expect(buildResults(options, {}).winnerKeys).toEqual([]);
    expect(buildResults(options, { A: 2, B: 2 }).winnerKeys).toEqual(['A', 'B']);
  });
  it('writes minimal chat messages the chat card can render', () => {
    const launch = composeLaunchMessage({
      eventTitle: 'IAM',
      question: 'Which logo?',
      options: [
        { key: 'A', text: 'Logo A' },
        { key: 'B', text: 'Logo B' },
      ],
      durationSec: 300,
      actorName: 'Asha',
    });
    expect(launch).toBe(
      'Live poll · IAM\nQuestion: Which logo?\nA: Logo A\nB: Logo B\nOpen for: 5 min\n— Asha'
    );
    const result = composeResultMessage({
      eventTitle: 'IAM',
      question: 'Which logo?',
      results: buildResults(options, { A: 31, B: 19 }),
    });
    expect(result).toMatch(/Poll result · IAM/);
    expect(result).toMatch(/A: Logo A — 62% \(31\)/);
    expect(result).toMatch(/Winner: Logo A/);
    expect(composeResultMessage({ eventTitle: 'IAM', question: 'q', results: buildResults(options, {}) })).toMatch(
      /Votes: none/
    );
    expect(launch + result).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe('live poll wiring (source guards)', () => {
  const read = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
  it('is routed, one-live-per-event, and posts the result once', () => {
    const routes = read('routes/connectRoutes.js');
    ['polls/current', 'polls/:pollId/vote', 'polls/:pollId/close'].forEach((p) => expect(routes).toContain(p));
    expect(read('models/CommunityEventPoll.js')).toMatch(/partialFilterExpression: \{ status: 'live' \}/);
    expect(read('models/CommunityEventPollVote.js')).toMatch(/\{ pollId: 1, userId: 1 \}, \{ unique: true \}/);
    expect(read('controllers/eventPollController.js')).toMatch(/resultPostedAt: null/);
  });
});
