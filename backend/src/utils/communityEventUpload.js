/**
 * Shared helpers for event-scoped competition uploads
 * (post / short / long_video / other — e.g. score cards).
 * Fresh media only — created with eventId and auto-entered; counts start at zero.
 */
const mongoose = require('mongoose');
const {
  isTeamRosterComplete,
  evaluateEntryQuotaGate,
} = require('./communityLimits');

const ENTRY_MEDIA_KINDS = ['post', 'short', 'long_video', 'other', 'quiz'];
/** Default non-quiz media when host leaves the picker empty / "all". */
const ALL_ENTRY_MEDIA = ['post', 'short', 'long_video', 'other'];
const MAX_ENTRY_QUOTA = 20;

function normalizeAllowedMedia(value) {
  if (value == null || value === '' || value === 'all' || value === 'both') {
    return [...ALL_ENTRY_MEDIA];
  }
  if (Array.isArray(value)) {
    if (
      value.length === 0 ||
      value.every((v) => v === 'both' || v === 'all' || v == null || v === '')
    ) {
      return [...ALL_ENTRY_MEDIA];
    }
    const set = new Set(
      value.filter((v) => typeof v === 'string' && ENTRY_MEDIA_KINDS.includes(v))
    );
    // Quiz is exclusive — cannot mix with content entry types.
    if (set.has('quiz')) {
      return ['quiz'];
    }
    const resolved = ENTRY_MEDIA_KINDS.filter((k) => k !== 'quiz' && set.has(k));
    return resolved.length ? resolved : [...ALL_ENTRY_MEDIA];
  }
  if (typeof value === 'string' && ENTRY_MEDIA_KINDS.includes(value)) {
    return value === 'quiz' ? ['quiz'] : [value];
  }
  return [...ALL_ENTRY_MEDIA];
}

function isQuizOnlyMedia(media) {
  const m = normalizeAllowedMedia(media);
  return m.length === 1 && m[0] === 'quiz';
}

function isOthersOnlyMedia(media) {
  const m = normalizeAllowedMedia(media);
  return m.length === 1 && m[0] === 'other';
}

function clampEntryQuota(n, fallback = 1) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v)) return fallback;
  return Math.max(1, Math.min(MAX_ENTRY_QUOTA, v));
}

/**
 * Normalize host-configured entry quotas.
 * @returns {{ entryQuotaMode: 'total'|'per_type', maxEntriesTotal: number, maxEntriesByType: Record<string, number> }}
 */
function normalizeEntryQuota(raw = {}, allowedMediaInput) {
  const allowed = normalizeAllowedMedia(allowedMediaInput || raw?.allowedMedia);
  const entryQuotaMode = raw?.entryQuotaMode === 'per_type' ? 'per_type' : 'total';
  const maxEntriesTotal = clampEntryQuota(raw?.maxEntriesTotal, 1);
  const src = raw?.maxEntriesByType && typeof raw.maxEntriesByType === 'object'
    ? raw.maxEntriesByType
    : {};
  const maxEntriesByType = {
    post: clampEntryQuota(src.post, 1),
    short: clampEntryQuota(src.short, 1),
    long_video: clampEntryQuota(src.long_video, 1),
    other: clampEntryQuota(src.other, 1),
    quiz: 1,
  };
  // Ensure every currently allowed type has a usable cap
  for (const kind of allowed) {
    maxEntriesByType[kind] =
      kind === 'quiz' ? 1 : clampEntryQuota(maxEntriesByType[kind], 1);
  }
  return { entryQuotaMode, maxEntriesTotal, maxEntriesByType };
}

function formatEntryQuotaLabel(quota, allowedMedia) {
  const allowed = normalizeAllowedMedia(allowedMedia);
  const q = normalizeEntryQuota(quota, allowed);
  if (q.entryQuotaMode === 'per_type') {
    const parts = allowed.map((k) => {
      const label =
        k === 'long_video'
          ? 'videos'
          : k === 'short'
            ? 'shorts'
            : k === 'other'
              ? 'other'
              : k === 'quiz'
                ? 'quiz'
                : 'posts';
      return `${q.maxEntriesByType[k]} ${label}`;
    });
    return parts.join(', ');
  }
  return `${q.maxEntriesTotal} entr${q.maxEntriesTotal === 1 ? 'y' : 'ies'} total`;
}

/**
 * Registration closes when the event starts; only people registered before then
 * (active individual registration or a complete team) may upload entries.
 * @param {{ status?: string }|null|undefined} registration
 */
function individualRegistrationGate(registration) {
  if (registration?.status === 'active') return { ok: true };
  if (registration?.status === 'waitlisted') {
    return {
      ok: false,
      reason: 'You’re on the waitlist — only confirmed participants can upload entries.',
    };
  }
  if (registration?.status === 'pending') {
    return {
      ok: false,
      reason: 'Your join request is still pending host approval.',
    };
  }
  return {
    ok: false,
    reason:
      'Only participants who registered before the event started can upload entries. Registration closed at the start time.',
  };
}

function postTypeToEntryKind(postType) {
  if (postType === 'short' || postType === 'reel') return 'short';
  if (postType === 'long_video') return 'long_video';
  return 'post';
}

/**
 * @param {string} eventId
 * @param {import('mongoose').Types.ObjectId|string} userId
 * @param {'post'|'short'|'long_video'|'other'} mediaKind
 * @returns {Promise<{ok:true,event,competition,page,mode,teamId,pageName}|{ok:false,error:[string,string]}>}
 */
/**
 * Gate entry uploads by event schedule + competition window.
 * Event start/end are the primary schedule; competition times tighten further when set.
 */
function assertEventSubmissionWindow(event, competition, now = new Date()) {
  if (!event || event.status === 'cancelled') {
    return { ok: false, error: ['RES_3001', 'Event not found'] };
  }
  if (event.startsAt && event.startsAt > now) {
    return { ok: false, error: ['BIZ_7001', 'Event has not started yet'] };
  }
  if (event.endsAt && event.endsAt < now) {
    return { ok: false, error: ['BIZ_7001', 'Event has ended'] };
  }
  if (!competition || !competition.enabled) {
    return { ok: false, error: ['RES_3001', 'Competition not enabled for this event'] };
  }
  if (!competition.submissionsOpen || competition.frozen) {
    return { ok: false, error: ['BIZ_7001', 'Submissions are closed for this event'] };
  }
  if (competition.startsAt && competition.startsAt > now) {
    return { ok: false, error: ['BIZ_7001', 'Competition has not started'] };
  }
  if (competition.endsAt && competition.endsAt < now) {
    return { ok: false, error: ['BIZ_7001', 'Competition has ended'] };
  }
  return { ok: true };
}

function resolveCompetitionQuota(competition, event, allowed) {
  return normalizeEntryQuota(
    {
      entryQuotaMode: competition.entryQuotaMode || event.entryQuotaMode,
      maxEntriesTotal: competition.maxEntriesTotal ?? event.maxEntriesTotal,
      maxEntriesByType: competition.maxEntriesByType || event.maxEntriesByType,
    },
    allowed
  );
}

/** Active entry kinds owned by the uploader — the whole team's entries in team mode. */
async function loadActiveEntryKinds(competitionId, mode, teamId, userId) {
  const CommunityEventSubmission = require('../models/CommunityEventSubmission');
  const Post = require('../models/Post');
  const ownerFilter =
    mode === 'team' && teamId
      ? { competitionId, teamId, status: 'active' }
      : { competitionId, userId, status: 'active' };

  const existingActive = await CommunityEventSubmission.find(ownerFilter)
    .select('_id postId entryMediaKind')
    .lean();

  const postIdsNeedingKind = existingActive
    .filter((s) => !s.entryMediaKind)
    .map((s) => s.postId)
    .filter(Boolean);
  let kindByPostId = {};
  if (postIdsNeedingKind.length) {
    const posts = await Post.find({ _id: { $in: postIdsNeedingKind } })
      .select('type')
      .lean();
    kindByPostId = Object.fromEntries(
      posts.map((p) => [p._id.toString(), postTypeToEntryKind(p.type)])
    );
  }
  return existingActive.map(
    (s) =>
      s.entryMediaKind ||
      kindByPostId[s.postId?.toString?.() || String(s.postId)] ||
      'post'
  );
}

/**
 * Read-only pre-check before the upload flow starts (no seat claim, no writes).
 * Mirrors `resolveEventCompetitionUploadContext` so clients can block at step one
 * instead of after the user has picked and edited media.
 * @returns {Promise<{
 *   ok: boolean,
 *   reason: string|null,
 *   mode: 'individual'|'team',
 *   quota: ReturnType<typeof normalizeEntryQuota>|null,
 *   used: number,
 *   usedByKind: Record<string, number>,
 *   allowedMedia: string[],
 *   kinds: Record<string, { ok: boolean, reason: string|null }>,
 * }>}
 */
async function checkEventEntryEligibility(eventId, userId) {
  const blocked = (reason, extra = {}) => ({
    ok: false,
    reason,
    mode: 'individual',
    quota: null,
    used: 0,
    usedByKind: {},
    allowedMedia: [],
    kinds: Object.fromEntries(ENTRY_MEDIA_KINDS.map((k) => [k, { ok: false, reason }])),
    ...extra,
  });

  if (!eventId || !mongoose.Types.ObjectId.isValid(eventId)) {
    return blocked('Invalid event ID');
  }

  const CommunityEvent = require('../models/CommunityEvent');
  const CommunityEventCompetition = require('../models/CommunityEventCompetition');
  const CommunityEventTeam = require('../models/CommunityEventTeam');
  const CommunityEventRegistration = require('../models/CommunityEventRegistration');
  const ConnectPage = require('../models/ConnectPage');
  const ConnectFollow = require('../models/ConnectFollow');
  const { ownerIdOf, resolveCommunityRole, isEventHost } = require('./communityRoles');

  const competition = await CommunityEventCompetition.findOne({ eventId, enabled: true }).lean();
  if (!competition) return blocked('Competition not enabled for this event');

  const event = await CommunityEvent.findById(eventId).lean();
  const windowOk = assertEventSubmissionWindow(event, competition);
  if (!windowOk.ok) return blocked(windowOk.error[1]);

  const page = await ConnectPage.findById(event.connectPageId).lean();
  if (!page || page.status !== 'active') return blocked('Community not found');

  const uid = userId.toString();
  const role = resolveCommunityRole(page, uid);
  let isMember =
    role === 'owner' ||
    role === 'admin' ||
    role === 'moderator' ||
    ownerIdOf(page) === uid ||
    isEventHost(event, uid);
  if (!isMember) {
    isMember = !!(await ConnectFollow.exists({
      connectPageId: page._id,
      followerId: uid,
      status: 'active',
    }));
  }
  if (!isMember) return blocked('Join the community before uploading for this event');

  const team = await CommunityEventTeam.findOne({
    eventId,
    $or: [{ captainId: userId }, { memberIds: userId }],
    status: { $ne: 'withdrawn' },
  }).lean();
  let mode = 'individual';
  let teamId = null;
  if (team) {
    if (!isTeamRosterComplete(team)) {
      const expected = Math.max(2, Number(team.expectedSize) || 2);
      const members = Array.isArray(team.memberIds) ? team.memberIds.length : 0;
      return blocked(
        `Your team is still forming (${members}/${expected} joined). Everyone must accept before you can enter the competition.`
      );
    }
    const teamReg = await CommunityEventRegistration.findOne({
      eventId,
      teamId: team._id,
      status: { $in: ['active', 'pending', 'waitlisted'] },
    })
      .select('status')
      .lean();
    if (!teamReg) {
      return blocked(
        'Your team is ready — the team creator must tap Join Competition before entries can be uploaded.',
        { notRegistered: true }
      );
    }
    if (teamReg.status === 'pending') {
      return blocked('Your team’s join request is still pending host approval.', {
        notRegistered: true,
      });
    }
    if (teamReg.status === 'waitlisted') {
      return blocked('Your team is on the waitlist for this event.', { notRegistered: true });
    }
    mode = 'team';
    teamId = team._id;
  } else if (event.participationMode === 'group') {
    return blocked(
      'This event is team-only — only teams registered before the event started can upload entries.',
      { notRegistered: true }
    );
  } else {
    const reg = await CommunityEventRegistration.findOne({ eventId, userId })
      .select('status')
      .lean();
    const regGate = individualRegistrationGate(reg);
    if (!regGate.ok) return blocked(regGate.reason, { notRegistered: true });
  }

  const allowed = normalizeAllowedMedia(competition.allowedMedia);
  const quota = resolveCompetitionQuota(competition, event, allowed);
  const existingKinds = await loadActiveEntryKinds(competition._id, mode, teamId, userId);
  const usedByKind = Object.fromEntries(
    ENTRY_MEDIA_KINDS.map((k) => [k, existingKinds.filter((x) => x === k).length])
  );

  const kinds = {};
  for (const kind of ENTRY_MEDIA_KINDS) {
    if (!allowed.includes(kind)) {
      kinds[kind] = { ok: false, reason: 'This entry type is not allowed for this event' };
      continue;
    }
    if (kind === 'quiz') {
      kinds[kind] = {
        ok: true,
        reason: null,
        viaQuizPlayer: true,
      };
      continue;
    }
    const gate = evaluateEntryQuotaGate(quota, existingKinds, kind);
    kinds[kind] = { ok: gate.ok, reason: gate.ok ? null : gate.reason };
  }
  const anyOk = allowed.some((k) => kinds[k]?.ok);
  const firstReason = allowed.map((k) => kinds[k]?.reason).find(Boolean) || null;

  return {
    ok: anyOk,
    reason: anyOk ? null : firstReason,
    mode,
    quota,
    used: existingKinds.length,
    usedByKind,
    allowedMedia: allowed,
    kinds,
  };
}

async function resolveEventCompetitionUploadContext(eventId, userId, mediaKind) {
  if (!eventId || !mongoose.Types.ObjectId.isValid(eventId)) {
    return { ok: false, error: ['VAL_2001', 'Invalid event ID'] };
  }
  if (!ENTRY_MEDIA_KINDS.includes(mediaKind)) {
    return { ok: false, error: ['VAL_2001', 'Invalid media kind for event entry'] };
  }
  // Quiz is taken via /quiz/start + /quiz/submit — not media upload.
  if (mediaKind === 'quiz') {
    return {
      ok: false,
      error: ['VAL_2001', 'Quiz events use the quiz player, not media uploads'],
    };
  }

  const CommunityEvent = require('../models/CommunityEvent');
  const CommunityEventCompetition = require('../models/CommunityEventCompetition');
  const CommunityEventTeam = require('../models/CommunityEventTeam');
  const CommunityEventRegistration = require('../models/CommunityEventRegistration');
  const ConnectPage = require('../models/ConnectPage');
  const ConnectFollow = require('../models/ConnectFollow');
  const {
    ownerIdOf,
    resolveCommunityRole,
    isEventHost,
  } = require('./communityRoles');

  const competition = await CommunityEventCompetition.findOne({ eventId, enabled: true });
  if (!competition) {
    return { ok: false, error: ['RES_3001', 'Competition not enabled for this event'] };
  }

  const allowed = normalizeAllowedMedia(competition.allowedMedia);
  if (!allowed.includes(mediaKind)) {
    const label =
      mediaKind === 'long_video'
        ? 'long videos'
        : mediaKind === 'short'
          ? 'shorts'
          : mediaKind === 'other'
            ? 'other entries (score cards, etc.)'
            : 'posts';
    return {
      ok: false,
      error: ['BIZ_7001', `This event does not allow ${label}`],
    };
  }

  const event = await CommunityEvent.findById(eventId);
  const windowOk = assertEventSubmissionWindow(event, competition);
  if (!windowOk.ok) return windowOk;
  const page = await ConnectPage.findById(event.connectPageId).lean();
  if (!page || page.status !== 'active') {
    return { ok: false, error: ['RES_3001', 'Community not found'] };
  }

  const uid = userId.toString();
  const role = resolveCommunityRole(page, uid);
  const isStaff = role === 'owner' || role === 'admin' || role === 'moderator';
  const isOwner = ownerIdOf(page) === uid;
  let isMember = isStaff || isOwner || isEventHost(event, uid);
  if (!isMember) {
    const follow = await ConnectFollow.findOne({
      connectPageId: page._id,
      followerId: uid,
      status: 'active',
    })
      .select('_id')
      .lean();
    isMember = !!follow;
  }
  if (!isMember) {
    return {
      ok: false,
      error: ['BIZ_7002', 'Join the community before uploading for this event'],
    };
  }

  const team = await CommunityEventTeam.findOne({
    eventId,
    $or: [{ captainId: userId }, { memberIds: userId }],
    status: { $ne: 'withdrawn' },
  });
  let mode = 'individual';
  let teamId = null;
  if (team) {
    const expected = Math.max(2, Number(team.expectedSize) || 2);
    const members = Array.isArray(team.memberIds) ? team.memberIds.length : 0;
    if (!isTeamRosterComplete(team)) {
      return {
        ok: false,
        error: [
          'BIZ_7001',
          `Your team is still forming (${members}/${expected} joined). Everyone must accept before you can enter the competition.`,
        ],
      };
    }
    const teamReg = await CommunityEventRegistration.findOne({
      eventId,
      teamId: team._id,
      status: { $in: ['active', 'pending', 'waitlisted'] },
    })
      .select('status')
      .lean();
    if (!teamReg) {
      return {
        ok: false,
        error: [
          'BIZ_7001',
          'Your team is ready — the team creator must tap Join Competition before entries can be uploaded.',
        ],
      };
    }
    if (teamReg.status === 'pending') {
      return {
        ok: false,
        error: ['BIZ_7001', 'Your team’s join request is still pending host approval.'],
      };
    }
    if (teamReg.status !== 'active') {
      return {
        ok: false,
        error: ['BIZ_7001', 'Your team is on the waitlist for this event.'],
      };
    }
    mode = 'team';
    teamId = team._id;
  } else if (event.participationMode === 'group') {
    return {
      ok: false,
      error: [
        'BIZ_7001',
        'This event is team-only — only teams registered before the event started can upload entries.',
      ],
    };
  } else {
    const existingReg = await CommunityEventRegistration.findOne({ eventId, userId })
      .select('status')
      .lean();
    const regGate = individualRegistrationGate(existingReg);
    if (!regGate.ok) return { ok: false, error: ['BIZ_7001', regGate.reason] };
  }

  const quota = resolveCompetitionQuota(competition, event, allowed);
  const existingKinds = await loadActiveEntryKinds(competition._id, mode, teamId, userId);
  const quotaGate = evaluateEntryQuotaGate(quota, existingKinds, mediaKind);
  if (!quotaGate.ok) {
    return { ok: false, error: ['RES_3002', quotaGate.reason] };
  }

  return {
    ok: true,
    event,
    competition,
    page,
    mode,
    teamId,
    pageName: page.name || 'Community',
    mediaKind,
  };
}

function communityFieldsFromEventCtx(eventCtx) {
  if (!eventCtx?.event) return {};
  return {
    communityEventId: eventCtx.event._id,
    connectPageId: eventCtx.event.connectPageId,
    communityEventTitle: String(eventCtx.event.title || '').slice(0, 200),
    communityPageName: String(eventCtx.pageName || '').slice(0, 120),
  };
}

async function createEventCompetitionSubmission(eventCtx, userId, postId) {
  const CommunityEventSubmission = require('../models/CommunityEventSubmission');
  return CommunityEventSubmission.create({
    competitionId: eventCtx.competition._id,
    eventId: eventCtx.event._id,
    connectPageId: eventCtx.event.connectPageId,
    mode: eventCtx.mode,
    userId,
    teamId: eventCtx.teamId,
    postId,
    entryMediaKind: eventCtx.mediaKind || null,
    status: 'active',
  });
}

module.exports = {
  ENTRY_MEDIA_KINDS,
  ALL_ENTRY_MEDIA,
  MAX_ENTRY_QUOTA,
  normalizeAllowedMedia,
  isQuizOnlyMedia,
  isOthersOnlyMedia,
  normalizeEntryQuota,
  formatEntryQuotaLabel,
  clampEntryQuota,
  assertEventSubmissionWindow,
  individualRegistrationGate,
  checkEventEntryEligibility,
  resolveEventCompetitionUploadContext,
  communityFieldsFromEventCtx,
  createEventCompetitionSubmission,
};
