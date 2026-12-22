const {
  snapshotEvent,
  diffEvent,
  composeChangeMessage,
  composeNotification,
  changeToken,
} = require('../utils/eventChangeMessages');

const base = () => ({
  title: 'Quiz Night',
  description: 'Fun quiz',
  startsAt: '2027-01-12T12:30:00.000Z',
  endsAt: '2027-01-12T14:30:00.000Z',
  timezone: 'Asia/Kolkata',
  location: { address: 'Hall A' },
  maxParticipants: 50,
  participationMode: 'individual',
  teamSize: null,
  visibility: 'members',
  registrationOpen: true,
  status: 'published',
  allowedEntryMedia: ['post'],
  entryQuotaMode: 'per_type',
  maxEntriesTotal: 1,
  maxEntriesByType: { post: 2 },
  prizesEnabled: true,
  prizeCurrency: 'INR',
  prizePlaces: [{ place: 1, amount: 500 }],
  rulesEnabled: true,
  rulesText: 'Be nice',
});

const run = (mutate, hasStarted = false) => {
  const before = base();
  const after = base();
  mutate(after);
  const d = diffEvent(snapshotEvent(before), snapshotEvent(after));
  return {
    ...d,
    before: snapshotEvent(before),
    after: snapshotEvent(after),
    text: composeChangeMessage({
      title: after.title,
      ...d,
      hasStarted,
      actorName: 'Asha',
    }),
  };
};

describe('event change announcements', () => {
  it('says nothing when nothing changed', () => {
    const r = run(() => {});
    expect(r.lines).toEqual([]);
    expect(r.text).toBeNull();
  });

  it('ignores legacy quota shape and whitespace-only edits', () => {
    const r = run((e) => {
      e.title = '  Quiz Night ';
      e.maxEntriesByType = { post: 2, short: 9 };
      e.maxEntriesTotal = 7;
    });
    expect(r.lines).toEqual([]);
  });

  it('announces a time change with old → new, the shift, and a plan-accordingly line', () => {
    const r = run((e) => {
      e.startsAt = '2027-01-12T15:30:00.000Z';
      e.endsAt = '2027-01-12T17:30:00.000Z';
    });
    expect(r.kinds).toContain('schedule');
    expect(r.text).toMatch(/Event update · Quiz Night/);
    expect(r.text).toMatch(/Starts: .*→.*\(3 hours later\)/);
    expect(r.text).toMatch(/Ends: .*→/);
    expect(r.text).toMatch(/\n— Asha$/);
  });

  it('shows venue, capacity and registration changes', () => {
    const r = run((e) => {
      e.location = { address: 'Hall B' };
      e.maxParticipants = null;
      e.registrationOpen = false;
    });
    expect(r.text).toMatch(/Venue: Hall A → Hall B/);
    expect(r.text).toMatch(/Max participants: 50 → unlimited/);
    expect(r.text).toMatch(/Registration: closed/);
  });

  it('uses the live-update wording once the event has started', () => {
    const r = run((e) => {
      e.location = { address: 'Hall B' };
    }, true);
    expect(r.text).toMatch(/Live update · Quiz Night/);
    expect(r.text).not.toMatch(/patience|already started/);
    expect(r.text).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it('announces prizes, rules and cancellation', () => {
    const prizes = run((e) => {
      e.prizePlaces = [
        { place: 1, amount: 700 },
        { place: 2, amount: 300 },
      ];
    });
    expect(prizes.text).toMatch(/Prizes: 1st ₹700 · 2nd ₹300/);
    expect(run((e) => (e.rulesText = 'New rules')).text).toMatch(/Rules: updated/);
    const cancelled = run((e) => (e.status = 'cancelled'));
    expect(cancelled.text).toMatch(/Event cancelled · Quiz Night/);
  });

  it('builds matching notification copy and a stable token', () => {
    const r = run((e) => {
      e.startsAt = '2027-01-12T15:30:00.000Z';
    });
    const note = composeNotification({ title: 'Quiz Night', ...r, hasStarted: false });
    expect(note.title).toBe('Event time changed');
    expect(note.body).toMatch(/Quiz Night now starts .* \(was .*\)\. Please plan accordingly\./);
    expect(changeToken(r.lines)).toBe(changeToken(r.lines));
    expect(changeToken(r.lines)).not.toBe(changeToken(['x']));
    expect(composeNotification({ title: 'x', kinds: ['description'], lines: ['d'] })).toBeNull();
  });
});
