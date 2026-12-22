/**
 * Event change announcements.
 *
 * When a host edits an event, everyone in the event chats (announcements + discussion) gets one
 * clear, friendly summary of WHAT changed (old → new) so they can plan accordingly. The same
 * summary text feeds the in-app / push notification so copy never drifts between channels.
 *
 * Pure functions only — no DB, no sockets.
 */

const crypto = require('crypto');

const MODE_LABEL = {
  individual: 'Individual (solo)',
  group: 'Team only',
  both: 'Solo or team',
};
const VISIBILITY_LABEL = {
  public: 'Public',
  members: 'Members only',
  private: 'Invite / request only',
};
const MEDIA_LABEL = {
  post: 'Posts',
  short: 'Shorts',
  long_video: 'Videos',
  other: 'Others',
  quiz: 'Quiz',
};
const CURRENCY_SYMBOL = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'AED ' };
const ORDINALS = ['1st', '2nd', '3rd'];

const MAX_VALUE_CHARS = 80;

function clip(value, max = MAX_VALUE_CHARS) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function toMs(value) {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** "Sat, Jan 12, 6:00 PM GMT+5:30" in the event's own timezone. */
function formatWhen(ms, timeZone) {
  if (ms == null) return 'not set';
  const date = new Date(ms);
  const sameYear = date.getUTCFullYear() === new Date().getUTCFullYear();
  const opts = {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  };
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: timeZone || 'UTC', ...opts }).format(date);
  } catch (_) {
    return new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...opts }).format(date);
  }
}

/** "2 hours later", "1 day earlier"… */
function describeShift(fromMs, toMsValue) {
  if (fromMs == null || toMsValue == null) return '';
  const diff = toMsValue - fromMs;
  if (diff === 0) return '';
  const abs = Math.abs(diff);
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  let amount;
  if (abs >= day) {
    const d = Math.round(abs / day);
    amount = `${d} day${d === 1 ? '' : 's'}`;
  } else if (abs >= hour) {
    const h = Math.round((abs / hour) * 10) / 10;
    amount = `${h} hour${h === 1 ? '' : 's'}`;
  } else {
    const m = Math.max(1, Math.round(abs / minute));
    amount = `${m} min`;
  }
  return `${amount} ${diff > 0 ? 'later' : 'earlier'}`;
}

function formatPrizes(amounts, currency) {
  const symbol = CURRENCY_SYMBOL[currency] ?? `${currency || ''} `;
  return amounts
    .map((a, i) => `${ORDINALS[i] || `${i + 1}th`} ${symbol}${a}`)
    .join(' · ');
}

function mediaList(list) {
  return (list || []).map((k) => MEDIA_LABEL[k] || k).join(', ') || 'none';
}

function teamLabel(mode, teamSize) {
  if (mode === 'individual') return MODE_LABEL.individual;
  const base = MODE_LABEL[mode] || mode;
  return teamSize ? `${base} · ${teamSize} per team` : base;
}

/** Plain snapshot of the fields hosts can change (call before and after saving). */
function snapshotEvent(event) {
  const o = event && typeof event.toObject === 'function' ? event.toObject() : event || {};
  const byType = o.maxEntriesByType || {};
  return {
    title: clip(o.title, 200),
    description: String(o.description ?? '').trim(),
    startsAtMs: toMs(o.startsAt),
    endsAtMs: toMs(o.endsAt),
    timezone: o.timezone || 'UTC',
    location: clip(o.location?.address, 200),
    maxParticipants: o.maxParticipants ?? null,
    teamSize: o.teamSize ?? null,
    participationMode: o.participationMode || 'individual',
    visibility: o.visibility || 'members',
    registrationOpen: o.registrationOpen !== false,
    status: o.status || 'published',
    allowedEntryMedia: [...(o.allowedEntryMedia || [])].sort(),
    // Only the limits that actually apply (so legacy/default values never look like a change).
    entryQuota:
      o.entryQuotaMode === 'per_type'
        ? JSON.stringify(
            [...(o.allowedEntryMedia || [])]
              .filter((k) => k !== 'quiz')
              .sort()
              .map((k) => [k, Number(byType[k]) || 1])
          )
        : JSON.stringify({ total: Number(o.maxEntriesTotal) || 1 }),
    prizesEnabled: !!o.prizesEnabled,
    prizeCurrency: o.prizeCurrency || 'INR',
    prizeAmounts: o.prizesEnabled ? (o.prizePlaces || []).map((p) => Number(p?.amount) || 0) : [],
    rulesEnabled: !!o.rulesEnabled,
    rulesText: o.rulesEnabled ? String(o.rulesText ?? '').trim() : '',
  };
}

/**
 * Compare two snapshots and return ordered, human-friendly change lines.
 * `kinds` lists which groups changed so callers can choose notification copy.
 */
function diffEvent(before, after) {
  const lines = [];
  const kinds = new Set();
  const add = (kind, text) => {
    kinds.add(kind);
    lines.push(text);
  };
  const tz = after.timezone || before.timezone;

  if (after.status !== before.status) {
    if (after.status === 'cancelled') add('cancelled', 'This event has been cancelled.');
    else if (before.status === 'cancelled') add('reopened', 'This event is back on.');
  }

  if (before.title !== after.title) {
    add('title', `Name: "${clip(before.title)}" → "${clip(after.title)}"`);
  }

  const startChanged = before.startsAtMs !== after.startsAtMs;
  const endChanged = before.endsAtMs !== after.endsAtMs;
  if (startChanged || endChanged) {
    const parts = [];
    if (startChanged) {
      const shift = describeShift(before.startsAtMs, after.startsAtMs);
      parts.push(
        `Starts: ${formatWhen(before.startsAtMs, before.timezone)} → ${formatWhen(
          after.startsAtMs,
          tz
        )}${shift ? ` (${shift})` : ''}`
      );
    }
    if (endChanged) {
      const shift = describeShift(before.endsAtMs, after.endsAtMs);
      parts.push(
        `Ends: ${formatWhen(before.endsAtMs, before.timezone)} → ${formatWhen(
          after.endsAtMs,
          tz
        )}${shift ? ` (${shift})` : ''}`
      );
    }
    add('schedule', parts.join('\n'));
  } else if (before.timezone !== after.timezone) {
    add(
      'timezone',
      `Timezone: ${after.timezone} · starts ${formatWhen(after.startsAtMs, tz)}`
    );
  }

  if (before.location !== after.location) {
    if (!before.location) add('location', `Venue: ${clip(after.location)}`);
    else if (!after.location) add('location', 'Venue: to be announced');
    else add('location', `Venue: ${clip(before.location)} → ${clip(after.location)}`);
  }

  if (before.description !== after.description) {
    add('description', 'Description: updated');
  }

  if (
    before.participationMode !== after.participationMode ||
    (after.participationMode !== 'individual' && before.teamSize !== after.teamSize)
  ) {
    add(
      'participation',
      `Who can join: ${teamLabel(before.participationMode, before.teamSize)} → ${teamLabel(
        after.participationMode,
        after.teamSize
      )}`
    );
  }

  if (before.maxParticipants !== after.maxParticipants) {
    const was = before.maxParticipants == null ? 'unlimited' : before.maxParticipants;
    const now = after.maxParticipants == null ? 'unlimited' : after.maxParticipants;
    add('capacity', `Max participants: ${was} → ${now}`);
  }

  if (before.visibility !== after.visibility) {
    add(
      'visibility',
      `Visibility: ${VISIBILITY_LABEL[before.visibility] || before.visibility} → ${
        VISIBILITY_LABEL[after.visibility] || after.visibility
      }`
    );
  }

  if (before.registrationOpen !== after.registrationOpen) {
    add(
      'registration',
      after.registrationOpen ? 'Registration: open' : 'Registration: closed'
    );
  }

  if (before.allowedEntryMedia.join(',') !== after.allowedEntryMedia.join(',')) {
    add(
      'entries',
      `Allowed entries: ${mediaList(before.allowedEntryMedia)} → ${mediaList(
        after.allowedEntryMedia
      )}`
    );
  } else if (before.entryQuota !== after.entryQuota) {
    add('entries', 'Entry limits: updated');
  }

  const prizeChanged =
    before.prizesEnabled !== after.prizesEnabled ||
    before.prizeCurrency !== after.prizeCurrency ||
    before.prizeAmounts.join(',') !== after.prizeAmounts.join(',');
  if (prizeChanged) {
    add(
      'prizes',
      after.prizesEnabled && after.prizeAmounts.length
        ? `Prizes: ${formatPrizes(after.prizeAmounts, after.prizeCurrency)}`
        : 'Prizes: removed'
    );
  }

  if (before.rulesEnabled !== after.rulesEnabled || before.rulesText !== after.rulesText) {
    add(
      'rules',
      after.rulesEnabled ? 'Rules: updated — please review them' : 'Rules: removed'
    );
  }

  return { lines, kinds: [...kinds] };
}

/**
 * Build the announcement text. Deliberately minimal and emoji-free — the chat renders it as a
 * quiet card: a heading, one "Label: value" row per change, and a small "— name" footer.
 * @param {object} opts { title, lines, kinds, hasStarted, actorName }
 */
function composeChangeMessage({ title, lines, kinds, hasStarted, actorName }) {
  if (!lines || !lines.length) return null;
  const name = clip(title || 'the event', 100);
  const by = actorName ? `\n— ${clip(actorName, 40)}` : '';
  const kindSet = new Set(kinds || []);

  if (kindSet.has('cancelled')) {
    return `Event cancelled · ${name}\nThe host has cancelled this event. Registration is closed.${by}`;
  }
  if (kindSet.has('reopened')) {
    return `Back on · ${name}\n${lines.join('\n')}${by}`;
  }
  const head = hasStarted ? `Live update · ${name}` : `Event update · ${name}`;
  return `${head}\n${lines.join('\n')}${by}`;
}

/** Short copy for in-app + push (same facts as the chat message). */
function composeNotification({ title, kinds, lines, before, after, hasStarted }) {
  const name = clip(title || 'An event', 60);
  const kindSet = new Set(kinds || []);
  if (kindSet.has('schedule') && before && after) {
    const tz = after.timezone || before.timezone;
    const startChanged = before.startsAtMs !== after.startsAtMs;
    const body = startChanged
      ? `${name} now starts ${formatWhen(after.startsAtMs, tz)} (was ${formatWhen(
          before.startsAtMs,
          before.timezone
        )}). Please plan accordingly.`
      : `${name} now ends ${formatWhen(after.endsAtMs, tz)} (was ${formatWhen(
          before.endsAtMs,
          before.timezone
        )}). Please plan accordingly.`;
    return {
      title: hasStarted ? 'Event schedule updated' : 'Event time changed',
      body,
      changeKind: 'schedule',
    };
  }
  if (kindSet.has('location')) {
    const first = (lines || []).find((l) => l.startsWith('Venue:')) || '';
    return {
      title: 'Event venue changed',
      body: `${name} — ${first}`.trim(),
      changeKind: 'location',
    };
  }
  if (kindSet.has('title')) {
    return {
      title: 'Event renamed',
      body: `${name} has a new name. Open the event for details.`,
      changeKind: 'title',
    };
  }
  return null;
}

/** Stable token so an identical message is never notified twice, but a new change always is. */
function changeToken(lines) {
  return crypto.createHash('sha1').update((lines || []).join('|')).digest('hex').slice(0, 16);
}

module.exports = {
  snapshotEvent,
  diffEvent,
  composeChangeMessage,
  composeNotification,
  changeToken,
  formatWhen,
  describeShift,
};
