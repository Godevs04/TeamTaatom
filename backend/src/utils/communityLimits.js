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
 * Team must be full (accepted members) before competition / registration counts.
 * @param {{ expectedSize?: number, memberIds?: unknown[], pendingInviteIds?: unknown[], isComplete?: boolean }|null|undefined} team
 */
function isTeamRosterComplete(team) {
  if (!team) return false;
  if (team.isComplete) return true;
  const expected = Math.max(2, Number(team.expectedSize) || 2);
  const members = Array.isArray(team.memberIds) ? team.memberIds.length : 0;
  const pending = Array.isArray(team.pendingInviteIds) ? team.pendingInviteIds.length : 0;
  return members >= expected && pending === 0;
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

module.exports = {
  MAX_COMMUNITIES_PER_USER,
  evaluateCommunityCreateQuota,
  isTeamRosterComplete,
  evaluateEntryQuotaGate,
  validateTeamCapacity,
};
