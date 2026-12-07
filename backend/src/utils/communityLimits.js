/**
 * Shared community hosting + competition entry rules (unit-testable).
 */

const MAX_COMMUNITIES_PER_USER = 3;

/**
 * Quota for creating communities. Archived/deleted communities do not count.
 * @param {number} ownedActiveCount
 */
function evaluateCommunityCreateQuota(ownedActiveCount) {
  const owned = Math.max(0, Math.floor(Number(ownedActiveCount) || 0));
  const max = MAX_COMMUNITIES_PER_USER;
  const canCreate = owned < max;
  return {
    ownedCount: owned,
    maxCommunities: max,
    canCreate,
    blockedMessage: canCreate
      ? null
      : `You can create up to ${max} communities. Delete one to create another.`,
  };
}

/**
 * Team roster is full when every seat is an accepted member and nothing is still
 * waiting on invite accept or community follow approval.
 * @param {{ expectedSize?: number, memberIds?: unknown[], pendingInviteIds?: unknown[], pendingCommunityApprovalIds?: unknown[], isComplete?: boolean }|null|undefined} team
 */
function isTeamRosterComplete(team) {
  if (!team) return false;
  const expected = Math.max(2, Number(team.expectedSize) || 2);
  const members = Array.isArray(team.memberIds) ? team.memberIds.length : 0;
  const pending = Array.isArray(team.pendingInviteIds) ? team.pendingInviteIds.length : 0;
  const pendingCommunity = Array.isArray(team.pendingCommunityApprovalIds)
    ? team.pendingCommunityApprovalIds.length
    : 0;
  if (members >= expected && pending === 0 && pendingCommunity === 0) return true;
  // Legacy docs may already have isComplete=true with empty pending lists.
  if (team.isComplete && pending === 0 && pendingCommunity === 0 && members >= expected) {
    return true;
  }
  return false;
}

/**
 * Whether another competition entry is allowed under the quota.
 * @param {{ entryQuotaMode: 'total'|'per_type', maxEntriesTotal: number, maxEntriesByType: Record<string, number> }} quota
 * @param {string[]} existingKinds active entry kinds (post|short|long_video|other)
 * @param {'post'|'short'|'long_video'|'other'} mediaKind
 */
function evaluateEntryQuotaGate(quota, existingKinds, mediaKind) {
  const kinds = Array.isArray(existingKinds) ? existingKinds.filter(Boolean) : [];
  if (!quota || !mediaKind) {
    return { ok: false, reason: 'Invalid quota check' };
  }
  if (quota.entryQuotaMode === 'per_type') {
    const ofKind = kinds.filter((k) => k === mediaKind).length;
    const cap = Math.max(1, Number(quota.maxEntriesByType?.[mediaKind]) || 1);
    if (ofKind >= cap) {
      const label =
        mediaKind === 'long_video' ? 'videos' : mediaKind === 'short' ? 'shorts' : 'posts';
      return {
        ok: false,
        reason: `You already have ${cap} active ${label} for this event (max for this type). Ask the host to remove one before uploading again.`,
      };
    }
    return { ok: true };
  }
  const cap = Math.max(1, Number(quota.maxEntriesTotal) || 1);
  if (kinds.length >= cap) {
    return {
      ok: false,
      reason: `You already have ${cap} active entr${
        cap === 1 ? 'y' : 'ies'
      } for this event (max). Ask the host to remove one before uploading again.`,
    };
  }
  return { ok: true };
}

/**
 * Team capacity rules for event create/update.
 * @returns {string|null} error message or null if valid
 */
function validateTeamCapacity({ participationMode, maxParticipants, teamSize }) {
  const needsTeam = participationMode === 'group' || participationMode === 'both';
  if (!needsTeam) return null;

  const size = Number(teamSize);
  if (!Number.isFinite(size) || size < 2 || size > 50) {
    return 'Members per team must be between 2 and 50 for team events';
  }

  if (maxParticipants == null || maxParticipants === '') return null;
  const max = Number(maxParticipants);
  if (!Number.isFinite(max) || max < 1) {
    return 'Max participants must be a positive number';
  }
  if (max < size) {
    return `Max participants must be at least ${size} (one full team)`;
  }
  if (max % size !== 0) {
    return `Max participants (${max}) must be a multiple of members per team (${size}) so teams fill evenly`;
  }
  return null;
}

/**
 * Normalize a captain-chosen team name. Empty string means invalid / missing.
 * @param {unknown} name
 * @returns {string}
 */
function normalizeTeamName(name) {
  if (name == null) return '';
  return String(name)
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}

/**
 * Resolve required roster size for a team event (locked event.teamSize wins).
 * @returns {number} between 2 and 50
 */
function resolveRequiredTeamSize(eventTeamSize, expectedSize, inviteCount) {
  if (eventTeamSize != null && eventTeamSize !== '') {
    return Math.max(2, Math.min(50, Number(eventTeamSize) || 2));
  }
  const fromExpected = Number(expectedSize);
  if (Number.isFinite(fromExpected) && fromExpected > 0) {
    return Math.max(2, Math.min(50, fromExpected));
  }
  const invites = Math.max(0, Math.floor(Number(inviteCount) || 0));
  return Math.max(2, Math.min(50, invites + 1 || 2));
}

/**
 * Pure validation for create-team (mirrors createEventTeam controller rules).
 * @returns {{ ok: true, teamName: string, size: number, inviteIds: string[] } | { ok: false, code: string, message: string }}
 */
function validateCreateEventTeamPayload({
  name,
  participationMode,
  eventTeamSize,
  expectedSize,
  captainId,
  memberIds = [],
  maxParticipants = null,
  activeTeamCount = 0,
  registrationOpen = true,
} = {}) {
  if (registrationOpen === false) {
    return { ok: false, code: 'BUSINESS_INVALID_OPERATION', message: 'Registration is closed' };
  }
  if (participationMode === 'individual') {
    return {
      ok: false,
      code: 'BUSINESS_INVALID_OPERATION',
      message: 'This event is individual only',
    };
  }

  const teamName = normalizeTeamName(name);
  if (!teamName) {
    return { ok: false, code: 'VALIDATION_ERROR', message: 'Team name is required' };
  }

  const captain = captainId != null ? String(captainId) : '';
  const inviteIds = [
    ...new Set(
      (Array.isArray(memberIds) ? memberIds : [])
        .map((id) => (id != null ? String(id) : ''))
        .filter((id) => id && id !== captain)
    ),
  ];

  const size = resolveRequiredTeamSize(eventTeamSize, expectedSize, inviteIds.length);

  if (
    eventTeamSize != null &&
    eventTeamSize !== '' &&
    expectedSize != null &&
    expectedSize !== '' &&
    Number(expectedSize) !== size
  ) {
    return {
      ok: false,
      code: 'BUSINESS_INVALID_OPERATION',
      message: `This event requires exactly ${size} members per team`,
    };
  }

  if (inviteIds.length !== size - 1) {
    return {
      ok: false,
      code: 'BUSINESS_INVALID_OPERATION',
      message: `Invite exactly ${size - 1} teammate${
        size - 1 === 1 ? '' : 's'
      } so the full team of ${size} can form. The team is eligible for the competition only after everyone accepts.`,
    };
  }

  if (maxParticipants != null && maxParticipants !== '' && Number(maxParticipants) > 0) {
    const maxTeams = Math.floor(Number(maxParticipants) / size);
    const active = Math.max(0, Math.floor(Number(activeTeamCount) || 0));
    if (maxTeams > 0 && active >= maxTeams) {
      return {
        ok: false,
        code: 'BUSINESS_LIMIT_EXCEEDED',
        message: `All team slots are full (${maxTeams} teams × ${size} members)`,
      };
    }
  }

  return { ok: true, teamName, size, inviteIds };
}

/**
 * Whether solo Register is allowed (group-only events must create a team instead).
 */
function canRegisterSoloForEvent(participationMode) {
  return participationMode !== 'group';
}

/**
 * Which join paths an event offers. `both` = choose individual XOR team.
 */
function participationPathsForEvent(participationMode) {
  const mode = participationMode || 'individual';
  return {
    individual: mode === 'individual' || mode === 'both',
    team: mode === 'group' || mode === 'both',
    both: mode === 'both',
  };
}

/**
 * Active individual registrations → people for the points table.
 * Includes hosts who registered themselves; skips team-mode regs.
 * @param {Array<{ mode?: string, teamId?: unknown, userId?: unknown }>} activeRegs
 * @returns {object[]}
 */
function individualsFromActiveRegistrations(activeRegs) {
  const individualUsers = [];
  for (const reg of activeRegs || []) {
    if (reg.mode === 'team' && reg.teamId) continue;
    if (!reg.userId) continue;
    const user = typeof reg.userId === 'object' ? reg.userId : { _id: reg.userId };
    const uid = String(user._id || user);
    if (!uid) continue;
    individualUsers.push(user);
  }
  return individualUsers;
}

/**
 * Open invite slots for a forming team
 * (expected − accepted members − pending community approvals).
 */
function openInviteSlots(team) {
  if (!team) return 0;
  const expected = Math.max(2, Number(team.expectedSize) || 2);
  const members = Array.isArray(team.memberIds) ? team.memberIds.length : 0;
  const pendingCommunity = Array.isArray(team.pendingCommunityApprovalIds)
    ? team.pendingCommunityApprovalIds.length
    : 0;
  return Math.max(0, expected - members - pendingCommunity);
}

/**
 * Captain, community owner, or community admin (co-admin) may withdraw a team, etc.
 * @param {{ captainId?: unknown, page?: object|null, userId?: unknown, canManageCommunityFn?: Function }} args
 */
function canManageTeamInvites({ captainId, page, userId, canManageCommunityFn }) {
  const uid = userId != null ? String(userId) : '';
  if (!uid) return false;
  const captain = captainId != null ? String(captainId._id || captainId) : '';
  if (captain && captain === uid) return true;
  if (typeof canManageCommunityFn === 'function' && page && canManageCommunityFn(page, uid)) {
    return true;
  }
  return false;
}

/**
 * Only the captain who sent invites may cancel or replace them.
 */
function canCaptainManageInvites({ captainId, userId }) {
  const uid = userId != null ? String(userId) : '';
  if (!uid) return false;
  const captain = captainId != null ? String(captainId._id || captainId) : '';
  return !!(captain && captain === uid);
}

/**
 * Roster is full and ready for the captain to tap Join Competition
 * (no pending invites or community approvals; not yet withdrawn).
 */
function canTeamJoinCompetition(team) {
  if (!team || team.status === 'withdrawn') return false;
  return isTeamRosterComplete(team);
}

/**
 * Validate fresh invite set for a forming team (replaces pending invites).
 * @returns {{ ok: true, inviteIds: string[] } | { ok: false, code: string, message: string }}
 */
function validateReplaceTeamInvitesPayload({
  team,
  memberIds = [],
  actorId,
} = {}) {
  if (!team || team.status === 'withdrawn') {
    return { ok: false, code: 'RESOURCE_NOT_FOUND', message: 'Team not found' };
  }
  if (team.isComplete || isTeamRosterComplete(team)) {
    return {
      ok: false,
      code: 'BUSINESS_INVALID_OPERATION',
      message: 'Team is already complete — invites cannot be changed',
    };
  }

  const slots = openInviteSlots(team);
  if (slots < 1) {
    return {
      ok: false,
      code: 'BUSINESS_INVALID_OPERATION',
      message: 'No open invite slots on this team',
    };
  }

  const memberSet = new Set(
    (Array.isArray(team.memberIds) ? team.memberIds : []).map((id) => String(id?._id || id))
  );
  const actor = actorId != null ? String(actorId) : '';
  const inviteIds = [
    ...new Set(
      (Array.isArray(memberIds) ? memberIds : [])
        .map((id) => (id != null ? String(id) : ''))
        .filter((id) => id && id !== actor && !memberSet.has(id))
    ),
  ];

  if (inviteIds.length !== slots) {
    return {
      ok: false,
      code: 'BUSINESS_INVALID_OPERATION',
      message: `Invite exactly ${slots} teammate${slots === 1 ? '' : 's'} to fill the team of ${Math.max(
        2,
        Number(team.expectedSize) || 2
      )}. Competition unlocks only after everyone accepts.`,
    };
  }

  return { ok: true, inviteIds };
}

/**
 * Derive per-event registration flags for the current user from regs + teams.
 * Complete teams only count as registered when an active registration exists;
 * private events stay `pending` / joinRequestPending until the host accepts.
 * Legacy complete teams with no registration row are treated as active.
 *
 * @param {{
 *   registrations?: Array<{ eventId: unknown, userId?: unknown, teamId?: unknown, status?: string }>,
 *   teams?: Array<{ _id: unknown, eventId: unknown, isComplete?: boolean, expectedSize?: number, memberIds?: unknown[], pendingInviteIds?: unknown[] }>,
 *   userId: unknown,
 *   isTeamComplete?: (team: object) => boolean,
 * }} args
 */
function resolveMyEventRegistrationFlags({
  registrations = [],
  teams = [],
  userId,
  isTeamComplete,
} = {}) {
  const uid = userId != null ? String(userId._id || userId) : '';
  const completeFn = typeof isTeamComplete === 'function' ? isTeamComplete : isTeamRosterComplete;
  const teamByEvent = Object.fromEntries(
    (teams || []).map((t) => [String(t.eventId), t])
  );

  const registeredEventIds = new Set();
  const waitlistedEventIds = new Set();
  const pendingEventIds = new Set();
  const regStatusByEvent = {};

  for (const r of registrations || []) {
    const eid = String(r.eventId);
    const isUserReg = r.userId != null && String(r.userId._id || r.userId) === uid;
    if (isUserReg) {
      regStatusByEvent[eid] = r.status;
      if (r.status === 'active') registeredEventIds.add(eid);
      if (r.status === 'waitlisted') waitlistedEventIds.add(eid);
      if (r.status === 'pending') pendingEventIds.add(eid);
    }
    const myTeam = teamByEvent[eid];
    if (
      r.teamId &&
      myTeam &&
      String(r.teamId._id || r.teamId) === String(myTeam._id) &&
      completeFn(myTeam)
    ) {
      regStatusByEvent[eid] = r.status;
      if (r.status === 'active') registeredEventIds.add(eid);
      if (r.status === 'waitlisted') waitlistedEventIds.add(eid);
      if (r.status === 'pending') pendingEventIds.add(eid);
    }
  }

  // Roster-complete teams are not registered until the captain joins the competition
  // (CommunityEventRegistration row). No legacy auto-register fallback.

  return {
    teamByEvent,
    registeredEventIds,
    waitlistedEventIds,
    pendingEventIds,
    regStatusByEvent,
  };
}

module.exports = {
  MAX_COMMUNITIES_PER_USER,
  evaluateCommunityCreateQuota,
  isTeamRosterComplete,
  evaluateEntryQuotaGate,
  validateTeamCapacity,
  normalizeTeamName,
  resolveRequiredTeamSize,
  validateCreateEventTeamPayload,
  canRegisterSoloForEvent,
  participationPathsForEvent,
  individualsFromActiveRegistrations,
  openInviteSlots,
  canManageTeamInvites,
  canCaptainManageInvites,
  canTeamJoinCompetition,
  validateReplaceTeamInvitesPayload,
  resolveMyEventRegistrationFlags,
};
