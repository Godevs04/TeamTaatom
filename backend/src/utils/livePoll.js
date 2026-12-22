/**
 * Live poll rules — pure functions (no DB) so they are easy to test.
 */

const OPTION_KEYS = ['A', 'B', 'C', 'D'];
const QUESTION_MAX = 140;
const OPTION_MAX = 60;
/** Timer choices the host can pick (seconds). null = no limit. */
const DURATIONS_SEC = [60, 180, 300, 600];

function clean(v) {
  return String(v ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * @returns {{ok:true, value:{question:string, options:{key,text,image}[], durationSec:number|null}}
 *          | {ok:false, error:string}}
 */
function validatePollInput(body = {}) {
  const question = clean(body.question);
  if (!question) return { ok: false, error: 'Write the question you want to ask.' };
  if (question.length > QUESTION_MAX) {
    return { ok: false, error: `Keep the question under ${QUESTION_MAX} characters.` };
  }
  const raw = Array.isArray(body.options) ? body.options : [];
  const options = [];
  for (const o of raw) {
    const text = clean(typeof o === 'string' ? o : o?.text);
    const image = clean(typeof o === 'object' ? o?.imageKey || o?.image : '').slice(0, 2000);
    if (!text && !image) continue; // blank row — ignore
    if (!text) return { ok: false, error: 'Give every option a short label.' };
    if (text.length > OPTION_MAX) {
      return { ok: false, error: `Keep each option under ${OPTION_MAX} characters.` };
    }
    options.push({ text, image });
  }
  if (options.length < 2) return { ok: false, error: 'Add at least two options.' };
  if (options.length > OPTION_KEYS.length) {
    return { ok: false, error: `A poll can have up to ${OPTION_KEYS.length} options.` };
  }
  const seen = new Set();
  for (const o of options) {
    const k = o.text.toLowerCase();
    if (seen.has(k)) return { ok: false, error: 'Each option needs a different label.' };
    seen.add(k);
  }
  let durationSec = null;
  if (body.durationSec != null && body.durationSec !== '' && body.durationSec !== 0) {
    durationSec = Number(body.durationSec);
    if (!DURATIONS_SEC.includes(durationSec)) {
      return { ok: false, error: 'Pick a valid timer, or leave it open.' };
    }
  }
  return {
    ok: true,
    value: {
      question,
      options: options.map((o, i) => ({ key: OPTION_KEYS[i], text: o.text, image: o.image })),
      durationSec,
    },
  };
}

/** Why (if at all) this poll should no longer take votes right now. */
function pollEndState(poll, event, now = Date.now()) {
  if (!poll) return null;
  if (poll.status === 'closed') return poll.closeReason || 'host';
  const closesAt = poll.closesAt ? new Date(poll.closesAt).getTime() : null;
  if (closesAt != null && now >= closesAt) return 'timer';
  const endMs = event?.endsAt ? new Date(event.endsAt).getTime() : null;
  if (endMs != null && now > endMs) return 'event_ended';
  if (event?.status === 'cancelled') return 'event_ended';
  return null;
}

/**
 * Merge raw vote counts into per-option results.
 * @param {{key:string,text:string,image?:string}[]} options
 * @param {Record<string, number>} counts
 */
function buildResults(options, counts = {}) {
  const total = options.reduce((n, o) => n + (Number(counts[o.key]) || 0), 0);
  const rows = options.map((o) => {
    const votes = Number(counts[o.key]) || 0;
    return {
      key: o.key,
      text: o.text,
      image: o.image || '',
      votes,
      percent: total ? Math.round((votes / total) * 100) : 0,
    };
  });
  const top = Math.max(0, ...rows.map((r) => r.votes));
  const winnerKeys = total && top > 0 ? rows.filter((r) => r.votes === top).map((r) => r.key) : [];
  return { total, rows, winnerKeys };
}

/** Chat announcement when a poll goes live (renders as the minimal card in the chats). */
function composeLaunchMessage({ eventTitle, question, options, durationSec, actorName }) {
  const rows = options.map((o) => `${o.key}: ${o.text}`);
  const by = actorName ? `\n— ${String(actorName).slice(0, 40)}` : '';
  const timer = durationSec ? `\nOpen for: ${Math.round(durationSec / 60)} min` : '';
  return `Live poll · ${String(eventTitle || 'Event').slice(0, 80)}\nQuestion: ${question}\n${rows.join('\n')}${timer}${by}`;
}

/** Chat announcement with the final result. */
function composeResultMessage({ eventTitle, question, results }) {
  const head = `Poll result · ${String(eventTitle || 'Event').slice(0, 80)}\nQuestion: ${question}`;
  if (!results.total) return `${head}\nVotes: none`;
  const rows = results.rows.map((r) => `${r.key}: ${r.text} — ${r.percent}% (${r.votes})`);
  const winners = results.rows.filter((r) => results.winnerKeys.includes(r.key)).map((r) => r.text);
  const verdict = winners.length > 1 ? `Tie: ${winners.join(' & ')}` : `Winner: ${winners[0]}`;
  return `${head}\n${rows.join('\n')}\n${verdict}`;
}

module.exports = {
  OPTION_KEYS,
  QUESTION_MAX,
  OPTION_MAX,
  DURATIONS_SEC,
  validatePollInput,
  pollEndState,
  buildResults,
  composeLaunchMessage,
  composeResultMessage,
};
