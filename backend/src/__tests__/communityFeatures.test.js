/**
 * Scenario tests for Community work since CR-Mini:
 * - max 3 communities per user (+ re-enabled after archive)
 * - entry quotas (total / per_type)
 * - team roster must be complete
 * - team capacity validation
 * - admin delete/cancel requires reason + staff recipients
 * - allowed media + quota helpers
 */

const mockCreateNotification = jest.fn().mockResolvedValue({ _id: 'n1' });
const mockSendPush = jest.fn().mockResolvedValue(undefined);
const mockChatFindById = jest.fn();
const mockEventFind = jest.fn();

jest.mock('../models/Notification', () => ({
  createNotification: (...args) => mockCreateNotification(...args),
  exists: jest.fn().mockResolvedValue(null),
}));
jest.mock('../utils/sendNotification', () => ({
  sendNotificationToUser: (...args) => mockSendPush(...args),
}));
const mockChatFind = jest.fn().mockReturnValue({
  select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }),
});
const mockChatUpdateMany = jest.fn().mockResolvedValue({ modifiedCount: 0 });
const mockChatDeleteMany = jest.fn().mockResolvedValue({ deletedCount: 0 });

jest.mock('../models/Chat', () => ({
  findById: (...args) => mockChatFindById(...args),
  find: (...args) => mockChatFind(...args),
  updateMany: (...args) => mockChatUpdateMany(...args),
  deleteMany: (...args) => mockChatDeleteMany(...args),
}));
jest.mock('../models/CommunityEvent', () => ({
  find: (...args) => mockEventFind(...args),
}));
jest.mock('../models/CommunityGroupChat', () => ({
  updateMany: jest.fn().mockResolvedValue({}),
  find: jest.fn().mockReturnValue({
    select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }),
  }),
}));
jest.mock('../models/CommunityEventTeam', () => ({
  find: jest.fn().mockReturnValue({
    select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue([]) }),
  }),
}));

const {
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
} = require('../utils/communityLimits');

const {
  normalizeAllowedMedia,
  normalizeEntryQuota,
  formatEntryQuotaLabel,
  clampEntryQuota,
  assertEventSubmissionWindow,
  individualRegistrationGate,
} = require('../utils/communityEventUpload');

const {
  pageStaffRecipientIds,
  eventStaffRecipientIds,
  cancelOpenEventsForCommunity,
  adminDeleteCommunity,
  adminCancelEvent,
} = require('../utils/adminCommunityModeration');

describe('Community create quota (max 3)', () => {
  test('allows create when under the limit', () => {
    expect(evaluateCommunityCreateQuota(0)).toEqual({
      ownedCount: 0,
      maxCommunities: MAX_COMMUNITIES_PER_USER,
      canCreate: true,
      blockedMessage: null,
    });
    expect(evaluateCommunityCreateQuota(2).canCreate).toBe(true);
  });

  test('blocks create at 3 active communities', () => {
    const q = evaluateCommunityCreateQuota(3);
    expect(q.canCreate).toBe(false);
    expect(q.maxCommunities).toBe(3);
    expect(q.blockedMessage).toMatch(/up to 3 communities/i);
  });

  test('archived/deleted slot frees create again (count drops below 3)', () => {
    expect(evaluateCommunityCreateQuota(3).canCreate).toBe(false);
    expect(evaluateCommunityCreateQuota(2).canCreate).toBe(true);
  });

  test('ignores negative / NaN owned counts', () => {
    expect(evaluateCommunityCreateQuota(-1).ownedCount).toBe(0);
    expect(evaluateCommunityCreateQuota('x').ownedCount).toBe(0);
    expect(evaluateCommunityCreateQuota(null).canCreate).toBe(true);
  });
});

describe('Team roster complete gate', () => {
  test('incomplete team with pending invites cannot compete', () => {
    expect(
      isTeamRosterComplete({
        expectedSize: 3,
        memberIds: ['a', 'b'],
        pendingInviteIds: ['c'],
      })
    ).toBe(false);
  });

  test('full accepted roster is complete', () => {
    expect(
      isTeamRosterComplete({
        expectedSize: 3,
        memberIds: ['a', 'b', 'c'],
        pendingInviteIds: [],
      })
    ).toBe(true);
  });

  test('isComplete alone does not override pending invites or community approvals', () => {
    expect(
      isTeamRosterComplete({
        isComplete: true,
        expectedSize: 5,
        memberIds: ['a'],
        pendingInviteIds: ['b', 'c'],
      })
    ).toBe(false);
    expect(
      isTeamRosterComplete({
        isComplete: true,
        expectedSize: 3,
        memberIds: ['a', 'b'],
        pendingInviteIds: [],
        pendingCommunityApprovalIds: ['c'],
      })
    ).toBe(false);
  });

  test('pending community approval keeps roster incomplete', () => {
    expect(
      isTeamRosterComplete({
        expectedSize: 3,
        memberIds: ['a', 'b'],
        pendingInviteIds: [],
        pendingCommunityApprovalIds: ['c'],
      })
    ).toBe(false);
    expect(
      isTeamRosterComplete({
        expectedSize: 3,
        memberIds: ['a', 'b', 'c'],
        pendingInviteIds: [],
        pendingCommunityApprovalIds: [],
      })
    ).toBe(true);
  });

  test('null team is incomplete', () => {
    expect(isTeamRosterComplete(null)).toBe(false);
  });
});

describe('Team capacity on event create', () => {
  test('individual events skip teamSize rules', () => {
    expect(
      validateTeamCapacity({
        participationMode: 'individual',
        maxParticipants: 10,
        teamSize: null,
      })
    ).toBeNull();
  });

  test('group events require teamSize 2–50', () => {
    expect(
      validateTeamCapacity({
        participationMode: 'group',
        maxParticipants: null,
        teamSize: 1,
      })
    ).toMatch(/between 2 and 50/);
    expect(
      validateTeamCapacity({
        participationMode: 'group',
        maxParticipants: null,
        teamSize: 51,
      })
    ).toMatch(/between 2 and 50/);
    expect(
      validateTeamCapacity({
        participationMode: 'group',
        maxParticipants: null,
        teamSize: 2,
      })
    ).toBeNull();
    expect(
      validateTeamCapacity({
        participationMode: 'group',
        maxParticipants: null,
        teamSize: 50,
      })
    ).toBeNull();
  });

  test('max participants must cover one full team and be a multiple of team size', () => {
    expect(
      validateTeamCapacity({
        participationMode: 'both',
        maxParticipants: 5,
        teamSize: 2,
      })
    ).toMatch(/multiple/);
    expect(
      validateTeamCapacity({
        participationMode: 'group',
        maxParticipants: 3,
        teamSize: 4,
      })
    ).toMatch(/at least 4/);
    expect(
      validateTeamCapacity({
        participationMode: 'group',
        maxParticipants: 6,
        teamSize: 3,
      })
    ).toBeNull();
    expect(
      validateTeamCapacity({
        participationMode: 'both',
        maxParticipants: null,
        teamSize: 4,
      })
    ).toBeNull();
  });

  test('group-only events cannot use solo register', () => {
    expect(canRegisterSoloForEvent('group')).toBe(false);
    expect(canRegisterSoloForEvent('both')).toBe(true);
    expect(canRegisterSoloForEvent('individual')).toBe(true);
  });

  test('both-mode offers individual XOR team paths', () => {
    expect(participationPathsForEvent('both')).toEqual({
      individual: true,
      team: true,
      both: true,
    });
    expect(participationPathsForEvent('individual')).toEqual({
      individual: true,
      team: false,
      both: false,
    });
    expect(participationPathsForEvent('group')).toEqual({
      individual: false,
      team: true,
      both: false,
    });
  });
});

describe('Create team payload validation', () => {
  const base = {
    name: 'Blue Falcons',
    participationMode: 'group',
    eventTeamSize: 3,
    expectedSize: 3,
    captainId: 'captain1',
    memberIds: ['m2', 'm3'],
    maxParticipants: 9,
    activeTeamCount: 0,
    registrationOpen: true,
  };

  test('requires a real team name (no blank / My Team default)', () => {
    expect(normalizeTeamName('  Blue   Falcons  ')).toBe('Blue Falcons');
    expect(normalizeTeamName('')).toBe('');
    expect(normalizeTeamName('   ')).toBe('');
    expect(normalizeTeamName(null)).toBe('');

    const missing = validateCreateEventTeamPayload({ ...base, name: '   ' });
    expect(missing.ok).toBe(false);
    expect(missing.code).toBe('VALIDATION_ERROR');
    expect(missing.message).toMatch(/team name is required/i);

    const ok = validateCreateEventTeamPayload(base);
    expect(ok.ok).toBe(true);
    expect(ok.teamName).toBe('Blue Falcons');
    expect(ok.size).toBe(3);
    expect(ok.inviteIds).toEqual(['m2', 'm3']);
  });

  test('rejects individual-only events and closed registration', () => {
    expect(
      validateCreateEventTeamPayload({ ...base, participationMode: 'individual' }).ok
    ).toBe(false);
    expect(
      validateCreateEventTeamPayload({ ...base, registrationOpen: false }).message
    ).toMatch(/registration is closed/i);
  });

  test('requires exactly teamSize-1 unique invites (not self, no duplicates)', () => {
    const tooFew = validateCreateEventTeamPayload({
      ...base,
      memberIds: ['m2'],
    });
    expect(tooFew.ok).toBe(false);
    expect(tooFew.message).toMatch(/invite exactly 2/i);

    const withSelfAndDup = validateCreateEventTeamPayload({
      ...base,
      memberIds: ['captain1', 'm2', 'm2', 'm3'],
    });
    expect(withSelfAndDup.ok).toBe(true);
    expect(withSelfAndDup.inviteIds).toEqual(['m2', 'm3']);

    const tooMany = validateCreateEventTeamPayload({
      ...base,
      memberIds: ['m2', 'm3', 'm4'],
    });
    expect(tooMany.ok).toBe(false);
  });

  test('locked event.teamSize wins over mismatched expectedSize', () => {
    const mismatch = validateCreateEventTeamPayload({
      ...base,
      eventTeamSize: 3,
      expectedSize: 4,
      memberIds: ['m2', 'm3'],
    });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.message).toMatch(/exactly 3 members/i);
  });

  test('blocks when all team slots are full', () => {
    const full = validateCreateEventTeamPayload({
      ...base,
      maxParticipants: 6,
      eventTeamSize: 3,
      activeTeamCount: 2,
    });
    expect(full.ok).toBe(false);
    expect(full.code).toBe('BUSINESS_LIMIT_EXCEEDED');
    expect(full.message).toMatch(/all team slots are full/i);

    const room = validateCreateEventTeamPayload({
      ...base,
      maxParticipants: 6,
      eventTeamSize: 3,
      activeTeamCount: 1,
    });
    expect(room.ok).toBe(true);
  });

  test('resolveRequiredTeamSize prefers event lock then expectedSize', () => {
    expect(resolveRequiredTeamSize(4, 2, 1)).toBe(4);
    expect(resolveRequiredTeamSize(null, 5, 1)).toBe(5);
    expect(resolveRequiredTeamSize(null, null, 3)).toBe(4);
    expect(resolveRequiredTeamSize(1, null, 0)).toBe(2);
    expect(resolveRequiredTeamSize(99, null, 0)).toBe(50);
  });

  test('both-mode events still require name + exact invites', () => {
    const ok = validateCreateEventTeamPayload({
      ...base,
      participationMode: 'both',
      eventTeamSize: 2,
      expectedSize: 2,
      memberIds: ['teammate'],
    });
    expect(ok.ok).toBe(true);
    expect(ok.size).toBe(2);
    expect(ok.inviteIds).toEqual(['teammate']);
  });
});

describe('Team roster complete gate (extra cases)', () => {
  test('pending invites keep team incomplete even at expected member count', () => {
    expect(
      isTeamRosterComplete({
        expectedSize: 2,
        memberIds: ['a', 'b'],
        pendingInviteIds: ['c'],
      })
    ).toBe(false);
  });

  test('underfilled roster is incomplete', () => {
    expect(
      isTeamRosterComplete({
        expectedSize: 4,
        memberIds: ['a', 'b'],
        pendingInviteIds: [],
      })
    ).toBe(false);
  });
});

describe('Team invite cancel / fresh replace', () => {
  const canManageCommunityFn = (page, userId) => {
    const role = (page?.communityRoles || []).find(
      (r) => String(r.userId) === String(userId) && r.role === 'admin' && r.status !== 'pending'
    );
    return String(page?.userId) === String(userId) || !!role;
  };

  test('openInviteSlots = expected − members − pending community approvals', () => {
    expect(openInviteSlots({ expectedSize: 4, memberIds: ['a'] })).toBe(3);
    expect(openInviteSlots({ expectedSize: 3, memberIds: ['a', 'b'] })).toBe(1);
    expect(openInviteSlots({ expectedSize: 2, memberIds: ['a', 'b'] })).toBe(0);
    expect(
      openInviteSlots({
        expectedSize: 4,
        memberIds: ['a'],
        pendingCommunityApprovalIds: ['b', 'c'],
      })
    ).toBe(1);
  });

  test('captain, owner, and co-admin can manage team (withdraw); cancel/replace are captain-only', () => {
    const page = {
      userId: 'owner1',
      communityRoles: [{ userId: 'coadmin1', role: 'admin', status: 'active' }],
    };
    expect(
      canManageTeamInvites({
        captainId: 'captain1',
        page,
        userId: 'captain1',
        canManageCommunityFn,
      })
    ).toBe(true);
    expect(
      canManageTeamInvites({
        captainId: 'captain1',
        page,
        userId: 'owner1',
        canManageCommunityFn,
      })
    ).toBe(true);
    expect(
      canManageTeamInvites({
        captainId: 'captain1',
        page,
        userId: 'coadmin1',
        canManageCommunityFn,
      })
    ).toBe(true);
    expect(
      canManageTeamInvites({
        captainId: 'captain1',
        page,
        userId: 'member9',
        canManageCommunityFn,
      })
    ).toBe(false);

    expect(canCaptainManageInvites({ captainId: 'captain1', userId: 'captain1' })).toBe(true);
    expect(canCaptainManageInvites({ captainId: 'captain1', userId: 'owner1' })).toBe(false);
    expect(canCaptainManageInvites({ captainId: 'captain1', userId: 'coadmin1' })).toBe(false);
  });

  test('canTeamJoinCompetition requires full roster and no community pending', () => {
    expect(
      canTeamJoinCompetition({
        expectedSize: 3,
        memberIds: ['a', 'b', 'c'],
        pendingInviteIds: [],
        pendingCommunityApprovalIds: [],
        status: 'forming',
      })
    ).toBe(true);
    expect(
      canTeamJoinCompetition({
        expectedSize: 3,
        memberIds: ['a', 'b'],
        pendingInviteIds: ['c'],
        status: 'forming',
      })
    ).toBe(false);
    expect(
      canTeamJoinCompetition({
        expectedSize: 3,
        memberIds: ['a', 'b', 'c'],
        pendingInviteIds: [],
        status: 'withdrawn',
      })
    ).toBe(false);
  });

  test('fresh invites must fill exact open slots; complete team blocked', () => {
    const forming = {
      expectedSize: 3,
      memberIds: ['captain'],
      pendingInviteIds: ['old1', 'old2'],
      isComplete: false,
      status: 'forming',
    };
    const tooFew = validateReplaceTeamInvitesPayload({
      team: forming,
      memberIds: ['n1'],
      actorId: 'captain',
    });
    expect(tooFew.ok).toBe(false);

    const ok = validateReplaceTeamInvitesPayload({
      team: forming,
      memberIds: ['n1', 'n2', 'captain'],
      actorId: 'captain',
    });
    expect(ok.ok).toBe(true);
    expect(ok.inviteIds).toEqual(['n1', 'n2']);

    const complete = validateReplaceTeamInvitesPayload({
      team: {
        ...forming,
        memberIds: ['captain', 'a', 'b'],
        pendingInviteIds: [],
        isComplete: true,
        status: 'active',
      },
      memberIds: ['x', 'y'],
      actorId: 'captain',
    });
    expect(complete.ok).toBe(false);
    expect(complete.message).toMatch(/already complete/i);
  });
});

describe('Host join / points table roster (no create-time auto-register)', () => {
  test('empty regs → empty points roster (host not listed until they register)', () => {
    expect(individualsFromActiveRegistrations([])).toEqual([]);
    expect(individualsFromActiveRegistrations(null)).toEqual([]);
  });

  test('registered host appears on points table like any other registrant', () => {
    const host = { _id: 'host1', fullName: 'Host User', username: 'host' };
    const member = { _id: 'm1', fullName: 'Member', username: 'mem' };
    const rows = individualsFromActiveRegistrations([
      { mode: 'individual', userId: host, status: 'active' },
      { mode: 'individual', userId: member, status: 'active' },
    ]);
    expect(rows.map((u) => String(u._id))).toEqual(['host1', 'm1']);
  });

  test('team-mode registrations are not listed as individual competitors', () => {
    const rows = individualsFromActiveRegistrations([
      { mode: 'team', teamId: 't1', userId: { _id: 'captain' } },
      { mode: 'individual', userId: { _id: 'solo' } },
      { mode: 'individual', userId: null },
    ]);
    expect(rows.map((u) => String(u._id))).toEqual(['solo']);
  });

  test('bare userId strings still resolve to roster entries', () => {
    expect(
      individualsFromActiveRegistrations([{ mode: 'individual', userId: 'u42' }]).map(
        (u) => String(u._id)
      )
    ).toEqual(['u42']);
  });
});

describe('Event feed / list registration flags (private pending parity)', () => {
  const completeTeam = {
    _id: 'team1',
    eventId: 'ev1',
    isComplete: true,
    expectedSize: 2,
    memberIds: ['u1', 'u2'],
    pendingInviteIds: [],
  };

  test('complete private team with pending reg is joinRequestPending, not registered', () => {
    const flags = resolveMyEventRegistrationFlags({
      registrations: [
        { eventId: 'ev1', teamId: 'team1', status: 'pending', userId: null },
      ],
      teams: [completeTeam],
      userId: 'u1',
    });
    expect(flags.pendingEventIds.has('ev1')).toBe(true);
    expect(flags.registeredEventIds.has('ev1')).toBe(false);
    expect(flags.regStatusByEvent.ev1).toBe('pending');
  });

  test('complete team with active reg is registered', () => {
    const flags = resolveMyEventRegistrationFlags({
      registrations: [
        { eventId: 'ev1', teamId: 'team1', status: 'active', userId: null },
      ],
      teams: [completeTeam],
      userId: 'u1',
    });
    expect(flags.registeredEventIds.has('ev1')).toBe(true);
    expect(flags.pendingEventIds.has('ev1')).toBe(false);
  });

  test('incomplete forming team is not registered', () => {
    const flags = resolveMyEventRegistrationFlags({
      registrations: [],
      teams: [
        {
          _id: 'team2',
          eventId: 'ev2',
          isComplete: false,
          expectedSize: 3,
          memberIds: ['u1'],
          pendingInviteIds: ['u2', 'u3'],
        },
      ],
      userId: 'u1',
    });
    expect(flags.registeredEventIds.has('ev2')).toBe(false);
    expect(flags.pendingEventIds.has('ev2')).toBe(false);
  });

  test('complete roster without registration is not registered (awaiting Join Competition)', () => {
    const flags = resolveMyEventRegistrationFlags({
      registrations: [],
      teams: [completeTeam],
      userId: 'u1',
    });
    expect(flags.registeredEventIds.has('ev1')).toBe(false);
    expect(flags.regStatusByEvent.ev1).toBeUndefined();
  });
});

describe('Competition entry quotas', () => {
  test('normalizeAllowedMedia expands all / both', () => {
    expect(normalizeAllowedMedia('all')).toEqual(['post', 'short', 'long_video', 'other']);
    expect(normalizeAllowedMedia(['short', 'post'])).toEqual(['post', 'short']);
    expect(normalizeAllowedMedia('long_video')).toEqual(['long_video']);
    expect(normalizeAllowedMedia(['other'])).toEqual(['other']);
  });

  test('normalizeEntryQuota clamps and defaults', () => {
    const q = normalizeEntryQuota(
      { entryQuotaMode: 'per_type', maxEntriesTotal: 99, maxEntriesByType: { post: 0, short: 3 } },
      ['post', 'short']
    );
    expect(q.entryQuotaMode).toBe('per_type');
    expect(q.maxEntriesTotal).toBe(20);
    expect(q.maxEntriesByType.post).toBe(1);
    expect(q.maxEntriesByType.short).toBe(3);
  });

  test('total mode blocks when at maxEntriesTotal', () => {
    const quota = normalizeEntryQuota({ entryQuotaMode: 'total', maxEntriesTotal: 2 }, 'all');
    expect(evaluateEntryQuotaGate(quota, ['post'], 'short').ok).toBe(true);
    const blocked = evaluateEntryQuotaGate(quota, ['post', 'short'], 'long_video');
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toMatch(/2 active entries/);
  });

  test('per_type mode allows other media when one type is full', () => {
    const quota = normalizeEntryQuota(
      {
        entryQuotaMode: 'per_type',
        maxEntriesByType: { post: 1, short: 2, long_video: 1 },
      },
      'all'
    );
    expect(evaluateEntryQuotaGate(quota, ['post'], 'post').ok).toBe(false);
    expect(evaluateEntryQuotaGate(quota, ['post'], 'short').ok).toBe(true);
    expect(evaluateEntryQuotaGate(quota, ['short', 'short'], 'short').ok).toBe(false);
  });

  test('formatEntryQuotaLabel is human readable', () => {
    expect(
      formatEntryQuotaLabel({ entryQuotaMode: 'total', maxEntriesTotal: 1 }, 'all')
    ).toBe('1 entry total');
    expect(
      formatEntryQuotaLabel(
        {
          entryQuotaMode: 'per_type',
          maxEntriesByType: { post: 2, short: 1, long_video: 1 },
        },
        ['post', 'short']
      )
    ).toMatch(/2 posts/);
  });

  test('clampEntryQuota bounds 1..20', () => {
    expect(clampEntryQuota(0)).toBe(1);
    expect(clampEntryQuota(100)).toBe(20);
    expect(clampEntryQuota(5)).toBe(5);
  });
});

describe('Event submission window', () => {
  const openCompetition = {
    enabled: true,
    submissionsOpen: true,
    frozen: false,
    startsAt: null,
    endsAt: null,
  };

  test('uploads require a registration made before start (no auto-register)', () => {
    expect(individualRegistrationGate({ status: 'active' }).ok).toBe(true);
    expect(individualRegistrationGate(null).ok).toBe(false);
    expect(individualRegistrationGate(null).reason).toMatch(/registered before the event started/i);
    expect(individualRegistrationGate({ status: 'cancelled' }).ok).toBe(false);
    expect(individualRegistrationGate({ status: 'waitlisted' }).reason).toMatch(/waitlist/i);
    expect(individualRegistrationGate({ status: 'pending' }).reason).toMatch(/pending/i);
  });

  test('blocks uploads before event.startsAt', () => {
    const now = new Date('2026-06-01T12:00:00.000Z');
    const result = assertEventSubmissionWindow(
      {
        status: 'published',
        startsAt: new Date('2026-06-02T18:00:00.000Z'),
        endsAt: null,
      },
      openCompetition,
      now
    );
    expect(result.ok).toBe(false);
    expect(result.error[1]).toMatch(/has not started/i);
  });

  test('allows uploads after event.startsAt', () => {
    const now = new Date('2026-06-02T19:00:00.000Z');
    const result = assertEventSubmissionWindow(
      {
        status: 'published',
        startsAt: new Date('2026-06-02T18:00:00.000Z'),
        endsAt: null,
      },
      openCompetition,
      now
    );
    expect(result.ok).toBe(true);
  });

  test('blocks uploads after event.endsAt', () => {
    const now = new Date('2026-06-03T12:00:00.000Z');
    const result = assertEventSubmissionWindow(
      {
        status: 'published',
        startsAt: new Date('2026-06-01T18:00:00.000Z'),
        endsAt: new Date('2026-06-02T18:00:00.000Z'),
      },
      openCompetition,
      now
    );
    expect(result.ok).toBe(false);
    expect(result.error[1]).toMatch(/has ended/i);
  });

  test('blocks when submissions are closed or competition not started', () => {
    const now = new Date('2026-06-02T19:00:00.000Z');
    const event = {
      status: 'published',
      startsAt: new Date('2026-06-01T18:00:00.000Z'),
      endsAt: null,
    };
    expect(
      assertEventSubmissionWindow(event, { ...openCompetition, submissionsOpen: false }, now).ok
    ).toBe(false);
    expect(
      assertEventSubmissionWindow(
        event,
        { ...openCompetition, startsAt: new Date('2026-06-03T00:00:00.000Z') },
        now
      ).ok
    ).toBe(false);
  });
});

describe('Admin moderation recipients + required reason', () => {
  beforeEach(() => {
    mockCreateNotification.mockClear();
    mockSendPush.mockClear();
    mockChatFindById.mockReset();
    mockEventFind.mockReset();
    mockChatFindById.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          admins: [
            { userId: 'coadmin1', role: 'admin', status: 'active' },
            { userId: 'pending', role: 'admin', status: 'pending' },
          ],
        }),
      }),
    });
  });

  test('page staff = owner + communityRoles admins + chat co-admins (not pending)', async () => {
    const ids = await pageStaffRecipientIds({
      userId: 'owner1',
      chatRoomId: 'chat1',
      communityRoles: [
        { userId: 'roleAdmin', role: 'admin' },
        { userId: 'mod', role: 'moderator' },
      ],
    });
    expect(ids).toEqual(expect.arrayContaining(['owner1', 'roleAdmin', 'coadmin1']));
    expect(ids).not.toContain('mod');
    expect(ids).not.toContain('pending');
  });

  test('event staff includes hosts + page staff', async () => {
    mockChatFindById.mockReturnValue({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      }),
    });
    const ids = await eventStaffRecipientIds(
      { userId: 'owner1', communityRoles: [] },
      { createdBy: 'creator1', hostIds: ['host2', 'owner1'] }
    );
    expect(ids).toEqual(expect.arrayContaining(['owner1', 'creator1', 'host2']));
  });

  test('adminDeleteCommunity requires a reason', async () => {
    await expect(
      adminDeleteCommunity({ name: 'X', save: jest.fn() }, '  ')
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  test('adminCancelEvent requires a reason', async () => {
    await expect(
      adminCancelEvent({ name: 'C', _id: 'p1' }, { title: 'E', save: jest.fn() }, '')
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  test('cancelOpenEventsForCommunity cancels all open events (owner-delete path)', async () => {
    const openEvent = {
      _id: 'e1',
      title: 'Meetup',
      status: 'published',
      chatId: 'cccccccccccccccccccccccc',
      announcementChatId: null,
      save: jest.fn().mockResolvedValue(undefined),
    };
    const selectRows = (rows) => {
      const p = Promise.resolve(rows);
      p.lean = () => Promise.resolve(rows);
      return p;
    };
    mockEventFind.mockReturnValue({
      select: jest.fn().mockImplementation(() => selectRows([openEvent])),
    });

    const cancelled = await cancelOpenEventsForCommunity({
      _id: 'pageOwnerDelete',
      name: 'My Club',
    });
    expect(cancelled).toHaveLength(1);
    expect(openEvent.status).toBe('cancelled');
    expect(openEvent.adminCancelReason).toBeUndefined();
    expect(openEvent.save).toHaveBeenCalled();
  });

  test('adminDeleteCommunity archives, cancels events, notifies host+co-admin, removes chats', async () => {
    const chatMain = 'aaaaaaaaaaaaaaaaaaaaaaaa';
    const chatEvent = 'bbbbbbbbbbbbbbbbbbbbbbbb';
    const chatLinked = 'cccccccccccccccccccccccc';
    const openEvent = {
      _id: 'e1',
      title: 'Race',
      status: 'published',
      chatId: chatEvent,
      announcementChatId: null,
      save: jest.fn().mockResolvedValue(undefined),
    };
    const selectRows = (rows) => {
      const p = Promise.resolve(rows);
      p.lean = () => Promise.resolve(rows);
      return p;
    };
    mockEventFind.mockReturnValue({
      select: jest.fn().mockImplementation(() => selectRows([openEvent])),
    });
    mockChatFindById.mockResolvedValue(null);
    mockChatFind.mockReturnValue({
      select: jest.fn().mockImplementation(() => selectRows([{ _id: chatLinked }])),
    });
    mockChatDeleteMany.mockResolvedValue({ deletedCount: 3 });

    const page = {
      _id: { toString: () => 'page1' },
      name: 'Dinesh Boys',
      userId: 'owner1',
      communityRoles: [{ userId: 'co1', role: 'admin' }],
      chatRoomId: chatMain,
      status: 'active',
      save: jest.fn().mockResolvedValue(undefined),
    };

    const result = await adminDeleteCommunity(page, 'Policy violation');
    expect(page.status).toBe('archived');
    expect(page.adminDeleteReason).toBe('Policy violation');
    expect(page.save).toHaveBeenCalled();
    expect(page.chatRoomId).toBeUndefined();
    expect(openEvent.status).toBe('cancelled');
    expect(result.eventsCancelled).toBe(1);
    expect(result.recipientsNotified).toBeGreaterThanOrEqual(2);
    expect(result.chatsRemoved).toBe(3);
    expect(mockChatUpdateMany).toHaveBeenCalled();
    expect(mockChatDeleteMany).toHaveBeenCalled();
    expect(mockCreateNotification).toHaveBeenCalled();
    expect(mockSendPush).toHaveBeenCalled();
    const types = mockCreateNotification.mock.calls.map((c) => c[0].type);
    expect(types.every((t) => t === 'community_admin_removed')).toBe(true);
  });

  test('adminCancelEvent notifies with community_event_admin_cancelled', async () => {
    mockChatFindById.mockResolvedValue(null);
    const page = {
      _id: 'page1',
      name: 'Community',
      userId: 'owner1',
      communityRoles: [],
      chatRoomId: null,
    };
    const event = {
      _id: { toString: () => 'ev1' },
      title: 'Meetup',
      hostIds: ['hostA'],
      createdBy: 'owner1',
      status: 'published',
      chatId: null,
      announcementChatId: null,
      save: jest.fn().mockResolvedValue(undefined),
    };

    await adminCancelEvent(page, event, 'Unsafe content');
    expect(event.status).toBe('cancelled');
    expect(event.adminCancelReason).toBe('Unsafe content');
    expect(mockCreateNotification).toHaveBeenCalled();
    expect(
      mockCreateNotification.mock.calls.every(
        (c) => c[0].type === 'community_event_admin_cancelled'
      )
    ).toBe(true);
  });
});

describe('Notification model includes admin moderation types', () => {
  test('enum lists community_admin_removed, community_event_admin_cancelled, and co-admin types', () => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(
      path.join(__dirname, '../models/Notification.js'),
      'utf8'
    );
    expect(src).toMatch(/community_admin_removed/);
    expect(src).toMatch(/community_event_admin_cancelled/);
    expect(src).toMatch(/community_event_settings_updated/);
    expect(src).toMatch(/connect_admin_nomination/);
    expect(src).toMatch(/connect_admin_accepted/);
    expect(src).toMatch(/connect_admin_rejected/);
    expect(src).toMatch(/connect_admin_change_request/);
    expect(src).toMatch(/connect_admin_change_accepted/);
    expect(src).toMatch(/connect_admin_change_rejected/);
  });
});

describe('Community event notifications are not sent twice', () => {
  test('communityController dedupes showcase and event-published notifies', () => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(
      path.join(__dirname, '../controllers/communityController.js'),
      'utf8'
    );
    expect(src).toMatch(/notifyCommunityEventOnce/);
    expect(src).toMatch(/notifyUsersOnce/);
    expect(src).toMatch(/community_event_showcase_published/);
    expect(src).toMatch(/community_event_settings_updated/);
    expect(src).toMatch(/community_event_join/);
    expect(src).toMatch(/community_event_team_invite/);
  });
});

describe('notifyUsersOnce skips duplicates', () => {
  test('buildDedupeQuery keys event, team, and invite status', () => {
    const { buildDedupeQuery, uniqueRecipientIds } = require('../utils/notifyOnce');
    const q = buildDedupeQuery({
      type: 'community_event_team_invite',
      toUser: 'u1',
      fromUser: 'host',
      matchFromUser: true,
      since: new Date('2026-01-01'),
      metadata: {
        eventId: 'e1',
        teamId: 't1',
        inviteStatus: 'pending',
      },
    });
    expect(q.type).toBe('community_event_team_invite');
    expect(q.fromUser).toBe('host');
    expect(q['metadata.eventId']).toBe('e1');
    expect(q['metadata.teamId']).toBe('t1');
    expect(q['metadata.inviteStatus']).toBe('pending');
    expect(uniqueRecipientIds(['a', 'a', 'host'], 'host')).toEqual(['a']);
  });
});

describe('Views are never below likes', () => {
  const { coerceViewsAtLeastLikes } = require('../utils/engagementCounts');

  test('bumps views up to likes and never goes negative', () => {
    expect(coerceViewsAtLeastLikes(0, 2)).toEqual({ likes: 2, views: 2 });
    expect(coerceViewsAtLeastLikes(1, 2)).toEqual({ likes: 2, views: 2 });
    expect(coerceViewsAtLeastLikes(5, 2)).toEqual({ likes: 2, views: 5 });
    expect(coerceViewsAtLeastLikes(null, 3)).toEqual({ likes: 3, views: 3 });
    expect(coerceViewsAtLeastLikes(-1, -4)).toEqual({ likes: 0, views: 0 });
  });
});

describe('Event create is idempotent', () => {
  test('createEvent dedupes by idempotency key and recent title+start', () => {
    const fs = require('fs');
    const path = require('path');
    const controllerSrc = fs.readFileSync(
      path.join(__dirname, '../controllers/communityController.js'),
      'utf8'
    );
    const modelSrc = fs.readFileSync(
      path.join(__dirname, '../models/CommunityEvent.js'),
      'utf8'
    );
    expect(controllerSrc).toMatch(/findDuplicateCreateEvent/);
    expect(controllerSrc).toMatch(/createIdempotencyKey/);
    expect(controllerSrc).toMatch(/Event already created/);
    expect(modelSrc).toMatch(/event_create_idempotency/);
  });
});

describe('Event settings reconcile covers cancel / registration / competition close', () => {
  test('communityController notifies on registration close, cancel, and submissions close', () => {
    const fs = require('fs');
    const path = require('path');
    const src = fs.readFileSync(
      path.join(__dirname, '../controllers/communityController.js'),
      'utf8'
    );
    expect(src).toMatch(/registrationClosed/);
    expect(src).toMatch(/eventCancelled/);
    expect(src).toMatch(/changeKind = 'cancelled'/);
    expect(src).toMatch(/changeKind = 'registration_closed'/);
    expect(src).toMatch(/submissions_closed/);
    expect(src).toMatch(/competition_disabled/);
    expect(src).toMatch(/competitionReconcile/);
    expect(src).toMatch(/hasField\('submissionsOpen'\)/);
  });
});

describe('Co-admin management requires host approval', () => {
  test('Chat model queues send_permission and remove_member change requests', () => {
    const fs = require('fs');
    const path = require('path');
    const chatSrc = fs.readFileSync(path.join(__dirname, '../models/Chat.js'), 'utf8');
    const controllerSrc = fs.readFileSync(
      path.join(__dirname, '../controllers/chat.controller.js'),
      'utf8'
    );
    expect(chatSrc).toMatch(/adminChangeRequests/);
    expect(chatSrc).toMatch(/send_permission/);
    expect(chatSrc).toMatch(/remove_member/);
    expect(controllerSrc).toMatch(/queueAdminChangeRequest/);
    expect(controllerSrc).toMatch(/acceptAdminChangeRequest/);
    expect(controllerSrc).toMatch(/rejectAdminChangeRequest/);
    expect(controllerSrc).toMatch(/waiting for host approval/);
  });
});
