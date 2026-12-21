/**
 * Event form validation (title / description / venue / capacity / schedule bounds).
 * The same rules are mirrored in frontend/utils/eventValidation.ts and web/lib/event-validation.ts.
 */

const {
  EVENT_LIMITS,
  validateEventTitle,
  validateEventDescription,
  validateEventLocation,
  validateMaxParticipantsInput,
  validateEventScheduleBounds,
} = require('../utils/communityLimits');

describe('validateEventTitle', () => {
  it.each([',', ';', ',;', '   ', '...', '--', '!!!', 'A,'])('rejects %j', (value) => {
    expect(validateEventTitle(value).ok).toBe(false);
  });

  it('rejects empty / missing', () => {
    expect(validateEventTitle('').ok).toBe(false);
    expect(validateEventTitle(undefined).ok).toBe(false);
  });

  it('rejects too short and too long', () => {
    expect(validateEventTitle('ab').ok).toBe(false);
    expect(validateEventTitle('x'.repeat(EVENT_LIMITS.TITLE_MAX + 1)).ok).toBe(false);
  });

  it('accepts real titles and collapses whitespace', () => {
    expect(validateEventTitle('  Quiz   Night  ')).toEqual({ ok: true, value: 'Quiz Night' });
    expect(validateEventTitle('Photo walk 2026!').ok).toBe(true);
    expect(validateEventTitle('क्विज़ रात').ok).toBe(true);
  });
});

describe('optional text', () => {
  it('allows empty description and venue', () => {
    expect(validateEventDescription('')).toEqual({ ok: true, value: '' });
    expect(validateEventLocation(undefined)).toEqual({ ok: true, value: '' });
  });

  it('rejects symbol-only description / venue', () => {
    expect(validateEventDescription(',;').ok).toBe(false);
    expect(validateEventLocation('---').ok).toBe(false);
  });

  it('enforces max lengths', () => {
    expect(validateEventDescription('a'.repeat(EVENT_LIMITS.DESCRIPTION_MAX + 1)).ok).toBe(false);
    expect(validateEventLocation('a'.repeat(EVENT_LIMITS.LOCATION_MAX + 1)).ok).toBe(false);
  });
});

describe('validateMaxParticipantsInput', () => {
  it('blank means unlimited', () => {
    expect(validateMaxParticipantsInput('')).toEqual({ ok: true, value: null });
    expect(validateMaxParticipantsInput(null)).toEqual({ ok: true, value: null });
  });

  it('accepts whole numbers in range', () => {
    expect(validateMaxParticipantsInput('25')).toEqual({ ok: true, value: 25 });
  });

  it.each(['0', '-3', '2.5', 'abc', '1e9', String(EVENT_LIMITS.MAX_PARTICIPANTS_MAX + 1)])(
    'rejects %j',
    (value) => {
      expect(validateMaxParticipantsInput(value).ok).toBe(false);
    }
  );
});

describe('validateEventScheduleBounds', () => {
  const now = Date.UTC(2026, 11, 21);
  const day = 24 * 60 * 60 * 1000;

  it('accepts a normal schedule', () => {
    expect(validateEventScheduleBounds(new Date(now + day), new Date(now + 2 * day), now)).toBeNull();
  });

  it('rejects absurd duration and far-future start', () => {
    expect(
      validateEventScheduleBounds(new Date(now + day), new Date(now + 400 * day), now)
    ).toMatch(/at most 365 days/);
    expect(
      validateEventScheduleBounds(new Date(now + 800 * day), new Date(now + 801 * day), now)
    ).toMatch(/2 years/);
  });

  it('rejects invalid dates', () => {
    expect(validateEventScheduleBounds('nope', 'nope', now)).toMatch(/valid dates/);
  });
});
