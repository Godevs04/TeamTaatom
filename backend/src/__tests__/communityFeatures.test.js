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
}));
jest.mock('../utils/sendNotification', () => ({
  sendNotificationToUser: (...args) => mockSendPush(...args),
}));
jest.mock('../models/Chat', () => ({
  findById: (...args) => mockChatFindById(...args),
}));
jest.mock('../models/CommunityEvent', () => ({
  find: (...args) => mockEventFind(...args),
}));

const {
  MAX_COMMUNITIES_PER_USER,
  evaluateCommunityCreateQuota,
  isTeamRosterComplete,
  evaluateEntryQuotaGate,
  validateTeamCapacity,
} = require('../utils/communityLimits');

const {
  normalizeAllowedMedia,
  normalizeEntryQuota,
  formatEntryQuotaLabel,
  clampEntryQuota,
  assertEventSubmissionWindow,
} = require('../utils/communityEventUpload');

const {
  pageStaffRecipientIds,
  eventStaffRecipientIds,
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

  test('isComplete flag short-circuits', () => {
    expect(
      isTeamRosterComplete({
        isComplete: true,
        expectedSize: 5,
        memberIds: ['a'],
        pendingInviteIds: ['b', 'c'],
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
  });

  test('max participants must be multiple of team size', () => {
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
        maxParticipants: 6,
        teamSize: 3,
      })
    ).toBeNull();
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

  test('adminDeleteCommunity archives, cancels events, notifies host+co-admin', async () => {
    const openEvent = {
      _id: 'e1',
      title: 'Race',
      status: 'published',
      chatId: null,
      announcementChatId: null,
      save: jest.fn().mockResolvedValue(undefined),
    };
    mockEventFind.mockReturnValue({
      select: jest.fn().mockResolvedValue([openEvent]),
    });
    mockChatFindById.mockResolvedValue(null);

    const page = {
      _id: { toString: () => 'page1' },
      name: 'Dinesh Boys',
      userId: 'owner1',
      communityRoles: [{ userId: 'co1', role: 'admin' }],
      chatRoomId: null,
      status: 'active',
      save: jest.fn().mockResolvedValue(undefined),
    };

    const result = await adminDeleteCommunity(page, 'Policy violation');
    expect(page.status).toBe('archived');
    expect(page.adminDeleteReason).toBe('Policy violation');
    expect(page.save).toHaveBeenCalled();
    expect(openEvent.status).toBe('cancelled');
    expect(result.eventsCancelled).toBe(1);
    expect(result.recipientsNotified).toBeGreaterThanOrEqual(2);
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
    expect(src).toMatch(/connect_admin_nomination/);
    expect(src).toMatch(/connect_admin_accepted/);
    expect(src).toMatch(/connect_admin_rejected/);
    expect(src).toMatch(/connect_admin_change_request/);
    expect(src).toMatch(/connect_admin_change_accepted/);
    expect(src).toMatch(/connect_admin_change_rejected/);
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
