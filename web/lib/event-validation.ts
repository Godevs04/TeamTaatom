/**
 * Create / edit event form validation.
 *
 * Mirrors backend/src/utils/communityLimits.js and frontend/utils/eventValidation.ts —
 * keep limits and wording identical. Pure functions (no React) so they are easy to test.
 */

export const EVENT_LIMITS = {
  TITLE_MIN: 3,
  TITLE_MAX: 120,
  DESCRIPTION_MAX: 2000,
  LOCATION_MAX: 200,
  RULES_MAX: 4000,
  MAX_PARTICIPANTS_MAX: 100000,
  TEAM_SIZE_MIN: 2,
  TEAM_SIZE_MAX: 50,
  PRIZE_MAX: 100_000_000,
  MAX_DURATION_DAYS: 365,
  MAX_ADVANCE_DAYS: 730,
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

export type EventFormStep = 0 | 1 | 2;
// `error` / `message` are optional-undefined on the ok branch so callers can read them
// without narrowing (the app tsconfig is not strict).
export type FieldCheck =
  | { ok: true; value: string; error?: undefined }
  | { ok: false; error: string; value?: undefined };
export type NumberCheck =
  | { ok: true; value: number | null; error?: undefined }
  | { ok: false; error: string; value?: undefined };
export type StepFailure = { ok: false; step: EventFormStep; message: string };
export type StepCheck = { ok: true; step?: undefined; message?: undefined } | StepFailure;

/** Letters/digits in any script — punctuation-only input like ",;" has none. */
export function countAlphanumeric(value: string): number {
  const m = String(value || '').match(/[\p{L}\p{N}]/gu);
  return m ? m.length : 0;
}

/** Trim and collapse runs of whitespace. */
export function collapseWhitespace(value: string): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

export function validateEventTitle(raw: string): FieldCheck {
  const value = collapseWhitespace(raw);
  if (!value) return { ok: false, error: 'Add an event title.' };
  if (value.length < EVENT_LIMITS.TITLE_MIN) {
    return { ok: false, error: `Title needs at least ${EVENT_LIMITS.TITLE_MIN} characters.` };
  }
  if (value.length > EVENT_LIMITS.TITLE_MAX) {
    return { ok: false, error: `Title can be at most ${EVENT_LIMITS.TITLE_MAX} characters.` };
  }
  if (countAlphanumeric(value) < 2) {
    return { ok: false, error: 'Title needs letters or numbers, not just symbols.' };
  }
  return { ok: true, value };
}

function validateOptionalText(raw: string, label: string, max: number): FieldCheck {
  const value = String(raw ?? '').trim();
  if (!value) return { ok: true, value: '' };
  if (value.length > max) return { ok: false, error: `${label} can be at most ${max} characters.` };
  if (countAlphanumeric(value) < 1) {
    return { ok: false, error: `${label} needs letters or numbers, not just symbols.` };
  }
  return { ok: true, value };
}

export const validateEventDescription = (raw: string) =>
  validateOptionalText(raw, 'Description', EVENT_LIMITS.DESCRIPTION_MAX);
export const validateEventLocation = (raw: string) =>
  validateOptionalText(raw, 'Venue', EVENT_LIMITS.LOCATION_MAX);

/** Blank means unlimited. Otherwise a whole number from 1 to 100,000. */
export function validateMaxParticipants(raw: string): NumberCheck {
  const text = String(raw ?? '').trim();
  if (!text) return { ok: true, value: null };
  if (!/^\d+$/.test(text)) return { ok: false, error: 'Max participants must be a whole number.' };
  const n = Number(text);
  if (n < 1) return { ok: false, error: 'Max participants must be 1 or more (or leave blank for unlimited).' };
  if (n > EVENT_LIMITS.MAX_PARTICIPANTS_MAX) {
    return {
      ok: false,
      error: `Max participants can be at most ${EVENT_LIMITS.MAX_PARTICIPANTS_MAX.toLocaleString('en-US')}.`,
    };
  }
  return { ok: true, value: n };
}

/** Rules text must say something when the Rules option is on. */
export function validateRulesText(raw: string): FieldCheck {
  const value = String(raw ?? '').trim();
  if (!value) return { ok: false, error: 'Type your rules or turn the Rules option off.' };
  if (countAlphanumeric(value) < 3) {
    return { ok: false, error: 'Rules need real text, not just symbols.' };
  }
  if (value.length > EVENT_LIMITS.RULES_MAX) {
    return { ok: false, error: `Rules can be at most ${EVENT_LIMITS.RULES_MAX} characters.` };
  }
  return { ok: true, value };
}

type BasicsInput = {
  title: string;
  description: string;
  location: string;
  maxParticipants: string;
  /** UTC ms of the chosen start / end, or null when not picked. */
  startsMs: number | null;
  endsMs: number | null;
  now?: number;
  /** New events (and edits before start) must start in the future. */
  requireFuture: boolean;
  /** Schedule is frozen once the event has started. */
  scheduleLocked: boolean;
};

export function validateBasicsStep(i: BasicsInput): StepCheck {
  const fail = (message: string): StepCheck => ({ ok: false, step: 0, message });
  const title = validateEventTitle(i.title);
  if (!title.ok) return fail(title.error);
  const desc = validateEventDescription(i.description);
  if (!desc.ok) return fail(desc.error);

  if (!i.scheduleLocked) {
    const now = i.now ?? Date.now();
    if (i.startsMs == null || !Number.isFinite(i.startsMs)) return fail('Pick a start date and time.');
    if (i.endsMs == null || !Number.isFinite(i.endsMs)) return fail('Pick an end date and time.');
    if (i.endsMs <= i.startsMs) return fail('The end time must be after the start time.');
    if (i.requireFuture && i.startsMs < now - 60_000) return fail('The start time must be in the future.');
    if (i.endsMs - i.startsMs > EVENT_LIMITS.MAX_DURATION_DAYS * DAY_MS) {
      return fail(`An event can last at most ${EVENT_LIMITS.MAX_DURATION_DAYS} days.`);
    }
    if (i.startsMs - now > EVENT_LIMITS.MAX_ADVANCE_DAYS * DAY_MS) {
      return fail('The start time can be at most 2 years from now.');
    }
  }

  const loc = validateEventLocation(i.location);
  if (!loc.ok) return fail(loc.error);
  const max = validateMaxParticipants(i.maxParticipants);
  if (!max.ok) return fail(max.error);
  return { ok: true };
}

type JoinInput = {
  allowedMedia: string[];
  mode: 'individual' | 'group' | 'both';
  teamSize: string;
  maxParticipants: string;
};

export function validateJoinStep(i: JoinInput): StepCheck {
  const fail = (message: string): StepCheck => ({ ok: false, step: 1, message });
  if (!i.allowedMedia.length) return fail('Pick at least one allowed entry type.');
  const quiz = i.allowedMedia.length === 1 && i.allowedMedia[0] === 'quiz';
  const needsTeam = !quiz && (i.mode === 'group' || i.mode === 'both');
  if (needsTeam) {
    const size = Number(i.teamSize);
    if (!Number.isInteger(size) || size < EVENT_LIMITS.TEAM_SIZE_MIN || size > EVENT_LIMITS.TEAM_SIZE_MAX) {
      return fail(
        `Members per team must be between ${EVENT_LIMITS.TEAM_SIZE_MIN} and ${EVENT_LIMITS.TEAM_SIZE_MAX}.`
      );
    }
    const max = validateMaxParticipants(i.maxParticipants);
    if (max.ok && max.value != null) {
      if (max.value < size) return fail(`Max participants must be at least ${size} (one full team).`);
      if (max.value % size !== 0) {
        return fail(`Max participants (${max.value}) must be a multiple of members per team (${size}).`);
      }
    }
  }
  return { ok: true };
}

type CompetitionInput = {
  rulesEnabled: boolean;
  rulesText: string;
  prizesEnabled: boolean;
  prizeAmounts: string[];
  /** After create, places/amounts can only go up. */
  lockedAmounts?: number[];
};

export function validateCompetitionStep(i: CompetitionInput): StepCheck {
  const fail = (message: string): StepCheck => ({ ok: false, step: 2, message });
  if (i.rulesEnabled) {
    const rules = validateRulesText(i.rulesText);
    if (!rules.ok) return fail(rules.error);
  }
  if (i.prizesEnabled) {
    if (!i.prizeAmounts.length || i.prizeAmounts.some((v) => !String(v).trim())) {
      return fail('Enter a prize amount for every place (0 or more).');
    }
    const amounts = i.prizeAmounts.map((v) => Number(v));
    if (amounts.some((n) => !Number.isFinite(n) || n < 0)) {
      return fail('Prize amounts must be valid numbers (0 or more).');
    }
    if (amounts.some((n) => n > EVENT_LIMITS.PRIZE_MAX)) {
      return fail(`A prize can be at most ${EVENT_LIMITS.PRIZE_MAX.toLocaleString('en-US')}.`);
    }
    const locked = i.lockedAmounts || [];
    if (locked.length) {
      if (amounts.length < locked.length) {
        return fail('You can’t reduce the number of prize places after creating the event.');
      }
      const lowered = locked.findIndex((min, idx) => amounts[idx] < min);
      if (lowered >= 0) {
        return fail(`Prize for place ${lowered + 1} can only be increased (currently ${locked[lowered]}).`);
      }
    }
  }
  return { ok: true };
}

/** Validate steps up to and including `upTo`; returns the first failure. */
export function validateEventSteps(
  upTo: EventFormStep,
  input: { basics: BasicsInput; join: JoinInput; competition: CompetitionInput }
): StepCheck {
  const checks: (() => StepCheck)[] = [
    () => validateBasicsStep(input.basics),
    () => validateJoinStep(input.join),
    () => validateCompetitionStep(input.competition),
  ];
  for (let s = 0; s <= upTo; s += 1) {
    const r = checks[s]();
    if (!r.ok) return r;
  }
  return { ok: true };
}
