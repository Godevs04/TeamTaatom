const mongoose = require('mongoose');
const ConnectPage = require('../models/ConnectPage');
const ConnectFollow = require('../models/ConnectFollow');
const Chat = require('../models/Chat');
const User = require('../models/User');
const Post = require('../models/Post');
const Like = require('../models/Like');
const CommunityGroupChat = require('../models/CommunityGroupChat');
const CommunityGroupJoinRequest = require('../models/CommunityGroupJoinRequest');
const CommunityEvent = require('../models/CommunityEvent');
const CommunityEventTeam = require('../models/CommunityEventTeam');
const CommunityEventRegistration = require('../models/CommunityEventRegistration');
const CommunityEventCompetition = require('../models/CommunityEventCompetition');
const CommunityEventSubmission = require('../models/CommunityEventSubmission');
const CommunityEventJudgeScore = require('../models/CommunityEventJudgeScore');
const Notification = require('../models/Notification');
const { sendSuccess, sendError } = require('../utils/errorCodes');
const logger = require('../utils/logger');
const {
  ownerIdOf,
  resolveCommunityRole,
  canManageCommunity,
  canModerateCommunity,
  isEventHost,
} = require('../utils/communityRoles');
const { ownerAdminEntry } = require('../utils/connectGroupAdmins');
const { generateSignedUrl, generateSignedUrls, resolveProfilePic } = require('../services/mediaService');
const { uploadObject, buildMediaKey } = require('../services/storage');
const { resolveQuestionOrder, orderQuestions } = require('../utils/quizQuestionOrder');
const {
  snapshotEvent,
  diffEvent,
  composeChangeMessage,
  composeNotification,
  changeToken,
} = require('../utils/eventChangeMessages');
const { appendSystemChatMessage } = require('../utils/adminCommunityModeration');
const {
  quizAvailability,
  canEditQuizQuestions,
  QUIZ_COPY,
} = require('../utils/quizAvailability');
const { eventReadiness, READINESS_COPY } = require('../utils/eventReadiness');
const { formatWhen } = require('../utils/eventChangeMessages');
const {
  normalizeEntryQuota,
  ENTRY_MEDIA_KINDS,
  ALL_ENTRY_MEDIA,
  normalizeAllowedMedia: normalizeAllowedMediaShared,
  isQuizOnlyMedia,
  isOthersOnlyMedia,
  checkEventEntryEligibility,
} = require('../utils/communityEventUpload');
const CommunityEventQuizQuestion = require('../models/CommunityEventQuizQuestion');
const CommunityEventQuizAttempt = require('../models/CommunityEventQuizAttempt');
const { coerceViewsAtLeastLikes } = require('../utils/engagementCounts');
const { notifyUsersOnce } = require('../utils/notifyOnce');
const {
  validateTeamCapacity,
  validateCreateEventTeamPayload,
  canRegisterSoloForEvent,
  participationPathsForEvent,
  individualsFromActiveRegistrations,
  openInviteSlots,
  canCaptainManageInvites,
  canTeamJoinCompetition,
  validateReplaceTeamInvitesPayload,
  resolveMyEventRegistrationFlags,
  isTeamRosterComplete,
  validateEventTitle,
  validateEventDescription,
  validateEventLocation,
  validateMaxParticipantsInput,
  validateEventRulesText,
  validateEventScheduleBounds,
} = require('../utils/communityLimits');

async function loadPage(pageId) {
  if (!mongoose.Types.ObjectId.isValid(pageId)) return null;
  return ConnectPage.findById(pageId);
}

/** Resolve a displayable preview image for posts/shorts/long videos in competition UIs. */
async function resolveCompetitionPostPreview(post) {
  if (!post) return null;
  const out = {
    _id: post._id,
    type: post.type,
    caption: post.caption || '',
    thumbnailUrl: post.thumbnailUrl || '',
    imageUrl: post.imageUrl || '',
    images: Array.isArray(post.images) ? post.images.slice(0, 4) : [],
  };

  try {
    if (post.type === 'photo' || !post.type) {
      if (post.storageKeys?.length) {
        const urls = await generateSignedUrls(post.storageKeys.slice(0, 4), 'IMAGE');
        if (urls?.length) {
          out.images = urls.filter(Boolean);
          out.imageUrl = urls[0] || out.imageUrl;
          out.thumbnailUrl = out.thumbnailUrl || urls[0] || '';
        }
      } else if (post.storageKey) {
        const url = await generateSignedUrl(post.storageKey, 'IMAGE');
        if (url) {
          out.imageUrl = url;
          out.thumbnailUrl = out.thumbnailUrl || url;
        }
      }
    } else if (post.type === 'short' || post.type === 'long_video') {
      const thumbKey =
        post.thumbnailUrl && !/^https?:\/\//i.test(post.thumbnailUrl)
          ? post.thumbnailUrl
          : (post.storageKeys || []).find(
              (k) => k && (k.endsWith('.jpg') || k.endsWith('.jpeg') || k.endsWith('.png') || k.endsWith('.webp'))
            );
      if (thumbKey) {
        const url = await generateSignedUrl(thumbKey, 'IMAGE');
        if (url) {
          out.thumbnailUrl = url;
          out.imageUrl = out.imageUrl || url;
        }
      } else if (post.thumbnailUrl && /^https?:\/\//i.test(post.thumbnailUrl)) {
        out.thumbnailUrl = post.thumbnailUrl;
        out.imageUrl = out.imageUrl || post.thumbnailUrl;
      } else if (post.imageUrl && /^https?:\/\//i.test(post.imageUrl)) {
        out.thumbnailUrl = post.imageUrl;
        out.imageUrl = post.imageUrl;
      }
    }
  } catch (e) {
    logger.warn('resolveCompetitionPostPreview failed:', e?.message);
  }

  if (!out.thumbnailUrl) {
    out.thumbnailUrl = out.imageUrl || (out.images && out.images[0]) || '';
  }
  return out;
}

async function assertCommunityMember(pageId, userId) {
  const page = await loadPage(pageId);
  if (!page || page.status !== 'active') {
    return { error: ['RESOURCE_NOT_FOUND', 'Community not found'] };
  }
  const uid = userId.toString();
  if (ownerIdOf(page) === uid) return { page, role: 'owner', isMember: true };
  const role = resolveCommunityRole(page, uid);
  if (role) return { page, role, isMember: true };
  const follow = await ConnectFollow.findOne({
    connectPageId: pageId,
    followerId: userId,
    status: 'active',
  }).lean();
  if (follow) return { page, role: null, isMember: true };
  return { page, role: null, isMember: false };
}

/**
 * Ensure the user can participate in an event (register / create team).
 * Existing members/roles pass. For public events or public communities,
 * auto-join so non-followers can still register.
 */
async function ensureMemberForEventParticipation({ page, userId, event }) {
  const access = await assertCommunityMember(page._id, userId);
  if (access.error) return { ok: false, code: access.error[0], message: access.error[1] };
  if (access.isMember) return { ok: true, page: access.page, isMember: true };

  const pageType = access.page?.type || 'public';
  const eventVisibility = event?.visibility || 'members';
  const canAutoJoin = eventVisibility === 'public' || pageType === 'public';
  if (!canAutoJoin) {
    return {
      ok: false,
      code: 'BUSINESS_INSUFFICIENT_PERMISSIONS',
      message: 'Follow this community first to register for its events.',
    };
  }

  const existingFollow = await ConnectFollow.findOne({
    followerId: userId,
    connectPageId: access.page._id,
  });
  if (existingFollow) {
    if (existingFollow.status !== 'active') {
      existingFollow.status = 'active';
      existingFollow.archivedAt = null;
      existingFollow.followedAt = new Date();
      await existingFollow.save();
    }
  } else {
    await ConnectFollow.create({
      followerId: userId,
      connectPageId: access.page._id,
      status: 'active',
      followedAt: new Date(),
    });
  }
  if (access.page.chatRoomId) {
    await Chat.findByIdAndUpdate(access.page.chatRoomId, {
      $addToSet: { participants: userId },
    }).catch(() => null);
  }
  return { ok: true, page: access.page, isMember: true, autoJoined: true };
}

async function createChatRoom({
  type,
  title,
  connectPageId,
  participants,
  ownerId,
  relatedType,
  relatedId,
}) {
  const unique = [...new Set((participants || []).map((p) => p.toString()))].map(
    (id) => new mongoose.Types.ObjectId(id)
  );
  const chat = await Chat.create({
    type,
    title: title || '',
    connectPageId: connectPageId || null,
    participants: unique,
    admins: ownerId ? [ownerAdminEntry(ownerId)] : [],
    sendPermission: 'everyone',
    relatedEntity: relatedType
      ? { type: relatedType, refId: relatedId || null }
      : undefined,
    messages: [],
  });
  return chat;
}

function serializeGroupChat(doc, extras = {}) {
  const o = doc.toObject ? doc.toObject() : { ...doc };
  return {
    _id: o._id,
    connectPageId: o.connectPageId,
    name: o.name,
    description: o.description || '',
    privacy: o.privacy,
    requireJoinProof: !!o.requireJoinProof,
    proofPrompt: o.proofPrompt || '',
    chatId: o.chatId,
    createdBy: o.createdBy,
    memberCount: o.memberCount || 0,
    isDefault: !!o.isDefault,
    status: o.status,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    ...extras,
  };
}

/** Coerce legacy string or array into a sorted unique media-kind array. */
function normalizeAllowedMedia(value) {
  return normalizeAllowedMediaShared(value);
}

function isValidAllowedMediaInput(value) {
  if (value == null || value === '' || value === 'all' || value === 'both') return true;
  if (typeof value === 'string') return ENTRY_MEDIA_KINDS.includes(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return false;
    return value.every((v) => typeof v === 'string' && ENTRY_MEDIA_KINDS.includes(v));
  }
  return false;
}

const EVENT_TEMPLATE_KEYS = [
  'best_short',
  'photo_dump',
  'long_story',
  'open_media',
  'team_challenge',
  'quiz',
];

/**
 * Normalize display-only prize places. amounts >= 0.
 * @returns {{ ok: true, value: { prizesEnabled, prizeCurrency, prizePlaces } } | { ok: false, error: string }}
 */
function sanitizePrizeInput(body = {}, previous = null) {
  const prizesEnabled = !!body.prizesEnabled;
  const prizeCurrency = String(body.prizeCurrency || previous?.prizeCurrency || 'INR')
    .trim()
    .slice(0, 8) || 'INR';
  if (!prizesEnabled) {
    return {
      ok: true,
      value: {
        prizesEnabled: false,
        prizeCurrency,
        prizePlaces: previous?.prizePlaces?.length ? previous.prizePlaces : [],
      },
    };
  }
  const rawPlaces = Array.isArray(body.prizePlaces) ? body.prizePlaces : [];
  if (!rawPlaces.length) {
    return { ok: false, error: 'Enable prizes requires at least one prize place with an amount' };
  }
  const prizePlaces = rawPlaces
    .map((p, i) => ({
      place: Math.max(1, Math.round(Number(p?.place) || i + 1)),
      amount: Number(p?.amount),
    }))
    .filter((p) => Number.isFinite(p.amount) && p.amount >= 0)
    .slice(0, 50);
  if (!prizePlaces.length) {
    return { ok: false, error: 'Prize amounts must be numbers >= 0' };
  }
  if (previous?.prizesEnabled && Array.isArray(previous.prizePlaces) && previous.prizePlaces.length) {
    if (prizePlaces.length < previous.prizePlaces.length) {
      return {
        ok: false,
        error: 'Cannot reduce the number of prize places after the event is created',
      };
    }
    for (let i = 0; i < previous.prizePlaces.length; i += 1) {
      const prevAmt = Number(previous.prizePlaces[i]?.amount) || 0;
      const nextAmt = Number(prizePlaces[i]?.amount) || 0;
      if (nextAmt < prevAmt) {
        return {
          ok: false,
          error: `Prize for place ${i + 1} can only be increased (was ${prevAmt})`,
        };
      }
    }
  }
  return { ok: true, value: { prizesEnabled: true, prizeCurrency, prizePlaces } };
}

const { normalizeTimeZone } = require('../utils/timeZones');

/** Turn a storage key into a signed URL; leave http(s) URLs unchanged. */
async function resolveStoredMediaUrl(keyOrUrl, purpose = 'IMAGE') {
  if (!keyOrUrl || typeof keyOrUrl !== 'string') return '';
  if (/^https?:\/\//i.test(keyOrUrl)) return keyOrUrl;
  try {
    return (await generateSignedUrl(keyOrUrl, purpose)) || '';
  } catch {
    return '';
  }
}

/** Persist only storage keys (or clear). Ignore signed/http preview echoes on update. */
function normalizeCoverImageInput(value) {
  if (value === null || value === undefined) return undefined;
  if (value === '') return '';
  if (typeof value !== 'string') return undefined;
  if (/^https?:\/\//i.test(value)) return undefined;
  return value.trim();
}

async function withResolvedEventMedia(serialized) {
  if (!serialized || typeof serialized !== 'object') return serialized;
  const out = { ...serialized };
  if (out.coverImage) {
    out.coverImage = await resolveStoredMediaUrl(out.coverImage, 'IMAGE');
  }
  if (out.page?.profileImage) {
    out.page = {
      ...out.page,
      profileImage: await resolveStoredMediaUrl(out.page.profileImage, 'PROFILE'),
    };
  }
  return out;
}

/** After an event ends it stays in the main lists this long, then moves to Completed. */
const EVENT_ARCHIVE_GRACE_MS = 48 * 60 * 60 * 1000;

/** Events without an end time are treated as ending when they start. */
function eventCompletionAt(event) {
  const raw = event?.endsAt || event?.startsAt;
  const t = raw ? new Date(raw).getTime() : NaN;
  return Number.isFinite(t) ? t : null;
}

function eventLifecycleFields(event, now = Date.now()) {
  const completedAt = eventCompletionAt(event);
  if (completedAt == null) {
    return { isCompleted: false, isArchived: false, completedAt: null, archivesAt: null };
  }
  const archivesAt = completedAt + EVENT_ARCHIVE_GRACE_MS;
  return {
    isCompleted: now >= completedAt,
    isArchived: now >= archivesAt,
    completedAt: new Date(completedAt),
    archivesAt: new Date(archivesAt),
  };
}

/**
 * Mongo clause for list scope.
 * `active`: upcoming, running, or ended < 48h ago. `completed`: ended ≥ 48h ago.
 */
function eventScopeClause(scope, now = Date.now()) {
  const cutoff = new Date(now - EVENT_ARCHIVE_GRACE_MS);
  if (scope === 'completed') {
    return {
      $or: [
        { endsAt: { $ne: null, $lte: cutoff } },
        { endsAt: null, startsAt: { $lte: cutoff } },
      ],
    };
  }
  return {
    $or: [{ endsAt: { $gt: cutoff } }, { endsAt: null, startsAt: { $gt: cutoff } }],
  };
}

/**
 * Registration window: open until the event starts, then closed for everyone
 * (register, create team, accept/replace team invites). Uploads begin at start.
 */
function isEventRegistrationClosed(event, now = Date.now()) {
  const start = event?.startsAt ? new Date(event.startsAt).getTime() : NaN;
  return Number.isFinite(start) && now >= start;
}

const REGISTRATION_CLOSED_MESSAGE =
  'Registration is closed — the event has started. Only registered participants can take part now.';

function parseEventScope(raw) {
  return String(raw || '').toLowerCase() === 'completed' ? 'completed' : 'active';
}

function serializeEvent(doc, extras = {}) {
  const o = doc.toObject ? doc.toObject() : { ...doc };
  return {
    ...eventLifecycleFields(o),
    registrationClosed: isEventRegistrationClosed(o),
    _id: o._id,
    connectPageId: o.connectPageId,
    title: o.title,
    description: o.description || '',
    startsAt: o.startsAt,
    endsAt: o.endsAt,
    timezone: normalizeTimeZone(o.timezone || 'UTC'),
    location: o.location || { address: '', coordinates: { latitude: 0, longitude: 0 } },
    coverImage: o.coverImage || '',
    maxParticipants: o.maxParticipants,
    teamSize: o.teamSize || null,
    visibility: o.visibility,
    participationMode: o.participationMode,
    allowedEntryMedia: normalizeAllowedMedia(o.allowedEntryMedia),
    ...(() => {
      const quota = normalizeEntryQuota(
        {
          entryQuotaMode: o.entryQuotaMode,
          maxEntriesTotal: o.maxEntriesTotal,
          maxEntriesByType: o.maxEntriesByType,
        },
        o.allowedEntryMedia
      );
      return {
        entryQuotaMode: quota.entryQuotaMode,
        maxEntriesTotal: quota.maxEntriesTotal,
        maxEntriesByType: quota.maxEntriesByType,
      };
    })(),
    templateKey: o.templateKey || null,
    hostIds: o.hostIds || [],
    createdBy: o.createdBy,
    registrationOpen: o.registrationOpen !== false,
    participantCount: o.participantCount || 0,
    waitlistCount: o.waitlistCount || 0,
    chatId: o.chatId,
    announcementChatId: o.announcementChatId,
    status: o.status,
    prizesEnabled: !!o.prizesEnabled,
    prizeCurrency: o.prizeCurrency || 'INR',
    prizePlaces: Array.isArray(o.prizePlaces) ? o.prizePlaces : [],
    prizeTotal: Array.isArray(o.prizePlaces)
      ? o.prizePlaces.reduce((sum, p) => sum + (Number(p?.amount) || 0), 0)
      : 0,
    rulesEnabled: !!o.rulesEnabled,
    rulesText: o.rulesText || '',
    isQuizEvent: isQuizOnlyMedia(o.allowedEntryMedia),
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    ...extras,
  };
}

function isEventFull(event) {
  return !!(event.maxParticipants && (event.participantCount || 0) >= event.maxParticipants);
}

/**
 * Atomically claim an active seat. Unlimited events (null/missing/0 maxParticipants)
 * always succeed. Returns the updated event, or null when the event is full.
 */
async function claimActiveSeat(eventId) {
  return CommunityEvent.findOneAndUpdate(
    {
      _id: eventId,
      $or: [
        { maxParticipants: { $in: [null, 0] } },
        { $expr: { $lt: [{ $ifNull: ['$participantCount', 0] }, '$maxParticipants'] } },
      ],
    },
    { $inc: { participantCount: 1 } },
    { new: true }
  );
}

async function claimWaitlistSlot(eventId) {
  return CommunityEvent.findByIdAndUpdate(eventId, { $inc: { waitlistCount: 1 } }, { new: true });
}

/** Host + event hosts who must Accept/Deny private-event join requests. */
function eventJoinReviewerIds(page, event) {
  const ownerId = ownerIdOf(page);
  const staff = (page.communityRoles || [])
    .filter((r) => r.role === 'admin' || r.role === 'moderator')
    .map((r) => (r.userId?._id || r.userId)?.toString?.())
    .filter(Boolean);
  const hosts = (event.hostIds || []).map((id) => (id?._id || id)?.toString?.()).filter(Boolean);
  return [...new Set([ownerId, ...staff, ...hosts].filter(Boolean))];
}

async function notifyEventJoinRequest({ event, page, fromUser, registrationId }) {
  const actorName = fromUser.fullName || fromUser.username || 'Someone';
  const body = `${actorName} requested to join ${event.title}`;
  const notifyIds = eventJoinReviewerIds(page, event).filter(
    (id) => id !== fromUser._id?.toString?.()
  );
  const registrationIdStr = registrationId?.toString?.() || '';
  await notifyCommunityEventOnce({
    type: 'community_event_join',
    fromUser: fromUser._id,
    userIds: notifyIds,
    matchFromUser: true,
    metadata: {
      kind: 'community_event_join',
      connectPageId: event.connectPageId.toString(),
      eventId: event._id.toString(),
      registrationId: registrationIdStr,
      pageName: page.name,
      eventTitle: event.title,
      message: `requested to join ${event.title}`,
    },
    title: 'Event join request',
    body,
    data: {
      connectPageId: event.connectPageId.toString(),
      eventId: event._id.toString(),
      registrationId: registrationIdStr,
      pageName: page.name,
      eventTitle: event.title,
      kind: 'community_event_join',
    },
  });
}

/**
 * Flip a pending private-event registration to active/waitlisted and add chats.
 * Returns { registration, isRegistered, isWaitlisted }.
 */
async function activatePendingEventRegistration(registration, event, reviewerId) {
  let nextStatus = 'active';
  let claimedEvent = await claimActiveSeat(event._id);
  if (!claimedEvent) {
    nextStatus = 'waitlisted';
    claimedEvent = await claimWaitlistSlot(event._id);
  }
  const updated = await CommunityEventRegistration.findOneAndUpdate(
    { _id: registration._id, status: 'pending' },
    {
      $set: {
        status: nextStatus,
        reviewedBy: reviewerId || null,
        reviewedAt: new Date(),
      },
    },
    { new: true }
  );
  if (!updated) {
    if (nextStatus === 'active') await releaseActiveSeat(event._id).catch(() => null);
    else await releaseWaitlistSlot(event._id).catch(() => null);
    const current = await CommunityEventRegistration.findById(registration._id);
    return {
      registration: current || registration,
      isRegistered: current?.status === 'active',
      isWaitlisted: current?.status === 'waitlisted',
      already: true,
    };
  }
  Object.assign(registration, updated.toObject ? updated.toObject() : updated);
  syncEventCounts(event, claimedEvent);
  if (nextStatus === 'active') {
    if (registration.mode === 'team' && registration.teamId) {
      const team = await CommunityEventTeam.findById(registration.teamId).select('memberIds');
      const memberIds = team?.memberIds || [];
      if (memberIds.length) {
        if (event.chatId) {
          await Chat.findByIdAndUpdate(event.chatId, {
            $addToSet: { participants: { $each: memberIds } },
          });
        }
        if (event.announcementChatId) {
          await Chat.findByIdAndUpdate(event.announcementChatId, {
            $addToSet: { participants: { $each: memberIds } },
          });
        }
      }
    } else if (registration.userId) {
      await addUserToEventChats(event, registration.userId);
    }
  }
  return {
    registration,
    isRegistered: nextStatus === 'active',
    isWaitlisted: nextStatus === 'waitlisted',
    already: false,
  };
}

/** Decrement participantCount (clamped at 0) in a single atomic pipeline update. */
async function releaseActiveSeat(eventId) {
  return CommunityEvent.findByIdAndUpdate(
    eventId,
    [
      {
        $set: {
          participantCount: {
            $max: [0, { $subtract: [{ $ifNull: ['$participantCount', 0] }, 1] }],
          },
        },
      },
    ],
    { new: true }
  );
}

/** Decrement waitlistCount (clamped at 0) in a single atomic pipeline update. */
async function releaseWaitlistSlot(eventId) {
  return CommunityEvent.findByIdAndUpdate(
    eventId,
    [
      {
        $set: {
          waitlistCount: {
            $max: [0, { $subtract: [{ $ifNull: ['$waitlistCount', 0] }, 1] }],
          },
        },
      },
    ],
    { new: true }
  );
}

const NOTIFY_CHUNK_SIZE = 200;

/** Drain an async iterable (e.g. mongoose cursor) in fixed-size chunks; nothing is dropped. */
async function forEachInChunks(iterable, size, handler) {
  let chunk = [];
  for await (const item of iterable) {
    chunk.push(item);
    if (chunk.length >= size) {
      await handler(chunk);
      chunk = [];
    }
  }
  if (chunk.length) await handler(chunk);
}

/** Copy fresh counters from an updated event doc onto an in-memory event. */
function syncEventCounts(target, fresh) {
  if (!target || !fresh) return;
  target.participantCount = fresh.participantCount || 0;
  target.waitlistCount = fresh.waitlistCount || 0;
}

/** Roster is full (all accepts + community approvals). Captain still must Join Competition. */
function computeTeamComplete(team) {
  return isTeamRosterComplete(team);
}

function serializeMyTeam(
  team,
  viewerId = null,
  { hasTeamRegistration = false, participationMode = null, eventStatus = null } = {}
) {
  if (!team) return null;
  // Host may have switched the event to individual after teams formed, or cancelled it.
  if (participationMode === 'individual' || eventStatus === 'cancelled') return null;
  const expectedSize = Math.max(2, Number(team.expectedSize) || 2);
  const memberCount = Array.isArray(team.memberIds) ? team.memberIds.length : 0;
  const pendingInviteIds = (Array.isArray(team.pendingInviteIds) ? team.pendingInviteIds : []).map(
    (id) => String(id?._id || id)
  );
  const pendingCommunityApprovalIds = (
    Array.isArray(team.pendingCommunityApprovalIds) ? team.pendingCommunityApprovalIds : []
  ).map((id) => String(id?._id || id));
  const pendingCount = pendingInviteIds.length;
  const pendingCommunityCount = pendingCommunityApprovalIds.length;
  const isComplete = computeTeamComplete(team);
  const captainId = team.captainId != null ? String(team.captainId._id || team.captainId) : null;
  const viewer = viewerId != null ? String(viewerId) : null;
  const isMember = !!(
    viewer &&
    (Array.isArray(team.memberIds) ? team.memberIds : []).some(
      (id) => String(id?._id || id) === viewer
    )
  );
  const invitePending = !!(viewer && pendingInviteIds.includes(viewer) && !isMember);
  const communityApprovalPending = !!(
    viewer &&
    pendingCommunityApprovalIds.includes(viewer) &&
    !isMember
  );
  const canJoinCompetition = !!(
    viewer &&
    captainId &&
    viewer === captainId &&
    canTeamJoinCompetition(team) &&
    !hasTeamRegistration
  );
  return {
    _id: team._id,
    chatId: team.teamChatId || team.chatId || null,
    name: team.name || 'Team',
    logo: team.logo || '',
    captainId,
    isCaptain: !!(viewer && captainId && viewer === captainId),
    isMember: isMember || !!(viewer && captainId && viewer === captainId),
    invitePending,
    communityApprovalPending,
    isComplete,
    canJoinCompetition,
    expectedSize,
    memberCount,
    pendingCount,
    pendingCommunityCount,
    pendingInviteIds,
    pendingCommunityApprovalIds,
    openInviteSlots: openInviteSlots(team),
    status: team.status || (hasTeamRegistration ? 'active' : 'forming'),
    joinedCompetition: !!hasTeamRegistration,
  };
}

async function loadUserBriefsById(ids = []) {
  const unique = [
    ...new Set((ids || []).map((id) => String(id?._id || id)).filter(Boolean)),
  ];
  if (!unique.length) return {};
  const objectIds = unique
    .map((id) => {
      try {
        return new mongoose.Types.ObjectId(id);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  if (!objectIds.length) return {};
  const users = await User.find({ _id: { $in: objectIds } })
    .select('username fullName profilePic')
    .lean();
  return Object.fromEntries(
    users.map((u) => [
      String(u._id),
      {
        _id: String(u._id),
        username: u.username || '',
        fullName: u.fullName || '',
        profilePic: u.profilePic || '',
      },
    ])
  );
}

function withPendingInvitePeople(teamSerialized, userById = {}) {
  if (!teamSerialized) return null;
  const mapPeople = (ids) =>
    (ids || []).map((id) => {
      const sid = String(id);
      return (
        userById[sid] || {
          _id: sid,
          username: '',
          fullName: 'Member',
          profilePic: '',
        }
      );
    });
  return {
    ...teamSerialized,
    pendingInvites: mapPeople(teamSerialized.pendingInviteIds),
    pendingCommunityApprovals: mapPeople(teamSerialized.pendingCommunityApprovalIds),
  };
}

async function enrichSerializedTeam(teamSerialized) {
  if (!teamSerialized) return null;
  const briefs = await loadUserBriefsById([
    ...(teamSerialized.pendingInviteIds || []),
    ...(teamSerialized.pendingCommunityApprovalIds || []),
  ]);
  return withPendingInvitePeople(teamSerialized, briefs);
}

async function enrichEventsMyTeams(eventsOut = []) {
  const ids = [];
  for (const ev of eventsOut || []) {
    const t = ev?.myTeam;
    if (!t) continue;
    ids.push(...(t.pendingInviteIds || []), ...(t.pendingCommunityApprovalIds || []));
  }
  if (!ids.length) return eventsOut;
  const briefs = await loadUserBriefsById(ids);
  for (const ev of eventsOut || []) {
    if (ev?.myTeam) ev.myTeam = withPendingInvitePeople(ev.myTeam, briefs);
  }
  return eventsOut;
}

/**
 * Ensure invitee is (or becomes) a community member.
 * Public → auto-follow. Private/followers → pending follow + community approval wait.
 * @returns {{ ok: true, ready: boolean } | { ok: false, code: string, message: string }}
 */
async function ensureCommunityAccessForTeamInvite({ page, userId, fromUser }) {
  const access = await assertCommunityMember(page._id, userId);
  if (access.isMember) return { ok: true, ready: true };

  const pageType = page.type || 'public';
  const needsApproval = pageType === 'private' || pageType === 'followers';

  const existingFollow = await ConnectFollow.findOne({
    followerId: userId,
    connectPageId: page._id,
  });

  if (!needsApproval) {
    if (existingFollow) {
      if (existingFollow.status !== 'active') {
        existingFollow.status = 'active';
        existingFollow.archivedAt = null;
        existingFollow.followedAt = new Date();
        await existingFollow.save();
      }
    } else {
      await ConnectFollow.create({
        followerId: userId,
        connectPageId: page._id,
        status: 'active',
        followedAt: new Date(),
      });
    }
    if (page.chatRoomId) {
      await Chat.findByIdAndUpdate(page.chatRoomId, {
        $addToSet: { participants: userId },
      }).catch(() => null);
    }
    return { ok: true, ready: true };
  }

  // private / followers — pending community admin approval
  if (existingFollow?.status === 'active') {
    return { ok: true, ready: true };
  }
  let shouldNotifyJoin = false;
  if (existingFollow) {
    if (existingFollow.status !== 'pending') {
      existingFollow.status = 'pending';
      existingFollow.archivedAt = null;
      existingFollow.followedAt = new Date();
      await existingFollow.save();
      shouldNotifyJoin = true;
    }
  } else {
    await ConnectFollow.create({
      followerId: userId,
      connectPageId: page._id,
      status: 'pending',
      followedAt: new Date(),
    });
    shouldNotifyJoin = true;
  }

  if (shouldNotifyJoin) {
    try {
      const ownerId = page.userId;
      if (ownerId) {
        const actorName =
          fromUser?.fullName || fromUser?.username || 'Someone';
        const pageName = page.name || 'community';
        const body = `${actorName} requested to join ${pageName}`;
        await notifyUsersOnce({
          type: 'follow_request',
          fromUser: userId,
          userIds: [ownerId],
          matchFromUser: true,
          metadata: {
            connectPageId: page._id.toString(),
            pageName,
            kind: 'connect_page_follow',
            viaTeamInvite: true,
          },
          title: 'Community join request',
          body,
          data: {
            type: 'connect_follow_request',
            connectPageId: page._id.toString(),
            pageName,
            kind: 'connect_page_follow',
            viaTeamInvite: true,
          },
        });
      }
    } catch (_) {
      /* non-critical */
    }
  }

  return { ok: true, ready: false };
}

/** Create the team competition registration (captain Join Competition). */
async function finalizeTeamCompetitionRegistration({ team, event, page, actorUser }) {
  const existingReg = await CommunityEventRegistration.findOne({
    eventId: team.eventId,
    teamId: team._id,
    status: { $in: ['active', 'pending', 'waitlisted'] },
  });
  if (existingReg) {
    return {
      registration: existingReg,
      joinRequestPending: existingReg.status === 'pending',
      isRegistered: existingReg.status === 'active',
      already: true,
    };
  }

  await cancelIndividualRegsForUsers(team.eventId, [
    ...(team.memberIds || []),
    team.captainId,
  ]);

  if (event?.visibility === 'private') {
    const pendingReg = await CommunityEventRegistration.create({
      eventId: team.eventId,
      connectPageId: team.connectPageId,
      mode: 'team',
      teamId: team._id,
      status: 'pending',
    });
    try {
      await notifyEventJoinRequest({
        event,
        page,
        fromUser: actorUser,
        registrationId: pendingReg._id,
      });
    } catch (e) {
      logger.warn('finalizeTeamCompetitionRegistration private notify failed:', e?.message);
    }
    team.status = 'active';
    team.isComplete = true;
    await team.save();
    return {
      registration: pendingReg,
      joinRequestPending: true,
      isRegistered: false,
      already: false,
    };
  }

  const registration = await CommunityEventRegistration.create({
    eventId: team.eventId,
    connectPageId: team.connectPageId,
    mode: 'team',
    teamId: team._id,
    status: 'active',
  });
  await CommunityEvent.findByIdAndUpdate(team.eventId, {
    $inc: { participantCount: 1 },
  });
  if (event?.chatId) {
    await Chat.findByIdAndUpdate(event.chatId, {
      $addToSet: { participants: { $each: team.memberIds } },
    });
  }
  if (event?.announcementChatId) {
    await Chat.findByIdAndUpdate(event.announcementChatId, {
      $addToSet: { participants: { $each: team.memberIds } },
    });
  }
  team.status = 'active';
  team.isComplete = true;
  await team.save();
  return {
    registration,
    joinRequestPending: false,
    isRegistered: true,
    already: false,
  };
}

/** Cancel a user's individual registrations so they can only be on one path (solo XOR team). */
async function cancelIndividualRegsForUsers(eventId, userIds = []) {
  const ids = [...new Set((userIds || []).map((id) => String(id?._id || id)).filter(Boolean))];
  if (!ids.length || !eventId) return [];
  const objectIds = ids
    .map((id) => {
      try {
        return new mongoose.Types.ObjectId(id);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  const regs = await CommunityEventRegistration.find({
    eventId,
    userId: { $in: objectIds },
    mode: { $ne: 'team' },
    status: { $in: ['active', 'waitlisted', 'pending'] },
  });
  const cancelled = [];
  for (const reg of regs) {
    const wasActive = reg.status === 'active';
    const wasWaitlisted = reg.status === 'waitlisted';
    reg.status = 'cancelled';
    await reg.save();
    cancelled.push(String(reg.userId));
    if (wasActive) {
      await releaseActiveSeat(eventId).catch(() => null);
    } else if (wasWaitlisted) {
      await releaseWaitlistSlot(eventId).catch(() => null);
    }
  }
  return cancelled;
}

/** Mark outstanding team-invite notifications as cancelled / expired / declined. */
async function expireTeamInviteNotifications({ teamId, inviteeIds, reason = 'expired' }) {
  const ids = (inviteeIds || [])
    .map((id) => {
      try {
        return new mongoose.Types.ObjectId(String(id));
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  if (!ids.length || !teamId) return;
  const teamIdStr = String(teamId);
  const decision =
    reason === 'cancelled' ? 'cancelled' : reason === 'declined' ? 'rejected' : 'expired';
  await Notification.updateMany(
    {
      type: 'community_event_team_invite',
      toUser: { $in: ids },
      $or: [{ 'metadata.teamId': teamIdStr }, { 'metadata.teamId': teamId }],
      'metadata.inviteDecision': { $nin: ['accepted', 'rejected', 'cancelled', 'expired'] },
    },
    {
      $set: {
        isRead: true,
        'metadata.inviteStatus': reason === 'declined' ? 'declined' : reason,
        'metadata.inviteDecision': decision,
      },
    }
  ).catch((err) => {
    logger.warn('expireTeamInviteNotifications failed:', err?.message || err);
  });
}

/**
 * One in-app + push per recipient per event+type within 24h.
 * Stops double-publish / double-create from stacking identical rows.
 */
async function notifyCommunityEventOnce(opts) {
  return notifyUsersOnce(opts);
}

/**
 * Notify users that event settings changed (mode / visibility / team size).
 */
async function notifyEventSettingsUpdated({
  event,
  page,
  fromUser,
  userIds = [],
  title,
  body,
  changeKind,
  changeToken: token = '',
}) {
  const unique = [
    ...new Set(
      (userIds || [])
        .map((id) => String(id?._id || id || ''))
        .filter((id) => id && id !== String(fromUser?._id || fromUser || ''))
    ),
  ];
  if (!unique.length || !event) return;
  const connectPageId = String(event.connectPageId || page?._id || '');
  const kind = changeKind || 'settings';
  await notifyCommunityEventOnce({
    type: 'community_event_settings_updated',
    fromUser,
    userIds: unique,
    metadata: {
      kind: 'community_event_settings_updated',
      changeKind: kind,
      connectPageId,
      eventId: String(event._id),
      pageName: page?.name || '',
      eventTitle: event.title || '',
      message: body,
      ...(token ? { changeToken: token } : {}),
    },
    title: title || 'Event settings updated',
    body,
    data: {
      kind: 'community_event_settings_updated',
      changeKind: kind,
      connectPageId,
      eventId: String(event._id),
      pageName: page?.name || '',
      eventTitle: event.title || '',
    },
    dedupeHours: 6,
    // A new change always notifies; only an identical repeat is suppressed.
    ...(token ? { extraMatch: { 'metadata.changeToken': token } } : {}),
  });
}

/**
 * Tell everyone in the event chats what the host just changed (old → new), and send a matching
 * in-app + push note for time / venue / name changes. Best-effort: never fails the update.
 */
async function announceEventChanges({ event, page, actorUser, before, hasStarted }) {
  try {
    const after = snapshotEvent(event);
    const { lines, kinds } = diffEvent(before, after);
    const text = composeChangeMessage({
      title: event.title,
      lines,
      kinds,
      hasStarted,
      actorName: actorUser?.fullName || actorUser?.username || '',
    });
    if (!text) return;
    await appendSystemChatMessage(event.announcementChatId, text, actorUser._id);
    await appendSystemChatMessage(event.chatId, text, actorUser._id);

    const note = composeNotification({
      title: event.title,
      kinds,
      lines,
      before,
      after,
      hasStarted,
    });
    // Cancel / mode / visibility / registration notifications are already sent by reconcile.
    if (!note || kinds.includes('cancelled')) return;
    const chat = event.announcementChatId
      ? await Chat.findById(event.announcementChatId).select('participants').lean()
      : null;
    const recipientIds = (chat?.participants || []).map((p) => String(p?._id || p));
    await notifyEventSettingsUpdated({
      event,
      page,
      fromUser: actorUser,
      userIds: recipientIds,
      title: note.title,
      body: note.body,
      changeKind: note.changeKind,
      changeToken: changeToken(lines),
    });
  } catch (err) {
    logger.warn('announceEventChanges failed:', err?.message);
  }
}

/**
 * When host switches participation mode / team size / registration / cancel,
 * clear incompatible team or individual state and notify engaged users so
 * clients don't keep showing stale team / register UI.
 */
async function reconcileEventParticipationChange({
  event,
  page,
  actorUser,
  previousMode,
  previousTeamSize,
  previousVisibility,
  previousRegistrationOpen,
  previousStatus,
}) {
  const nextMode = event.participationMode || 'individual';
  const prevMode = previousMode || 'individual';
  const modeChanged = prevMode !== nextMode;
  const teamSizeChanged =
    nextMode !== 'individual' &&
    Number(previousTeamSize || 0) > 0 &&
    Number(event.teamSize || 0) > 0 &&
    Number(previousTeamSize) !== Number(event.teamSize);
  const visibilityChanged =
    previousVisibility != null &&
    previousVisibility !== event.visibility;
  const prevRegOpen = previousRegistrationOpen !== false;
  const nextRegOpen = event.registrationOpen !== false;
  const registrationClosed = prevRegOpen && !nextRegOpen;
  const eventCancelled =
    previousStatus != null &&
    previousStatus !== 'cancelled' &&
    event.status === 'cancelled';

  const summary = {
    modeChanged,
    teamSizeChanged,
    visibilityChanged,
    registrationClosed,
    eventCancelled,
    teamsWithdrawn: 0,
    individualRegsCleared: 0,
    teamRegsCleared: 0,
    notifiedUserIds: [],
  };
  if (
    !modeChanged &&
    !teamSizeChanged &&
    !visibilityChanged &&
    !registrationClosed &&
    !eventCancelled
  ) {
    return summary;
  }

  const notifyIds = new Set();
  const eventId = event._id;

  const collectTeamPeople = (team) => {
    const ids = [
      team.captainId,
      ...(team.memberIds || []),
      ...(team.pendingInviteIds || []),
      ...(team.pendingCommunityApprovalIds || []),
    ];
    ids.forEach((id) => {
      const s = String(id?._id || id || '');
      if (s) notifyIds.add(s);
    });
  };

  const withdrawTeam = async (team) => {
    collectTeamPeople(team);
    const pendingIds = [
      ...(team.pendingInviteIds || []).map((id) => String(id)),
      ...(team.pendingCommunityApprovalIds || []).map((id) => String(id)),
    ];
    const teamRegs = await CommunityEventRegistration.find({
      eventId,
      teamId: team._id,
      status: { $in: ['active', 'pending', 'waitlisted'] },
    });
    for (const reg of teamRegs) {
      const wasActive = reg.status === 'active';
      const wasWaitlisted = reg.status === 'waitlisted';
      reg.status = 'cancelled';
      await reg.save();
      summary.teamRegsCleared += 1;
      if (wasActive) await releaseActiveSeat(eventId).catch(() => null);
      else if (wasWaitlisted) await releaseWaitlistSlot(eventId).catch(() => null);
    }
    team.pendingInviteIds = [];
    team.pendingCommunityApprovalIds = [];
    team.isComplete = false;
    team.status = 'withdrawn';
    await team.save();
    summary.teamsWithdrawn += 1;
    await expireTeamInviteNotifications({
      teamId: team._id,
      inviteeIds: pendingIds,
      reason: 'cancelled',
    });
  };

  // Event cancelled: dissolve teams, cancel open regs, notify everyone engaged
  if (eventCancelled) {
    const teams = await CommunityEventTeam.find({
      eventId,
      status: { $ne: 'withdrawn' },
    });
    for (const team of teams) {
      await withdrawTeam(team);
    }
    const openRegs = await CommunityEventRegistration.find({
      eventId,
      status: { $in: ['active', 'pending', 'waitlisted'] },
    });
    for (const reg of openRegs) {
      const uid = String(reg.userId?._id || reg.userId || '');
      if (uid) notifyIds.add(uid);
      const wasActive = reg.status === 'active';
      const wasWaitlisted = reg.status === 'waitlisted';
      reg.status = 'cancelled';
      await reg.save();
      if (reg.mode === 'team') summary.teamRegsCleared += 1;
      else summary.individualRegsCleared += 1;
      if (wasActive) await releaseActiveSeat(eventId).catch(() => null);
      else if (wasWaitlisted) await releaseWaitlistSlot(eventId).catch(() => null);
    }
  }

  // Registration closed: expire pending invites on forming teams; keep registered seats
  if (registrationClosed && !eventCancelled) {
    const forming = await CommunityEventTeam.find({
      eventId,
      status: { $in: ['forming', 'active'] },
    });
    for (const team of forming) {
      collectTeamPeople(team);
      const hasReg = await CommunityEventRegistration.exists({
        eventId,
        teamId: team._id,
        status: { $in: ['active', 'pending', 'waitlisted'] },
      });
      const pendingIds = [
        ...(team.pendingInviteIds || []).map((id) => String(id)),
        ...(team.pendingCommunityApprovalIds || []).map((id) => String(id)),
      ];
      if (pendingIds.length) {
        team.pendingInviteIds = [];
        team.pendingCommunityApprovalIds = [];
        team.isComplete = isTeamRosterComplete(team);
        if (!hasReg && team.status !== 'withdrawn') team.status = 'forming';
        await team.save();
        await expireTeamInviteNotifications({
          teamId: team._id,
          inviteeIds: pendingIds,
          reason: 'cancelled',
        });
      }
    }
    const openRegs = await CommunityEventRegistration.find({
      eventId,
      status: { $in: ['active', 'pending', 'waitlisted'] },
    })
      .select('userId')
      .lean();
    openRegs.forEach((r) => {
      const uid = String(r.userId?._id || r.userId || '');
      if (uid) notifyIds.add(uid);
    });
  }

  // Individual-only: dissolve all teams + cancel team registrations
  if (!eventCancelled && modeChanged && nextMode === 'individual') {
    const teams = await CommunityEventTeam.find({
      eventId,
      status: { $ne: 'withdrawn' },
    });
    for (const team of teams) {
      await withdrawTeam(team);
    }
  }

  // Group-only: clear individual registrations so people must form teams
  if (!eventCancelled && modeChanged && nextMode === 'group') {
    const soloRegs = await CommunityEventRegistration.find({
      eventId,
      mode: { $ne: 'team' },
      status: { $in: ['active', 'pending', 'waitlisted'] },
    });
    for (const reg of soloRegs) {
      const uid = String(reg.userId?._id || reg.userId || '');
      if (uid) notifyIds.add(uid);
      const wasActive = reg.status === 'active';
      const wasWaitlisted = reg.status === 'waitlisted';
      reg.status = 'cancelled';
      await reg.save();
      summary.individualRegsCleared += 1;
      if (wasActive) await releaseActiveSeat(eventId).catch(() => null);
      else if (wasWaitlisted) await releaseWaitlistSlot(eventId).catch(() => null);
    }
  }

  // Team size changed: align forming teams or withdraw if already oversized
  if (!eventCancelled && teamSizeChanged && nextMode !== 'individual') {
    const newSize = Math.max(2, Number(event.teamSize) || 2);
    const teams = await CommunityEventTeam.find({
      eventId,
      status: { $in: ['forming', 'active'] },
    });
    for (const team of teams) {
      collectTeamPeople(team);
      const members = Array.isArray(team.memberIds) ? team.memberIds.length : 0;
      const hasReg = await CommunityEventRegistration.exists({
        eventId,
        teamId: team._id,
        status: { $in: ['active', 'pending', 'waitlisted'] },
      });
      if (hasReg && members !== newSize) {
        // Keep registered teams; still notify size change
        continue;
      }
      if (members > newSize) {
        await withdrawTeam(team);
        continue;
      }
      team.expectedSize = newSize;
      // Drop excess pending invites so roster can re-form at the new size
      const slots = Math.max(0, newSize - members);
      const pending = Array.isArray(team.pendingInviteIds) ? team.pendingInviteIds : [];
      if (pending.length > slots) {
        const keep = pending.slice(0, slots);
        const drop = pending.slice(slots).map((id) => String(id));
        team.pendingInviteIds = keep;
        await expireTeamInviteNotifications({
          teamId: team._id,
          inviteeIds: drop,
          reason: 'cancelled',
        });
      }
      team.isComplete = isTeamRosterComplete(team);
      if (team.status !== 'withdrawn') team.status = 'forming';
      await team.save();
    }
  }

  // Notify people already engaged with the event (cancel path already collected ids)
  if (!eventCancelled && (visibilityChanged || modeChanged || teamSizeChanged || registrationClosed)) {
    const engaged = await CommunityEventRegistration.find({
      eventId,
      status: { $in: ['active', 'pending', 'waitlisted'] },
    })
      .select('userId')
      .lean();
    engaged.forEach((r) => {
      const uid = String(r.userId?._id || r.userId || '');
      if (uid) notifyIds.add(uid);
    });
    const stillTeams = await CommunityEventTeam.find({
      eventId,
      status: { $ne: 'withdrawn' },
    })
      .select('captainId memberIds pendingInviteIds pendingCommunityApprovalIds')
      .lean();
    stillTeams.forEach(collectTeamPeople);
  }

  let title = 'Event settings updated';
  let body = `${event.title || 'An event'} was updated by the host.`;
  let changeKind = 'settings';
  if (eventCancelled) {
    title = 'Event cancelled';
    body = `${event.title || 'Event'} was cancelled by the host.`;
    changeKind = 'cancelled';
  } else if (modeChanged && nextMode === 'individual') {
    title = 'Event is now individual only';
    body = `${event.title || 'Event'} is now solo — teams were cleared. Open the event to register as an individual.`;
    changeKind = 'mode_individual';
  } else if (modeChanged && nextMode === 'group') {
    title = 'Event is now team only';
    body = `${event.title || 'Event'} now requires a team. Individual registrations were cleared — create or join a team.`;
    changeKind = 'mode_group';
  } else if (modeChanged && nextMode === 'both') {
    title = 'Event participation updated';
    body = `${event.title || 'Event'} now allows individual or team registration. Check the event for your options.`;
    changeKind = 'mode_both';
  } else if (teamSizeChanged) {
    title = 'Team size updated';
    body = `${event.title || 'Event'} now requires teams of ${event.teamSize}. Review your roster.`;
    changeKind = 'team_size';
  } else if (registrationClosed) {
    title = 'Registration closed';
    body = `Registration for ${event.title || 'this event'} is closed. Pending invites were cleared.`;
    changeKind = 'registration_closed';
  } else if (visibilityChanged) {
    title = 'Event visibility updated';
    body = `${event.title || 'Event'} visibility is now ${event.visibility}.`;
    changeKind = 'visibility';
  }

  const ids = [...notifyIds];
  summary.notifiedUserIds = ids;
  if (ids.length) {
    await notifyEventSettingsUpdated({
      event,
      page,
      fromUser: actorUser,
      userIds: ids,
      title,
      body,
      changeKind,
    });
  }

  return summary;
}

async function sendTeamInviteNotifications({
  team,
  event,
  page,
  fromUser,
  inviteIds,
}) {
  if (!team || !event || !inviteIds?.length) return;
  const actorName = fromUser.fullName || fromUser.username || 'Someone';
  const teamName = team.name || 'Team';
  const body = `${actorName} invited you to join team ${teamName} for ${event.title}`;
  const uniqueInviteIds = [...new Set((inviteIds || []).map((id) => String(id)).filter(Boolean))];
  await notifyCommunityEventOnce({
    type: 'community_event_team_invite',
    fromUser: fromUser._id,
    userIds: uniqueInviteIds,
    matchFromUser: true,
    metadata: {
      kind: 'community_event_team_invite',
      inviteStatus: 'pending',
      connectPageId: event.connectPageId.toString(),
      eventId: event._id.toString(),
      teamId: team._id.toString(),
      pageName: page?.name,
      eventTitle: event.title,
      teamName,
      message: `invited you to join team ${teamName} for ${event.title}`,
    },
    title: 'Event team invite',
    body,
    data: {
      connectPageId: event.connectPageId.toString(),
      eventId: event._id.toString(),
      teamId: team._id.toString(),
      pageName: page?.name,
      eventTitle: event.title,
      teamName,
      kind: 'community_event_team_invite',
      inviteStatus: 'pending',
    },
  });
}

async function addUserToEventChats(event, userId) {
  if (event.chatId) {
    await Chat.findByIdAndUpdate(event.chatId, { $addToSet: { participants: userId } });
  }
  if (event.announcementChatId) {
    await Chat.findByIdAndUpdate(event.announcementChatId, {
      $addToSet: { participants: userId },
    });
  }
}

/** Promote oldest waitlisted individual registration into an open seat. */
async function promoteNextWaitlisted(event) {
  if (!event) return null;
  // 1) Reserve a seat atomically (fails if the event is already full)
  const claimed = await claimActiveSeat(event._id);
  if (!claimed) return null;

  // 2) Atomically move the oldest waitlisted registration to active
  let next = null;
  try {
    next = await CommunityEventRegistration.findOneAndUpdate(
      { eventId: event._id, status: 'waitlisted', userId: { $ne: null } },
      { $set: { status: 'active' } },
      { sort: { createdAt: 1 }, new: true }
    );
  } catch (e) {
    await releaseActiveSeat(event._id).catch(() => null);
    throw e;
  }

  // 3) Nobody waiting — give the seat back
  if (!next) {
    const released = await releaseActiveSeat(event._id);
    syncEventCounts(event, released);
    return null;
  }

  // 4) Waitlist bookkeeping + chats
  const afterWaitlist = await releaseWaitlistSlot(event._id);
  syncEventCounts(event, afterWaitlist || claimed);
  await addUserToEventChats(event, next.userId);

  try {
    const page = await loadPage(event.connectPageId);
    const pageName = page?.name || 'community';
    const body = `A spot opened — you're in for ${event.title}`;
    await notifyCommunityEventOnce({
      type: 'community_event_waitlist_promoted',
      fromUser: event.createdBy,
      userIds: [next.userId],
      metadata: {
        kind: 'community_event_waitlist_promoted',
        connectPageId: event.connectPageId.toString(),
        eventId: event._id.toString(),
        pageName,
        eventTitle: event.title,
        message: `A spot opened — you're in for ${event.title}`,
      },
      title: "You're off the waitlist",
      body,
      data: {
        connectPageId: event.connectPageId.toString(),
        eventId: event._id.toString(),
        pageName,
        eventTitle: event.title,
        kind: 'community_event_waitlist_promoted',
      },
    });
  } catch (e) {
    logger.warn('promoteNextWaitlisted notify failed:', e?.message);
  }
  return next;
}

function canJudgeCompetition(event, competition, userId, page = null) {
  if (isEventHost(event, userId)) return true;
  if (page && canManageCommunity(page, userId)) return true;
  const uid = userId.toString();
  return (competition.judgeIds || []).some((id) => id && id.toString() === uid);
}

const DEFAULT_PLACE_POINTS = [30, 20, 10];
const MAX_CUSTOM_COLUMNS = 8;
const RESERVED_COLUMN_IDS = new Set(['views', 'likes', 'creative', 'total', 'metric']);

function newCustomColumnId() {
  return `c_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function defaultPointsConfig() {
  return {
    places: 3,
    placePoints: [...DEFAULT_PLACE_POINTS],
    views: { enabled: true, method: 'absolute' },
    likes: { enabled: true, method: 'absolute' },
    creative: { enabled: false },
    customColumns: [],
  };
}

function readCustomScoresMap(raw) {
  if (!raw) return {};
  if (raw instanceof Map) {
    return Object.fromEntries(raw.entries());
  }
  if (typeof raw === 'object') return { ...raw };
  return {};
}

/** Sanitize host points-table config; returns { ok, value, error }. */
function sanitizePointsConfigInput(raw) {
  const base = defaultPointsConfig();
  if (raw == null || typeof raw !== 'object') {
    return { ok: true, value: base };
  }
  let places = Math.round(Number(raw.places != null ? raw.places : base.places));
  if (!Number.isFinite(places)) places = 3;
  places = Math.max(3, Math.min(20, places));

  let placePoints = Array.isArray(raw.placePoints)
    ? raw.placePoints.map((n) => Math.max(0, Number(n) || 0))
    : [...base.placePoints];
  while (placePoints.length < places) {
    const last = placePoints.length ? placePoints[placePoints.length - 1] : 0;
    placePoints.push(Math.max(0, Math.round(last / 2)));
  }
  placePoints = placePoints.slice(0, places);

  const viewsMethod =
    raw.views?.method === 'ratio' || raw.views?.method === 'absolute'
      ? raw.views.method
      : 'absolute';
  const likesMethod =
    raw.likes?.method === 'ratio' || raw.likes?.method === 'absolute'
      ? raw.likes.method
      : 'absolute';

  const seenIds = new Set();
  const customColumns = [];
  const rawCols = Array.isArray(raw.customColumns) ? raw.customColumns : [];
  for (const col of rawCols) {
    if (!col || typeof col !== 'object') continue;
    if (customColumns.length >= MAX_CUSTOM_COLUMNS) break;
    let label = String(col.label || '').trim().slice(0, 40);
    if (!label) continue;
    let id = String(col.id || '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .slice(0, 40);
    if (!id || RESERVED_COLUMN_IDS.has(id) || seenIds.has(id)) {
      id = newCustomColumnId();
    }
    seenIds.add(id);
    customColumns.push({
      id,
      label,
      enabled: col.enabled !== undefined ? !!col.enabled : true,
    });
  }

  const value = {
    places,
    placePoints,
    views: {
      enabled: raw.views?.enabled !== undefined ? !!raw.views.enabled : true,
      method: viewsMethod,
    },
    likes: {
      enabled: raw.likes?.enabled !== undefined ? !!raw.likes.enabled : true,
      method: likesMethod,
    },
    creative: {
      enabled: raw.creative?.enabled !== undefined ? !!raw.creative.enabled : false,
    },
    customColumns,
  };

  const anyCustomOn = customColumns.some((c) => c.enabled);
  if (!value.views.enabled && !value.likes.enabled && !value.creative.enabled && !anyCustomOn) {
    return {
      ok: false,
      error: 'Enable at least one points axis (views, likes, creative, or a custom column)',
    };
  }
  return { ok: true, value };
}

/** Award place points for a sorted list of { id, value }; ties broken by secondary then id. */
function awardAxisPlacePoints(entries, placePoints) {
  const sorted = [...entries].sort((a, b) => {
    if (b.value !== a.value) return b.value - a.value;
    if ((b.secondary || 0) !== (a.secondary || 0)) return (b.secondary || 0) - (a.secondary || 0);
    return String(a.id).localeCompare(String(b.id));
  });
  const ptsById = {};
  sorted.forEach((entry, idx) => {
    ptsById[entry.id] = idx < placePoints.length ? placePoints[idx] : 0;
  });
  return ptsById;
}

/**
 * Build individual leaderboard rows (before team aggregation).
 * Used by leaderboard + showcase so scoring stays in sync.
 */
function buildCompetitionRows({
  competition,
  submissions,
  postById,
  likeCounts,
  scoresBySub,
  includePostPreview = true,
}) {
  const scoringSystem = competition.scoringSystem === 'points_table' ? 'points_table' : 'legacy';
  const rankMode = competition.rankMode || 'engagement';
  const judgeWeight = Math.max(0, Math.min(100, Number(competition.judgeWeight) || 50));
  const frozen = !!competition.frozen;
  const pointsCfg = sanitizePointsConfigInput(competition.pointsConfig).value;

  const rows = [];
  for (const sub of submissions) {
    const post = postById[sub.postId.toString()];
    if (!post && includePostPreview) continue;
    const liveLikes = likeCounts[sub.postId.toString()] ?? post?.likesCount ?? 0;
    const liveViews = post?.viewsCount || post?.views || 0;
    // Missing snapshot on a frozen comp must not collapse to 0 — fall back to live.
    const rawLikes = frozen && sub.snapshotLikes != null ? sub.snapshotLikes : liveLikes;
    const rawViews = frozen && sub.snapshotViews != null ? sub.snapshotViews : liveViews;
    const { likes, views } = coerceViewsAtLeastLikes(rawViews, rawLikes);
    const engagement = competition.rankBy === 'views' ? views : likes;
    const judgeList = scoresBySub[sub._id.toString()] || [];
    const judgeScore =
      judgeList.length > 0
        ? judgeList.reduce((a, b) => a + b, 0) / judgeList.length
        : null;
    const creativeScore =
      sub.creativeScore != null && Number.isFinite(Number(sub.creativeScore))
        ? Number(sub.creativeScore)
        : null;
    const customScores = readCustomScoresMap(sub.customScores);

    const preview = post?.preview || {};
    const row = {
      submissionId: sub._id,
      postId: sub.postId,
      mode: sub.mode,
      user: sub.userId,
      userId: sub.userId?._id || sub.userId || null,
      team: sub.teamId,
      likes,
      views,
      engagement,
      judgeScore,
      judgeCount: judgeList.length,
      creativeScore,
      customScores,
      metric: engagement,
      viewPoints: 0,
      likePoints: 0,
      creativePoints: 0,
      customColumnPoints: 0,
      customBreakdown: [],
      totalPoints: 0,
    };
    if (includePostPreview && post) {
      row.post = {
        _id: post._id,
        type: post.type,
        caption: post.caption,
        thumbnailUrl: preview.thumbnailUrl || post.thumbnailUrl || post.imageUrl || '',
        imageUrl: preview.imageUrl || post.imageUrl || '',
        images: preview.images || post.images || [],
      };
    }
    rows.push(row);
  }

  if (scoringSystem === 'points_table') {
    const placePoints = pointsCfg.placePoints;
    const sid = (r) => r.submissionId.toString();

    if (pointsCfg.views.enabled) {
      const viewEntries = rows.map((r) => ({
        id: sid(r),
        value:
          pointsCfg.views.method === 'ratio'
            ? r.views / Math.max(r.likes, 1)
            : r.views,
        secondary: r.views,
      }));
      const pts = awardAxisPlacePoints(viewEntries, placePoints);
      rows.forEach((r) => {
        r.viewPoints = pts[sid(r)] || 0;
      });
    }

    if (pointsCfg.likes.enabled) {
      const likeEntries = rows.map((r) => ({
        id: sid(r),
        value:
          pointsCfg.likes.method === 'ratio'
            ? r.likes / Math.max(r.views, 1)
            : r.likes,
        secondary: r.likes,
      }));
      const pts = awardAxisPlacePoints(likeEntries, placePoints);
      rows.forEach((r) => {
        r.likePoints = pts[sid(r)] || 0;
      });
    }

    if (pointsCfg.creative.enabled) {
      const creativeEntries = rows.map((r) => ({
        id: sid(r),
        value: r.creativeScore != null ? r.creativeScore : -1,
        secondary: r.likes,
      }));
      const pts = awardAxisPlacePoints(creativeEntries, placePoints);
      rows.forEach((r) => {
        // Unscored creative entries get 0 (value -1 sorts last)
        r.creativePoints = r.creativeScore != null ? pts[sid(r)] || 0 : 0;
      });
    }

    const enabledCustom = (pointsCfg.customColumns || []).filter((c) => c && c.enabled && c.id);
    for (const col of enabledCustom) {
      const colEntries = rows.map((r) => {
        const raw = r.customScores?.[col.id];
        const score = raw != null && Number.isFinite(Number(raw)) ? Number(raw) : null;
        return {
          id: sid(r),
          value: score != null ? score : -1,
          secondary: r.likes,
          score,
        };
      });
      const pts = awardAxisPlacePoints(colEntries, placePoints);
      rows.forEach((r, idx) => {
        const score = colEntries[idx].score;
        const points = score != null ? pts[sid(r)] || 0 : 0;
        r.customBreakdown.push({
          columnId: col.id,
          label: col.label,
          score,
          points,
        });
        r.customColumnPoints += points;
      });
    }

    rows.forEach((r) => {
      r.totalPoints =
        r.viewPoints + r.likePoints + r.creativePoints + (r.customColumnPoints || 0);
      r.metric = r.totalPoints;
    });
  } else {
    const maxEngagement = Math.max(...rows.map((r) => r.engagement), 1);
    rows.forEach((row) => {
      const engNorm = (row.engagement / maxEngagement) * 10;
      const judgeNorm = row.judgeScore == null ? 0 : row.judgeScore;
      if (rankMode === 'judges') {
        row.metric = judgeNorm;
      } else if (rankMode === 'hybrid') {
        const w = judgeWeight / 100;
        row.metric = engNorm * (1 - w) + judgeNorm * w;
      } else {
        row.metric = row.engagement;
      }
    });
  }

  return { rows, scoringSystem, rankMode, judgeWeight, pointsConfig: pointsCfg };
}

/**
 * Persist likes/views snapshots for active submissions so a frozen competition
 * keeps the exact numbers it had at freeze time.
 * `onlyMissing` backfills subs whose snapshot was never written.
 */
async function snapshotSubmissionMetrics(competitionId, { onlyMissing = false } = {}) {
  const filter = { competitionId, status: 'active' };
  if (onlyMissing) {
    filter.$or = [{ snapshotLikes: null }, { snapshotViews: null }];
  }
  const subs = await CommunityEventSubmission.find(filter).select('_id postId').lean();
  if (!subs.length) return 0;

  const postIds = subs.map((s) => s.postId);
  const [posts, counts] = await Promise.all([
    Post.find({ _id: { $in: postIds } }).select('likesCount viewsCount views').lean(),
    Like.aggregate([
      { $match: { post: { $in: postIds } } },
      { $group: { _id: '$post', count: { $sum: 1 } } },
    ]),
  ]);
  const postById = Object.fromEntries(posts.map((p) => [p._id.toString(), p]));
  const likesByPost = Object.fromEntries(counts.map((c) => [c._id.toString(), c.count]));

  const ops = subs.map((sub) => {
    const key = sub.postId.toString();
    const post = postById[key];
    const snapped = coerceViewsAtLeastLikes(
      post?.viewsCount || post?.views || 0,
      likesByPost[key] ?? post?.likesCount ?? 0
    );
    return {
      updateOne: {
        filter: { _id: sub._id },
        update: {
          $set: {
            snapshotLikes: snapped.likes,
            snapshotViews: snapped.views,
          },
        },
      },
    };
  });
  for (let i = 0; i < ops.length; i += 500) {
    await CommunityEventSubmission.bulkWrite(ops.slice(i, i + 500), { ordered: false });
  }
  return ops.length;
}

/** Ranked rows for a competition using the same inputs as the points table. */
async function computeCompetitionRanking(competition) {
  const competitionLean = competition.toObject ? competition.toObject() : competition;
  const submissions = await CommunityEventSubmission.find({
    competitionId: competitionLean._id,
    status: 'active',
  }).lean();
  if (!submissions.length) {
    return { ranked: [], scoringSystem: competitionLean.scoringSystem, submissions };
  }

  const postIds = submissions.map((s) => s.postId);
  const [posts, counts, scores] = await Promise.all([
    Post.find({ _id: { $in: postIds } }).select('likesCount viewsCount views').lean(),
    Like.aggregate([
      { $match: { post: { $in: postIds } } },
      { $group: { _id: '$post', count: { $sum: 1 } } },
    ]),
    CommunityEventJudgeScore.find({
      competitionId: competitionLean._id,
      submissionId: { $in: submissions.map((s) => s._id) },
    }).lean(),
  ]);
  const postById = Object.fromEntries(posts.map((p) => [p._id.toString(), p]));
  const likeCounts = Object.fromEntries(counts.map((c) => [c._id.toString(), c.count]));
  const scoresBySub = {};
  scores.forEach((s) => {
    const key = s.submissionId.toString();
    if (!scoresBySub[key]) scoresBySub[key] = [];
    scoresBySub[key].push(s.score);
  });

  const { rows, scoringSystem } = buildCompetitionRows({
    competition: competitionLean,
    submissions,
    postById,
    likeCounts,
    scoresBySub,
    includePostPreview: false,
  });
  return { ranked: aggregateCompetitionLeaderboard(rows, scoringSystem), scoringSystem, submissions };
}

function showcaseScoreFields(r) {
  return {
    metric: r.metric,
    viewPoints: r.viewPoints || 0,
    likePoints: r.likePoints || 0,
    creativePoints: r.creativePoints || 0,
    customColumnPoints: r.customColumnPoints || 0,
    customBreakdown: Array.isArray(r.customBreakdown) ? r.customBreakdown : [],
    totalPoints: r.totalPoints || 0,
  };
}

function emptyLeaderboardBucket(seed) {
  return {
    mode: seed.mode || 'individual',
    team: seed.team || null,
    user: seed.user || null,
    userId: seed.userId || null,
    submissions: [],
    likes: 0,
    views: 0,
    engagement: 0,
    judgeScore: null,
    judgeCount: 0,
    metric: 0,
    viewPoints: 0,
    likePoints: 0,
    creativePoints: 0,
    customColumnPoints: 0,
    customBreakdown: [],
    totalPoints: 0,
    creativeScore: null,
    customScores: {},
    submissionId: null,
    postId: null,
    post: null,
    _judgeSum: 0,
    _judgeN: 0,
  };
}

function absorbLeaderboardRow(bucket, row) {
  bucket.submissions.push(row);
  bucket.likes += row.likes || 0;
  bucket.views += row.views || 0;
  bucket.engagement += row.engagement || 0;
  bucket.metric += row.metric || 0;
  bucket.viewPoints += row.viewPoints || 0;
  bucket.likePoints += row.likePoints || 0;
  bucket.creativePoints += row.creativePoints || 0;
  bucket.customColumnPoints += row.customColumnPoints || 0;
  bucket.totalPoints += row.totalPoints || 0;
  if (Array.isArray(row.customBreakdown) && row.customBreakdown.length) {
    for (const part of row.customBreakdown) {
      const existing = bucket.customBreakdown.find((p) => p.columnId === part.columnId);
      if (existing) {
        existing.points += part.points || 0;
        if (part.score != null) {
          existing.score =
            existing.score == null ? part.score : Number(existing.score) + Number(part.score);
        }
      } else {
        bucket.customBreakdown.push({ ...part });
      }
    }
  }
  if (row.judgeScore != null) {
    bucket._judgeSum += row.judgeScore;
    bucket._judgeN += 1;
  }
  bucket.judgeCount += row.judgeCount || 0;
  if (!bucket.user && row.user) bucket.user = row.user;
  if (!bucket.userId && row.userId) bucket.userId = row.userId;
  if (!bucket.team && row.team) bucket.team = row.team;
}

function finalizeLeaderboardBucket(bucket, scoringSystem) {
  bucket.judgeScore = bucket._judgeN > 0 ? bucket._judgeSum / bucket._judgeN : null;
  if (scoringSystem === 'points_table') {
    bucket.metric = bucket.totalPoints;
  }
  // Prefer strongest submission as the primary card for scoring / deep-links
  const rankedSubs = [...bucket.submissions].sort((a, b) => {
    const am = Number(a.totalPoints ?? a.metric) || 0;
    const bm = Number(b.totalPoints ?? b.metric) || 0;
    if (bm !== am) return bm - am;
    return (b.engagement || 0) - (a.engagement || 0);
  });
  const primary = rankedSubs[0] || null;
  bucket.submissionId = primary?.submissionId || null;
  bucket.postId = primary?.postId || null;
  bucket.post = primary?.post || null;
  bucket.creativeScore = primary?.creativeScore ?? null;
  bucket.customScores = primary?.customScores || {};
  // Keep up to 5 recent/strong entries for the standings “entries” strip
  bucket.entries = rankedSubs.slice(0, 5).map((s) => ({
    submissionId: s.submissionId,
    postId: s.postId,
    likes: s.likes,
    views: s.views,
    metric: s.metric,
    totalPoints: s.totalPoints,
    creativeScore: s.creativeScore,
    post: s.post || null,
  }));
  delete bucket._judgeSum;
  delete bucket._judgeN;
  return bucket;
}

function aggregateCompetitionLeaderboard(rows, scoringSystem) {
  const teamBuckets = new Map();
  const individualBuckets = new Map();
  for (const row of rows) {
    if (row.mode === 'team' && row.team?._id) {
      const key = row.team._id.toString();
      const bucket =
        teamBuckets.get(key) ||
        emptyLeaderboardBucket({ mode: 'team', team: row.team, user: row.user, userId: row.userId });
      absorbLeaderboardRow(bucket, row);
      teamBuckets.set(key, bucket);
    } else {
      const uid = (row.userId?._id || row.userId || row.user?._id || row.user || row.submissionId || '')
        .toString();
      const key = uid || `sub_${row.submissionId}`;
      const bucket =
        individualBuckets.get(key) ||
        emptyLeaderboardBucket({
          mode: 'individual',
          user: row.user,
          userId: row.userId || row.user?._id || row.user || null,
        });
      absorbLeaderboardRow(bucket, row);
      individualBuckets.set(key, bucket);
    }
  }

  const leaderboard = [
    ...[...teamBuckets.values()].map((b) => finalizeLeaderboardBucket(b, scoringSystem)),
    ...[...individualBuckets.values()].map((b) => finalizeLeaderboardBucket(b, scoringSystem)),
  ].sort((a, b) => {
    if (b.metric !== a.metric) return b.metric - a.metric;
    if ((b.engagement || 0) !== (a.engagement || 0)) {
      return (b.engagement || 0) - (a.engagement || 0);
    }
    return String(a.submissionId || a.team?._id || a.userId || '').localeCompare(
      String(b.submissionId || b.team?._id || b.userId || '')
    );
  });
  leaderboard.forEach((row, idx) => {
    row.rank = idx + 1;
  });
  return leaderboard;
}

/**
 * Annotate standings rows with host / community staff role for UI labels.
 * Does not change ranking — only presentation metadata.
 */
/**
 * Leaderboard rows carry the user's raw stored profile picture (a storage key or an expired link),
 * which clients can't load — so the podium fell back to a generic crest. Swap in fresh signed URLs.
 */
async function signLeaderboardAvatars(leaderboard) {
  try {
    const ids = [
      ...new Set(
        (leaderboard || [])
          .map((row) => (row?.user && typeof row.user === 'object' ? String(row.user._id || '') : ''))
          .filter((id) => /^[a-f\d]{24}$/i.test(id))
      ),
    ];
    if (!ids.length) return;
    const users = await User.find({ _id: { $in: ids } })
      .select('profilePic profilePicStorageKey')
      .lean();
    const signed = await Promise.all(users.map((u) => resolveProfilePic(u).catch(() => '')));
    const byId = new Map(users.map((u, i) => [String(u._id), signed[i] || '']));
    for (const row of leaderboard) {
      if (row?.user && typeof row.user === 'object') {
        const pic = byId.get(String(row.user._id || ''));
        if (pic !== undefined) row.user.profilePic = pic;
      }
    }
  } catch (err) {
    logger.warn('signLeaderboardAvatars failed:', err?.message);
  }
}

function annotateLeaderboardBoardRoles(leaderboard, event, page) {
  if (!Array.isArray(leaderboard)) return leaderboard;
  for (const row of leaderboard) {
    if (!row || row.mode === 'team') continue;
    const uid = String(row.userId?._id || row.userId || row.user?._id || row.user || '');
    if (!uid) continue;
    if (isEventHost(event, uid)) {
      row.boardRole = 'host';
      continue;
    }
    const role = page ? resolveCommunityRole(page, uid) : null;
    if (role === 'owner' || role === 'admin' || role === 'moderator') {
      row.boardRole = role;
    }
  }
  return leaderboard;
}

/** True when the competitor has actually finished (quiz attempt or media entry). */
function isLeaderboardFinisher(row, scoringSystem) {
  if (!row) return false;
  if (scoringSystem === 'quiz') {
    if (row.awaitingEntry) return false;
    return (
      row.durationMs != null ||
      (row.correctCount != null && Number(row.totalQuestions) > 0 && !row.awaitingEntry)
    );
  }
  return !!((row.entries && row.entries.length) || row.submissionId);
}

function leaderboardDisplayName(row) {
  return row?.mode === 'team'
    ? row.team?.name || ''
    : row?.user?.fullName || row?.user?.username || '';
}

/**
 * Finishers first (competitive order), then awaiting roster.
 * Competitive `rank` only on finishers — awaiting rows get `rank: null`.
 */
function assignFinisherRanks(rows, scoringSystem) {
  const list = Array.isArray(rows) ? rows : [];
  if (scoringSystem === 'quiz') {
    list.sort((a, b) => {
      const aDone = isLeaderboardFinisher(a, 'quiz') ? 1 : 0;
      const bDone = isLeaderboardFinisher(b, 'quiz') ? 1 : 0;
      if (bDone !== aDone) return bDone - aDone;
      if (!aDone && !bDone) {
        return String(leaderboardDisplayName(a)).localeCompare(String(leaderboardDisplayName(b)));
      }
      const ac = Number(a.correctCount ?? a.metric) || 0;
      const bc = Number(b.correctCount ?? b.metric) || 0;
      if (bc !== ac) return bc - ac;
      const ad = a.durationMs != null ? Number(a.durationMs) : Number.POSITIVE_INFINITY;
      const bd = b.durationMs != null ? Number(b.durationMs) : Number.POSITIVE_INFINITY;
      if (ad !== bd) return ad - bd;
      return String(leaderboardDisplayName(a)).localeCompare(String(leaderboardDisplayName(b)));
    });
  } else {
    list.sort((a, b) => {
      const aDone = isLeaderboardFinisher(a, scoringSystem) ? 1 : 0;
      const bDone = isLeaderboardFinisher(b, scoringSystem) ? 1 : 0;
      if (bDone !== aDone) return bDone - aDone;
      if (!aDone && !bDone) {
        return String(leaderboardDisplayName(a)).localeCompare(String(leaderboardDisplayName(b)));
      }
      if (b.metric !== a.metric) return b.metric - a.metric;
      if ((b.engagement || 0) !== (a.engagement || 0)) {
        return (b.engagement || 0) - (a.engagement || 0);
      }
      return String(leaderboardDisplayName(a)).localeCompare(String(leaderboardDisplayName(b)));
    });
  }

  let place = 0;
  for (const row of list) {
    row.onBoard = true;
    const done = isLeaderboardFinisher(row, scoringSystem);
    if (scoringSystem === 'quiz') {
      row.awaitingEntry = !done;
      if (row.awaitingEntry && row.correctCount == null) {
        row.correctCount = 0;
        row.metric = 0;
      }
    } else {
      row.awaitingEntry = !done;
    }
    if (done) {
      place += 1;
      row.rank = place;
    } else {
      row.rank = null;
    }
  }
  return list;
}

/**
 * Put registered individuals + completed teams on the standings table even before
 * they upload an entry — so names appear as soon as they join / the team fills.
 * Hosts appear only when they have an active registration (same as everyone else).
 * Competitive ranks are assigned only to finishers (see assignFinisherRanks).
 */
function mergeRosterIntoLeaderboard(leaderboard, { individuals = [], teams = [] }, scoringSystem) {
  const rows = Array.isArray(leaderboard) ? [...leaderboard] : [];
  const byTeam = new Set();
  const byUser = new Set();
  for (const row of rows) {
    if (row.mode === 'team' && row.team?._id) {
      byTeam.add(String(row.team._id));
    } else {
      const uid = String(row.userId?._id || row.userId || row.user?._id || row.user || '');
      if (uid) byUser.add(uid);
    }
  }

  const teamMemberIds = new Set();
  for (const team of teams) {
    if (!team?._id) continue;
    for (const mid of team.memberIds || []) {
      if (mid) teamMemberIds.add(String(mid._id || mid));
    }
    if (team.captainId) teamMemberIds.add(String(team.captainId._id || team.captainId));
    const tid = String(team._id);
    if (byTeam.has(tid)) continue;
    const bucket = emptyLeaderboardBucket({
      mode: 'team',
      team: {
        _id: team._id,
        name: team.name,
        logo: team.logo || '',
        memberIds: team.memberIds,
        captainId: team.captainId,
        isComplete: true,
      },
    });
    rows.push(finalizeLeaderboardBucket(bucket, scoringSystem));
    byTeam.add(tid);
  }

  for (const user of individuals) {
    if (!user) continue;
    const uid = String(user._id || user);
    if (!uid || byUser.has(uid) || teamMemberIds.has(uid)) continue;
    const bucket = emptyLeaderboardBucket({
      mode: 'individual',
      user,
      userId: user._id || user,
    });
    rows.push(finalizeLeaderboardBucket(bucket, scoringSystem));
    byUser.add(uid);
  }

  return assignFinisherRanks(rows, scoringSystem);
}

/** Coerce legacy string allowedMedia ('both'|'all'|'post'|…) before mongoose array enum validation. */
function sanitizeCompetitionDoc(competition) {
  if (!competition) return competition;
  competition.allowedMedia = normalizeAllowedMedia(competition.allowedMedia);
  if (typeof competition.markModified === 'function') {
    competition.markModified('allowedMedia');
  }
  if (!['engagement', 'judges', 'hybrid'].includes(competition.rankMode)) {
    competition.rankMode = 'engagement';
  }
  if (competition.judgeWeight == null || Number.isNaN(Number(competition.judgeWeight))) {
    competition.judgeWeight = 50;
  }
  if (!['legacy', 'points_table', 'quiz'].includes(competition.scoringSystem)) {
    competition.scoringSystem = 'legacy';
  }
  if (!['scale_1_10', 'free'].includes(competition.judgeScoreMode)) {
    competition.judgeScoreMode = 'scale_1_10';
  }
  const pts = sanitizePointsConfigInput(competition.pointsConfig);
  competition.pointsConfig = pts.value;
  if (typeof competition.markModified === 'function') {
    competition.markModified('pointsConfig');
  }
  return competition;
}

// ─────────────────────────────────────────────
// Find (member search)
// ─────────────────────────────────────────────

const searchCommunityMembers = async (req, res) => {
  try {
    const { pageId } = req.params;
    const q = (req.query.q || '').toString().trim();
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const access = await assertCommunityMember(pageId, req.user._id);
    if (access.error) return sendError(res, access.error[0], access.error[1]);
    if (!access.isMember && access.page.type === 'private') {
      return sendError(
        res,
        'BUSINESS_INSUFFICIENT_PERMISSIONS',
        'Follow this community first to browse and find its members.'
      );
    }

    // Owner + role holders: a small, bounded set that is always eligible
    const ownerId = ownerIdOf(access.page);
    const staffIds = new Set();
    if (ownerId) staffIds.add(ownerId);
    (access.page.communityRoles || []).forEach((r) => {
      const id = (r.userId?._id || r.userId)?.toString?.();
      if (id) staffIds.add(id);
    });
    const staffObjectIds = [...staffIds].map((id) => new mongoose.Types.ObjectId(id));

    // Never materialize the full member set — resolve only `limit` ids per request
    const resolvedIds = [];
    const seen = new Set();
    const pushId = (id) => {
      const key = id?.toString?.();
      if (key && !seen.has(key) && resolvedIds.length < limit) {
        seen.add(key);
        resolvedIds.push(key);
      }
    };

    if (!q) {
      const recent = await ConnectFollow.find({ connectPageId: pageId, status: 'active' })
        .sort({ createdAt: -1 })
        .limit(limit)
        .select('followerId')
        .lean();
      staffObjectIds.forEach(pushId);
      recent.forEach((f) => pushId(f.followerId?._id || f.followerId));
    } else {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const textFilter = { $or: [{ username: rx }, { fullName: rx }] };

      const [staffMatches, candidates] = await Promise.all([
        staffObjectIds.length
          ? User.find({ _id: { $in: staffObjectIds }, ...textFilter })
              .select('_id')
              .lean()
          : Promise.resolve([]),
        User.find(textFilter).select('_id').limit(100).lean(),
      ]);
      staffMatches.forEach((u) => pushId(u._id));

      if (candidates.length && resolvedIds.length < limit) {
        const memberFollows = await ConnectFollow.find({
          connectPageId: pageId,
          status: 'active',
          followerId: { $in: candidates.map((u) => u._id) },
        })
          .limit(limit)
          .select('followerId')
          .lean();
        memberFollows.forEach((f) => pushId(f.followerId?._id || f.followerId));
      }
    }

    const users = resolvedIds.length
      ? await User.find({ _id: { $in: resolvedIds } })
          .select('fullName username profilePic profilePicStorageKey')
          .lean()
      : [];
    // Keep resolution order (staff first, then recent / matched members)
    const orderIdx = new Map(resolvedIds.map((id, i) => [id, i]));
    users.sort((a, b) => (orderIdx.get(a._id.toString()) ?? 0) - (orderIdx.get(b._id.toString()) ?? 0));

    const roleByUser = {};
    if (ownerId) roleByUser[ownerId] = 'owner';
    (access.page.communityRoles || []).forEach((r) => {
      const id = (r.userId?._id || r.userId)?.toString?.();
      if (id) roleByUser[id] = r.role;
    });

    return sendSuccess(res, 200, 'Members', {
      members: users.map((u) => ({
        ...u,
        communityRole: roleByUser[u._id.toString()] || 'member',
      })),
    });
  } catch (error) {
    logger.error('searchCommunityMembers error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to search members');
  }
};

// ─────────────────────────────────────────────
// Community roles
// ─────────────────────────────────────────────

const listCommunityRoles = async (req, res) => {
  try {
    const access = await assertCommunityMember(req.params.pageId, req.user._id);
    if (access.error) return sendError(res, access.error[0], access.error[1]);
    const page = access.page;
    const ownerId = ownerIdOf(page);
    const owner = ownerId
      ? await User.findById(ownerId).select('fullName username profilePic').lean()
      : null;
    const staffIds = (page.communityRoles || []).map((r) => r.userId);
    const staffUsers = staffIds.length
      ? await User.find({ _id: { $in: staffIds } }).select('fullName username profilePic').lean()
      : [];
    const byId = Object.fromEntries(staffUsers.map((u) => [u._id.toString(), u]));
    return sendSuccess(res, 200, 'Community roles', {
      owner,
      myRole: resolveCommunityRole(page, req.user._id),
      staff: (page.communityRoles || []).map((r) => ({
        userId: r.userId,
        role: r.role,
        assignedBy: r.assignedBy,
        createdAt: r.createdAt,
        user: byId[(r.userId?._id || r.userId)?.toString?.()] || null,
      })),
    });
  } catch (error) {
    logger.error('listCommunityRoles error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to list roles');
  }
};

const assignCommunityRole = async (req, res) => {
  try {
    const { pageId } = req.params;
    const { userId, role } = req.body;
    if (!['admin', 'moderator'].includes(role)) {
      return sendError(res, 'VALIDATION_FAILED', 'role must be admin or moderator');
    }
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid user ID');
    }
    const page = await loadPage(pageId);
    if (!page) return sendError(res, 'RESOURCE_NOT_FOUND', 'Community not found');
    if (!canManageCommunity(page, req.user._id)) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only owner/admins can assign roles');
    }
    if (ownerIdOf(page) === userId.toString()) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'Owner already has full control');
    }
    const follow = await ConnectFollow.findOne({
      connectPageId: pageId,
      followerId: userId,
      status: 'active',
    }).lean();
    if (!follow) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'User must be a community member');
    }
    page.communityRoles = (page.communityRoles || []).filter(
      (r) => (r.userId?._id || r.userId).toString() !== userId.toString()
    );
    page.communityRoles.push({
      userId,
      role,
      assignedBy: req.user._id,
      createdAt: new Date(),
    });
    page.markModified('communityRoles');
    await page.save();
    return sendSuccess(res, 200, 'Role assigned', {
      staff: page.communityRoles,
      myRole: resolveCommunityRole(page, req.user._id),
    });
  } catch (error) {
    logger.error('assignCommunityRole error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to assign role');
  }
};

const revokeCommunityRole = async (req, res) => {
  try {
    const { pageId, userId } = req.params;
    const page = await loadPage(pageId);
    if (!page) return sendError(res, 'RESOURCE_NOT_FOUND', 'Community not found');
    if (!canManageCommunity(page, req.user._id)) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only owner/admins can revoke roles');
    }
    page.communityRoles = (page.communityRoles || []).filter(
      (r) => (r.userId?._id || r.userId).toString() !== userId.toString()
    );
    page.markModified('communityRoles');
    await page.save();
    return sendSuccess(res, 200, 'Role revoked', { staff: page.communityRoles });
  } catch (error) {
    logger.error('revokeCommunityRole error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to revoke role');
  }
};

// ─────────────────────────────────────────────
// Group chats
// ─────────────────────────────────────────────

/**
 * Migrate legacy ConnectPage.chatRoomId into a default "General" CommunityGroupChat
 * so the hub list is not empty while the old page group chat card still worked.
 */
async function ensureDefaultGeneralGroupChat(page) {
  if (!page?._id || !page.chatRoomId) return null;

  const existingDefault = await CommunityGroupChat.findOne({
    connectPageId: page._id,
    status: 'active',
    $or: [{ isDefault: true }, { chatId: page.chatRoomId }],
  });
  if (existingDefault) {
    if (!existingDefault.isDefault) {
      existingDefault.isDefault = true;
      await existingDefault.save();
    }
    return existingDefault;
  }

  const chat = await Chat.findById(page.chatRoomId).select('participants type').lean();
  if (!chat) return null;

  const ownerId = ownerIdOf(page);
  const privacy =
    page.type === 'private' || page.type === 'followers' ? 'request' : 'public';

  try {
    return await CommunityGroupChat.create({
      connectPageId: page._id,
      name: 'General',
      description: 'Main community group chat',
      privacy,
      requireJoinProof: false,
      proofPrompt: '',
      chatId: page.chatRoomId,
      createdBy: ownerId || page.userId,
      memberCount: Array.isArray(chat.participants) ? chat.participants.length : 0,
      isDefault: true,
      status: 'active',
    });
  } catch (err) {
    // Race: another request may have created it
    if (err?.code === 11000) {
      return CommunityGroupChat.findOne({
        connectPageId: page._id,
        chatId: page.chatRoomId,
        status: 'active',
      });
    }
    logger.warn('ensureDefaultGeneralGroupChat failed:', err?.message);
    return null;
  }
}

const listGroupChats = async (req, res) => {
  try {
    const { pageId } = req.params;
    const access = await assertCommunityMember(pageId, req.user._id);
    if (access.error) return sendError(res, access.error[0], access.error[1]);

    await ensureDefaultGeneralGroupChat(access.page);

    const groups = await CommunityGroupChat.find({
      connectPageId: pageId,
      status: 'active',
    })
      .sort({ isDefault: -1, createdAt: 1 })
      .lean();

    const memberships = await Chat.find({
      _id: { $in: groups.map((g) => g.chatId).filter(Boolean) },
      participants: req.user._id,
    })
      .select('_id')
      .lean();
    const memberOf = new Set(memberships.map((c) => c._id.toString()));

    const pending = await CommunityGroupJoinRequest.find({
      groupChatId: { $in: groups.map((g) => g._id) },
      userId: req.user._id,
      status: 'pending',
    })
      .select('groupChatId')
      .lean();
    const pendingSet = new Set(pending.map((p) => p.groupChatId.toString()));

    return sendSuccess(res, 200, 'Group chats', {
      groupChats: groups.map((g) => {
        const inRoom = memberOf.has(g.chatId.toString());
        // Public default/legacy rooms: community members can open (connect_page auto-joins)
        const publicOpen =
          access.isMember &&
          g.privacy === 'public' &&
          (g.isDefault || g.chatId?.toString() === access.page.chatRoomId?.toString());
        return serializeGroupChat(g, {
          isMember: inRoom || publicOpen,
          joinRequestPending: pendingSet.has(g._id.toString()),
          canManage: canManageCommunity(access.page, req.user._id),
        });
      }),
    });
  } catch (error) {
    logger.error('listGroupChats error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to list group chats');
  }
};

const createGroupChat = async (req, res) => {
  try {
    const { pageId } = req.params;
    const {
      name,
      description = '',
      privacy = 'public',
      requireJoinProof = false,
      proofPrompt = '',
    } = req.body;

    if (!name || !String(name).trim()) {
      return sendError(res, 'VALIDATION_FAILED', 'Name is required');
    }
    if (!['public', 'request', 'invite'].includes(privacy)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid privacy');
    }

    const page = await loadPage(pageId);
    if (!page) return sendError(res, 'RESOURCE_NOT_FOUND', 'Community not found');
    if (!canManageCommunity(page, req.user._id)) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only owner/admins can create group chats');
    }

    const ownerId = ownerIdOf(page);
    const groupName = String(name).trim();
    const existingGroup = await CommunityGroupChat.findOne({
      connectPageId: pageId,
      name: groupName,
    });
    if (existingGroup) {
      return sendSuccess(res, 200, 'Group chat already exists', {
        groupChat: existingGroup,
        idempotent: true,
      });
    }
    const chat = await createChatRoom({
      type: 'community_group',
      title: groupName,
      connectPageId: pageId,
      participants: [ownerId, req.user._id].filter(Boolean),
      ownerId,
      relatedType: 'community_group_chat',
    });

    const group = await CommunityGroupChat.create({
      connectPageId: pageId,
      name: groupName,
      description: String(description || '').slice(0, 500),
      privacy,
      requireJoinProof: privacy === 'request' ? !!requireJoinProof : false,
      proofPrompt: String(proofPrompt || '').slice(0, 300),
      chatId: chat._id,
      createdBy: req.user._id,
      memberCount: chat.participants.length,
    });

    chat.relatedEntity = { type: 'community_group_chat', refId: group._id };
    await chat.save();

    return sendSuccess(res, 201, 'Group chat created', {
      groupChat: serializeGroupChat(group, { isMember: true, chatId: chat._id }),
    });
  } catch (error) {
    if (error?.code === 11000) {
      const raced = await CommunityGroupChat.findOne({
        connectPageId: req.params.pageId,
        name: String(req.body?.name || '').trim(),
      });
      if (raced) {
        return sendSuccess(res, 200, 'Group chat already exists', {
          groupChat: raced,
          idempotent: true,
        });
      }
    }
    logger.error('createGroupChat error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to create group chat');
  }
};

const joinGroupChat = async (req, res) => {
  try {
    const { groupChatId } = req.params;
    const { proofText = '', proofFileUrl = '' } = req.body || {};
    const group = await CommunityGroupChat.findById(groupChatId);
    if (!group || group.status !== 'active') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Group chat not found');
    }

    const access = await assertCommunityMember(group.connectPageId, req.user._id);
    if (access.error) return sendError(res, access.error[0], access.error[1]);
    if (!access.isMember) {
      return sendError(
        res,
        'BUSINESS_INSUFFICIENT_PERMISSIONS',
        'Follow this community first, then you can join its group chats.'
      );
    }

    const chat = await Chat.findById(group.chatId);
    if (!chat) return sendError(res, 'RESOURCE_NOT_FOUND', 'Chat room missing');

    const already = (chat.participants || []).some(
      (p) => p && p.toString() === req.user._id.toString()
    );
    if (already) {
      return sendSuccess(res, 200, 'Already a member', {
        groupChat: serializeGroupChat(group, { isMember: true }),
      });
    }

    if (group.privacy === 'invite') {
      return sendError(
        res,
        'BUSINESS_INSUFFICIENT_PERMISSIONS',
        'This chat is invite-only. Ask a host or member to invite you.'
      );
    }

    if (group.privacy === 'request') {
      if (group.requireJoinProof && !String(proofText || proofFileUrl).trim()) {
        return sendError(res, 'VALIDATION_FAILED', 'Proof is required for this chat');
      }
      const existing = await CommunityGroupJoinRequest.findOne({
        groupChatId,
        userId: req.user._id,
        status: 'pending',
      });
      if (existing) {
        return sendSuccess(res, 200, 'Join request already pending', {
          joinRequestPending: true,
        });
      }
      await CommunityGroupJoinRequest.create({
        groupChatId,
        connectPageId: group.connectPageId,
        userId: req.user._id,
        proofText: String(proofText || '').slice(0, 1000),
        proofFileUrl: String(proofFileUrl || ''),
        status: 'pending',
      });

      try {
        const ownerId = ownerIdOf(access.page);
        // Owner + admins + moderators all review join proofs
        const staff = (access.page.communityRoles || [])
          .filter((r) => r.role === 'admin' || r.role === 'moderator')
          .map((r) => r.userId);
        const notifyIds = [...new Set([ownerId, ...staff.map((s) => s.toString())].filter(Boolean))];
        const actorName = req.user.fullName || req.user.username || 'Someone';
        const body = `${actorName} requested to join ${group.name}`;
        await notifyCommunityEventOnce({
          type: 'community_group_join',
          fromUser: req.user._id,
          userIds: notifyIds,
          matchFromUser: true,
          metadata: {
            kind: 'community_group_join',
            connectPageId: group.connectPageId.toString(),
            groupChatId: group._id.toString(),
            pageName: access.page.name,
            groupName: group.name,
            message: `requested to join ${group.name}`,
          },
          title: 'Group chat join request',
          body,
          data: {
            connectPageId: group.connectPageId.toString(),
            groupChatId: group._id.toString(),
            pageName: access.page.name,
            groupName: group.name,
            kind: 'community_group_join',
          },
        });
      } catch (e) {
        logger.warn('joinGroupChat notify failed:', e?.message);
      }

      return sendSuccess(res, 200, 'Join request sent', { joinRequestPending: true });
    }

    chat.participants.push(req.user._id);
    await chat.save();
    group.memberCount = chat.participants.length;
    await group.save();

    return sendSuccess(res, 200, 'Joined group chat', {
      groupChat: serializeGroupChat(group, { isMember: true }),
    });
  } catch (error) {
    logger.error('joinGroupChat error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to join group chat');
  }
};

const listGroupJoinRequests = async (req, res) => {
  try {
    const { groupChatId } = req.params;
    const group = await CommunityGroupChat.findById(groupChatId);
    if (!group) return sendError(res, 'RESOURCE_NOT_FOUND', 'Group chat not found');
    const page = await loadPage(group.connectPageId);
    if (!page || !canModerateCommunity(page, req.user._id)) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Not allowed');
    }
    const requests = await CommunityGroupJoinRequest.find({
      groupChatId,
      status: 'pending',
    })
      .populate('userId', 'fullName username profilePic')
      .sort({ createdAt: -1 })
      .lean();
    return sendSuccess(res, 200, 'Join requests', { requests });
  } catch (error) {
    logger.error('listGroupJoinRequests error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to list join requests');
  }
};

const reviewGroupJoinRequest = async (req, res) => {
  try {
    const { requestId } = req.params;
    const { action } = req.body;
    if (!['accept', 'reject'].includes(action)) {
      return sendError(res, 'VALIDATION_FAILED', 'action must be accept or reject');
    }
    const pending = await CommunityGroupJoinRequest.findById(requestId);
    if (!pending || pending.status !== 'pending') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Request not found');
    }
    const group = await CommunityGroupChat.findById(pending.groupChatId);
    const page = await loadPage(pending.connectPageId);
    if (!group || !page || !canModerateCommunity(page, req.user._id)) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Not allowed');
    }
    const request = await CommunityGroupJoinRequest.findOneAndUpdate(
      { _id: requestId, status: 'pending' },
      {
        $set: {
          status: action === 'accept' ? 'accepted' : 'rejected',
          reviewedBy: req.user._id,
          reviewedAt: new Date(),
        },
      },
      { new: true }
    );
    if (!request) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Request not found');
    }

    if (action === 'accept') {
      const chat = await Chat.findById(group.chatId);
      if (chat) {
        const exists = (chat.participants || []).some(
          (p) => p && p.toString() === request.userId.toString()
        );
        if (!exists) {
          chat.participants.push(request.userId);
          await chat.save();
          group.memberCount = chat.participants.length;
          await group.save();
        }
      }
      try {
        const actorName = req.user.fullName || req.user.username || 'Someone';
        const body = `${actorName} accepted your request to join ${group.name}`;
        await notifyCommunityEventOnce({
          type: 'community_group_join_approved',
          fromUser: req.user._id,
          userIds: [request.userId],
          metadata: {
            kind: 'community_group_join',
            connectPageId: group.connectPageId.toString(),
            groupChatId: group._id.toString(),
            pageName: page.name,
            groupName: group.name,
            message: `accepted your request to join ${group.name}`,
          },
          title: 'Group chat request accepted',
          body,
          data: {
            connectPageId: group.connectPageId.toString(),
            groupChatId: group._id.toString(),
            pageName: page.name,
            groupName: group.name,
            kind: 'community_group_join',
          },
        });
      } catch (_) {
        /* non-critical */
      }
    }

    return sendSuccess(res, 200, action === 'accept' ? 'Request accepted' : 'Request rejected', {
      request,
    });
  } catch (error) {
    logger.error('reviewGroupJoinRequest error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to review request');
  }
};

const inviteToGroupChat = async (req, res) => {
  try {
    const { groupChatId } = req.params;
    const { userId } = req.body;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid user ID');
    }
    const group = await CommunityGroupChat.findById(groupChatId);
    if (!group) return sendError(res, 'RESOURCE_NOT_FOUND', 'Group chat not found');
    const page = await loadPage(group.connectPageId);
    if (!page || !canModerateCommunity(page, req.user._id)) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Not allowed');
    }
    const access = await assertCommunityMember(group.connectPageId, userId);
    if (!access.isMember) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'Invitee must be a community member');
    }
    const chat = await Chat.findById(group.chatId);
    if (!chat) return sendError(res, 'RESOURCE_NOT_FOUND', 'Chat missing');
    const exists = (chat.participants || []).some((p) => p && p.toString() === userId.toString());
    if (!exists) {
      chat.participants.push(userId);
      await chat.save();
      group.memberCount = chat.participants.length;
      await group.save();
    }
    return sendSuccess(res, 200, 'Member invited', {
      groupChat: serializeGroupChat(group, { isMember: true }),
    });
  } catch (error) {
    logger.error('inviteToGroupChat error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to invite');
  }
};

// ─────────────────────────────────────────────
// Events
// ─────────────────────────────────────────────

/**
 * Global event feed: all public published events + any event the user
 * has joined (registered / waitlisted / pending / team), including members/private.
 * Events on archived/deleted communities are excluded.
 */
const listEventsFeed = async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;
    const uid = req.user._id;

    const [myRegs, myTeams, activePageIds] = await Promise.all([
      CommunityEventRegistration.find({
        userId: uid,
        status: { $in: ['active', 'waitlisted', 'pending'] },
      })
        .select('eventId status userId teamId')
        .lean(),
      CommunityEventTeam.find({
        $or: [{ captainId: uid }, { memberIds: uid }, { pendingInviteIds: uid }, { pendingCommunityApprovalIds: uid }],
        status: { $ne: 'withdrawn' },
      })
        .select(
          '_id eventId teamChatId name captainId isComplete expectedSize memberIds pendingInviteIds pendingCommunityApprovalIds status'
        )
        .lean(),
      ConnectPage.distinct('_id', { status: 'active' }),
    ]);

    const joinedIds = [
      ...new Set([
        ...myRegs.map((r) => r.eventId.toString()),
        ...myTeams.map((t) => t.eventId.toString()),
      ]),
    ]
      .filter((id) => mongoose.Types.ObjectId.isValid(id))
      .map((id) => new mongoose.Types.ObjectId(id));

    const scope = parseEventScope(req.query.scope);
    const filter = {
      status: { $nin: ['cancelled', 'draft'] },
      connectPageId: { $in: activePageIds },
      $and: [
        {
          $or: [
            { visibility: 'public' },
            ...(joinedIds.length ? [{ _id: { $in: joinedIds } }] : []),
          ],
        },
        eventScopeClause(scope),
      ],
    };
    // Newest created first (Upcoming + Completed)
    const sort = { createdAt: -1, _id: -1 };

    const [total, events] = await Promise.all([
      CommunityEvent.countDocuments(filter),
      CommunityEvent.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    ]);

    const eventIds = events.map((e) => e._id);
    const pageIds = [...new Set(events.map((e) => e.connectPageId.toString()))].filter(
      (id) => mongoose.Types.ObjectId.isValid(id)
    );

    const [pages, competitions, feedRegs, myFollows] = await Promise.all([
      ConnectPage.find({ _id: { $in: pageIds }, status: 'active' })
        .select('name profileImage category status userId communityRoles type')
        .lean(),
      eventIds.length
        ? CommunityEventCompetition.find({ eventId: { $in: eventIds } }).lean()
        : [],
      // User + team registrations (incl. pending) for flags — parity with listEvents
      eventIds.length
        ? CommunityEventRegistration.find({
            eventId: { $in: eventIds },
            status: { $in: ['active', 'waitlisted', 'pending'] },
            $or: [{ userId: uid }, { teamId: { $in: myTeams.map((t) => t._id) } }],
          }).lean()
        : [],
      pageIds.length
        ? ConnectFollow.find({
            followerId: uid,
            connectPageId: { $in: pageIds },
            status: 'active',
          })
            .select('connectPageId')
            .lean()
        : [],
    ]);

    const pageById = Object.fromEntries(pages.map((p) => [p._id.toString(), p]));
    const followedPageIds = new Set(myFollows.map((f) => String(f.connectPageId)));
    const competitionByEvent = Object.fromEntries(
      competitions.map((c) => [c.eventId.toString(), c])
    );
    const teamsOnPage = myTeams.filter((t) =>
      eventIds.some((id) => id.toString() === t.eventId.toString())
    );
    const {
      teamByEvent,
      registeredEventIds,
      waitlistedEventIds,
      pendingEventIds,
      regStatusByEvent,
    } = resolveMyEventRegistrationFlags({
      registrations: feedRegs,
      teams: teamsOnPage,
      userId: uid,
      isTeamComplete: computeTeamComplete,
    });

    const eventsOut = await Promise.all(
      events
        .filter((e) => pageById[e.connectPageId.toString()])
        .map(async (e) => {
        const eid = e._id.toString();
        const pageDoc = pageById[e.connectPageId.toString()] || null;
        const pid = pageDoc ? String(pageDoc._id) : '';
        const competition = competitionByEvent[eid] || null;
        const competitionOut = competition
          ? (() => {
              const allowedMedia = normalizeAllowedMedia(
                competition.allowedMedia || e.allowedEntryMedia
              );
              const quota = normalizeEntryQuota(
                {
                  entryQuotaMode: competition.entryQuotaMode || e.entryQuotaMode,
                  maxEntriesTotal: competition.maxEntriesTotal ?? e.maxEntriesTotal,
                  maxEntriesByType: competition.maxEntriesByType || e.maxEntriesByType,
                },
                allowedMedia
              );
              return {
                ...competition,
                allowedMedia,
                entryQuotaMode: quota.entryQuotaMode,
                maxEntriesTotal: quota.maxEntriesTotal,
                maxEntriesByType: quota.maxEntriesByType,
              };
            })()
          : null;
        const feedIsMember = !!(
          pageDoc &&
          (ownerIdOf(pageDoc) === String(uid) ||
            resolveCommunityRole(pageDoc, uid) ||
            followedPageIds.has(pid))
        );
        return withResolvedEventMedia(
          serializeEvent(e, {
            isRegistered: registeredEventIds.has(eid),
            isWaitlisted: waitlistedEventIds.has(eid),
            joinRequestPending: pendingEventIds.has(eid),
            registrationStatus: regStatusByEvent[eid] || null,
            isFull: isEventFull(e),
            canManage: pageDoc
              ? canManageCommunity(pageDoc, uid) || isEventHost(e, uid)
              : isEventHost(e, uid),
            isCommunityMember: feedIsMember,
            myTeam: serializeMyTeam(teamByEvent[eid], uid, {
              hasTeamRegistration:
                registeredEventIds.has(eid) ||
                waitlistedEventIds.has(eid) ||
                pendingEventIds.has(eid),
              participationMode: e.participationMode,
              eventStatus: e.status,
            }),
            competition: competitionOut,
            page: pageDoc
              ? {
                  _id: pageDoc._id,
                  name: pageDoc.name,
                  profileImage: pageDoc.profileImage || '',
                  category: pageDoc.category,
                }
              : null,
          })
        );
      })
    );

    await enrichEventsMyTeams(eventsOut);

    return sendSuccess(res, 200, 'Events feed', {
      events: eventsOut,
      scope,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (error) {
    logger.error('listEventsFeed error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to list events');
  }
};

const listEvents = async (req, res) => {
  try {
    const { pageId } = req.params;
    const access = await assertCommunityMember(pageId, req.user._id);
    if (access.error) return sendError(res, access.error[0], access.error[1]);

    const scope = parseEventScope(req.query.scope);
    const filter = {
      connectPageId: pageId,
      status: { $ne: 'cancelled' },
      ...eventScopeClause(scope),
    };
    if (!access.isMember) {
      filter.visibility = 'public';
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 30));
    // Newest created first (Upcoming + Completed)
    const sort = { createdAt: -1, _id: -1 };

    const [total, events] = await Promise.all([
      CommunityEvent.countDocuments(filter),
      CommunityEvent.find(filter)
        .sort(sort)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
    ]);
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const pagination = { page, limit, total, totalPages, hasMore: page * limit < total };
    const eventIds = events.map((e) => e._id);

    const myTeams = await CommunityEventTeam.find({
      eventId: { $in: eventIds },
      $or: [
        { captainId: req.user._id },
        { memberIds: req.user._id },
        { pendingInviteIds: req.user._id },
        { pendingCommunityApprovalIds: req.user._id },
      ],
      status: { $ne: 'withdrawn' },
    })
      .select(
        '_id eventId teamChatId name captainId isComplete expectedSize memberIds pendingInviteIds pendingCommunityApprovalIds status'
      )
      .lean();
    const myRegs = await CommunityEventRegistration.find({
      eventId: { $in: eventIds },
      status: { $in: ['active', 'waitlisted', 'pending'] },
      $or: [{ userId: req.user._id }, { teamId: { $in: myTeams.map((t) => t._id) } }],
    }).lean();

    const competitions = eventIds.length
      ? await CommunityEventCompetition.find({ eventId: { $in: eventIds } }).lean()
      : [];
    const competitionByEvent = Object.fromEntries(
      competitions.map((c) => [c.eventId.toString(), c])
    );

    const pendingJoinCounts = eventIds.length
      ? await CommunityEventRegistration.aggregate([
          { $match: { eventId: { $in: eventIds }, status: 'pending' } },
          { $group: { _id: '$eventId', count: { $sum: 1 } } },
        ])
      : [];
    const pendingCountByEvent = Object.fromEntries(
      pendingJoinCounts.map((r) => [r._id.toString(), r.count])
    );

    const {
      teamByEvent,
      registeredEventIds,
      waitlistedEventIds,
      pendingEventIds,
      regStatusByEvent,
    } = resolveMyEventRegistrationFlags({
      registrations: myRegs,
      teams: myTeams,
      userId: req.user._id,
      isTeamComplete: computeTeamComplete,
    });

    const eventsOut = await Promise.all(
      events.map(async (e) => {
        const eid = e._id.toString();
        const competition = competitionByEvent[eid] || null;
        const competitionOut = competition
          ? (() => {
              const allowedMedia = normalizeAllowedMedia(
                competition.allowedMedia || e.allowedEntryMedia
              );
              const quota = normalizeEntryQuota(
                {
                  entryQuotaMode: competition.entryQuotaMode || e.entryQuotaMode,
                  maxEntriesTotal: competition.maxEntriesTotal ?? e.maxEntriesTotal,
                  maxEntriesByType: competition.maxEntriesByType || e.maxEntriesByType,
                },
                allowedMedia
              );
              return {
                ...competition,
                allowedMedia,
                entryQuotaMode: quota.entryQuotaMode,
                maxEntriesTotal: quota.maxEntriesTotal,
                maxEntriesByType: quota.maxEntriesByType,
              };
            })()
          : null;
        const canManage =
          canManageCommunity(access.page, req.user._id) || isEventHost(e, req.user._id);
        return withResolvedEventMedia(
          serializeEvent(e, {
            isRegistered: registeredEventIds.has(eid),
            isWaitlisted: waitlistedEventIds.has(eid),
            joinRequestPending: pendingEventIds.has(eid),
            pendingJoinRequestCount: canManage ? pendingCountByEvent[eid] || 0 : 0,
            registrationStatus: regStatusByEvent[eid] || null,
            isFull: isEventFull(e),
            canManage,
            isCommunityMember: !!access.isMember,
            myTeam: serializeMyTeam(teamByEvent[eid], req.user._id, {
              hasTeamRegistration:
                registeredEventIds.has(eid) ||
                waitlistedEventIds.has(eid) ||
                pendingEventIds.has(eid),
              participationMode: e.participationMode,
              eventStatus: e.status,
            }),
            competition: competitionOut,
          })
        );
      })
    );

    await enrichEventsMyTeams(eventsOut);

    return sendSuccess(res, 200, 'Events', {
      events: eventsOut,
      scope,
      pagination,
    });
  } catch (error) {
    logger.error('listEvents error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to list events');
  }
};

function normalizeCreateIdempotencyKey(raw) {
  const s = String(raw || '').trim().slice(0, 64);
  return s.length >= 8 ? s : '';
}

async function findDuplicateCreateEvent({ pageId, userId, idempotencyKey, title, startsAt }) {
  if (idempotencyKey) {
    const byKey = await CommunityEvent.findOne({
      connectPageId: pageId,
      createdBy: userId,
      createIdempotencyKey: idempotencyKey,
    });
    if (byKey) return byKey;
  }
  const start = startsAt ? new Date(startsAt) : null;
  if (!title || !start || Number.isNaN(start.getTime())) return null;
  return CommunityEvent.findOne({
    connectPageId: pageId,
    createdBy: userId,
    title: String(title).trim().slice(0, 120),
    startsAt: start,
    status: { $ne: 'cancelled' },
    createdAt: { $gte: new Date(Date.now() - 90 * 1000) },
  }).sort({ createdAt: 1 });
}

const createEvent = async (req, res) => {
  try {
    const { pageId } = req.params;
    const page = await loadPage(pageId);
    if (!page) return sendError(res, 'RESOURCE_NOT_FOUND', 'Community not found');
    if (!canManageCommunity(page, req.user._id)) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only owner/admins can create events');
    }

    const {
      title: titleRaw,
      description: descriptionRaw = '',
      startsAt,
      endsAt = null,
      timezone = null,
      location = {},
      coverImage = '',
      maxParticipants: maxParticipantsRaw = null,
      teamSize = null,
      visibility = 'members',
      participationMode = 'individual',
      allowedEntryMedia = 'all',
      entryQuotaMode = 'total',
      maxEntriesTotal = 1,
      maxEntriesByType = undefined,
      templateKey = null,
      hostIds = [],
      registrationOpen = true,
      prizesEnabled = false,
      prizeCurrency = 'INR',
      prizePlaces = [],
      rulesEnabled = false,
      rulesText = '',
      idempotencyKey: idempotencyKeyRaw,
    } = req.body;
    const createIdempotencyKey = normalizeCreateIdempotencyKey(
      idempotencyKeyRaw || req.get('Idempotency-Key')
    );

    if (!titleRaw || !startsAt || !endsAt) {
      return sendError(res, 'VALIDATION_FAILED', 'title, startsAt, and endsAt are required');
    }
    // Validate free-text + capacity BEFORE any chat rooms are created (no orphan rooms on bad input).
    const titleCheck = validateEventTitle(titleRaw);
    if (!titleCheck.ok) return sendError(res, 'VALIDATION_FAILED', titleCheck.error);
    const descriptionCheck = validateEventDescription(descriptionRaw);
    if (!descriptionCheck.ok) return sendError(res, 'VALIDATION_FAILED', descriptionCheck.error);
    const locationCheck = validateEventLocation(location?.address);
    if (!locationCheck.ok) return sendError(res, 'VALIDATION_FAILED', locationCheck.error);
    const maxParticipantsCheck = validateMaxParticipantsInput(maxParticipantsRaw);
    if (!maxParticipantsCheck.ok) {
      return sendError(res, 'VALIDATION_FAILED', maxParticipantsCheck.error);
    }
    const title = titleCheck.value;
    const description = descriptionCheck.value;
    const maxParticipants = maxParticipantsCheck.value;
    const startsAtDate = new Date(startsAt);
    const endsAtDate = new Date(endsAt);
    if (Number.isNaN(startsAtDate.getTime()) || Number.isNaN(endsAtDate.getTime())) {
      return sendError(res, 'VALIDATION_FAILED', 'startsAt and endsAt must be valid dates');
    }
    if (endsAtDate.getTime() <= startsAtDate.getTime()) {
      return sendError(res, 'VALIDATION_FAILED', 'endsAt must be after startsAt');
    }
    const boundsError = validateEventScheduleBounds(startsAtDate, endsAtDate);
    if (boundsError) return sendError(res, 'VALIDATION_FAILED', boundsError);
    // Allow a small clock-skew grace; don't create events that are already "started".
    if (startsAtDate.getTime() < Date.now() - 60_000) {
      return sendError(res, 'VALIDATION_FAILED', 'startsAt must be in the future');
    }
    if (!['individual', 'group', 'both'].includes(participationMode)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid participationMode');
    }
    if (!['public', 'members', 'private'].includes(visibility)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid visibility');
    }
    if (!isValidAllowedMediaInput(allowedEntryMedia)) {
      return sendError(
        res,
        'VALIDATION_FAILED',
        'allowedEntryMedia must be a non-empty list of post, short, long_video, other, and/or quiz'
      );
    }
    const resolvedEntryMedia = normalizeAllowedMedia(allowedEntryMedia);
    if (resolvedEntryMedia.length === 0) {
      return sendError(res, 'VALIDATION_FAILED', 'Select at least one allowed entry type');
    }
    const quizOnly = isQuizOnlyMedia(resolvedEntryMedia);
    const resolvedParticipationMode = quizOnly ? 'individual' : participationMode;
    if (quizOnly && participationMode !== 'individual') {
      // Forced individually — soft coerce rather than hard fail so clients can send stale mode.
    }
    const teamCapacityError = validateTeamCapacity({
      participationMode: resolvedParticipationMode,
      maxParticipants,
      teamSize:
        resolvedParticipationMode === 'individual'
          ? null
          : teamSize != null && teamSize !== ''
            ? teamSize
            : 2,
    });
    if (teamCapacityError) {
      return sendError(res, 'VALIDATION_FAILED', teamCapacityError);
    }
    if (templateKey && !EVENT_TEMPLATE_KEYS.includes(templateKey)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid templateKey');
    }
    const resolvedQuota = normalizeEntryQuota(
      { entryQuotaMode, maxEntriesTotal, maxEntriesByType },
      resolvedEntryMedia
    );
    const prizeSanitized = sanitizePrizeInput(
      { prizesEnabled, prizeCurrency, prizePlaces },
      null
    );
    if (!prizeSanitized.ok) {
      return sendError(res, 'VALIDATION_FAILED', prizeSanitized.error);
    }
    const nextRulesEnabled = !!rulesEnabled;
    const nextRulesText = nextRulesEnabled
      ? String(rulesText || '').trim().slice(0, 4000)
      : '';
    if (nextRulesEnabled) {
      const rulesCheck = validateEventRulesText(nextRulesText);
      if (!rulesCheck.ok) return sendError(res, 'VALIDATION_FAILED', rulesCheck.error);
    }

    const ownerId = ownerIdOf(page);
    const hosts = [
      ...new Set(
        [req.user._id.toString(), ownerId, ...(hostIds || []).map((h) => h.toString())].filter(
          Boolean
        )
      ),
    ].map((id) => new mongoose.Types.ObjectId(id));

    const existing = await findDuplicateCreateEvent({
      pageId,
      userId: req.user._id,
      idempotencyKey: createIdempotencyKey,
      title,
      startsAt,
    });
    if (existing) {
      return sendSuccess(res, 200, 'Event already created', {
        event: await withResolvedEventMedia(serializeEvent(existing)),
        idempotent: true,
      });
    }

    // The two chat rooms are created before the event (the event stores their ids). If anything
    // after this point fails, discard them so a failed create never leaves orphan chats behind.
    let eventChat = null;
    let announceChat = null;
    const discardNewChats = () =>
      Chat.deleteMany({
        _id: { $in: [eventChat?._id, announceChat?._id].filter(Boolean) },
      }).catch((e) => logger.warn('createEvent chat cleanup failed:', e?.message));

    let event;
    try {
      eventChat = await createChatRoom({
        type: 'community_event',
        title: `${title} · Event`,
        connectPageId: pageId,
        participants: hosts,
        ownerId: req.user._id,
        relatedType: 'community_event',
      });

      announceChat = await createChatRoom({
        type: 'community_event_announce',
        title: `${title} · Announcements`,
        connectPageId: pageId,
        participants: hosts,
        ownerId: req.user._id,
        relatedType: 'community_event',
      });

      event = await CommunityEvent.create({
        connectPageId: pageId,
        title,
        description,
        startsAt: startsAtDate,
        endsAt: endsAtDate,
        timezone: normalizeTimeZone(timezone || 'UTC'),
        location: {
          address: locationCheck.value,
          coordinates: {
            latitude: Number(location?.coordinates?.latitude) || 0,
            longitude: Number(location?.coordinates?.longitude) || 0,
          },
        },
        coverImage: normalizeCoverImageInput(coverImage) || '',
        maxParticipants,
        teamSize:
          resolvedParticipationMode === 'individual'
            ? null
            : Math.max(2, Math.min(50, Number(teamSize) || 2)),
        visibility,
        participationMode: resolvedParticipationMode,
        allowedEntryMedia: resolvedEntryMedia,
        entryQuotaMode: resolvedQuota.entryQuotaMode,
        maxEntriesTotal: resolvedQuota.maxEntriesTotal,
        maxEntriesByType: resolvedQuota.maxEntriesByType,
        templateKey: quizOnly ? 'quiz' : templateKey || undefined,
        prizesEnabled: prizeSanitized.value.prizesEnabled,
        prizeCurrency: prizeSanitized.value.prizeCurrency,
        prizePlaces: prizeSanitized.value.prizePlaces,
        rulesEnabled: nextRulesEnabled,
        rulesText: nextRulesText,
        hostIds: hosts,
        createdBy: req.user._id,
        createIdempotencyKey: createIdempotencyKey || undefined,
        registrationOpen: registrationOpen !== false,
        chatId: eventChat._id,
        announcementChatId: announceChat._id,
        status: 'published',
        waitlistCount: 0,
      });
    } catch (createErr) {
      await discardNewChats();
      if (createErr?.code === 11000 && createIdempotencyKey) {
        const raced = await findDuplicateCreateEvent({
          pageId,
          userId: req.user._id,
          idempotencyKey: createIdempotencyKey,
          title,
          startsAt,
        });
        if (raced) {
          return sendSuccess(res, 200, 'Event already created', {
            event: await withResolvedEventMedia(serializeEvent(raced)),
            idempotent: true,
          });
        }
      }
      throw createErr;
    }

    eventChat.relatedEntity = { type: 'community_event', refId: event._id };
    announceChat.relatedEntity = { type: 'community_event', refId: event._id };
    await eventChat.save();
    await announceChat.save();

    // Hosts are NOT auto-registered — they must Register themselves to compete
    // and appear on the points table (participantCount stays 0 until then).

    // Notify active community members (best-effort)
    try {
      const followerCursor = ConnectFollow.find({
        connectPageId: pageId,
        status: 'active',
      })
        .select('followerId')
        .sort({ _id: 1 })
        .lean()
        .cursor();
      const actorName = req.user.fullName || req.user.username || 'A host';
      const body = `${actorName} published ${event.title}`;
      await forEachInChunks(followerCursor, NOTIFY_CHUNK_SIZE, async (followers) => {
        const recipientIds = [
          ...new Set(
            followers
              .map((f) => (f.followerId?._id || f.followerId)?.toString())
              .filter((id) => id && id !== req.user._id.toString())
          ),
        ];
        await notifyCommunityEventOnce({
          type: 'community_event_published',
          fromUser: req.user._id,
          userIds: recipientIds,
          metadata: {
            kind: 'community_event_published',
            connectPageId: pageId.toString(),
            eventId: event._id.toString(),
            pageName: page.name,
            eventTitle: event.title,
            message: `published ${event.title}`,
          },
          title: 'New community event',
          body,
          data: {
            connectPageId: pageId.toString(),
            eventId: event._id.toString(),
            pageName: page.name,
            eventTitle: event.title,
            kind: 'community_event_published',
          },
        });
      });
    } catch (e) {
      logger.warn('createEvent notify failed:', e?.message);
    }

    return sendSuccess(res, 201, 'Event created', {
      event: await withResolvedEventMedia(serializeEvent(event)),
    });
  } catch (error) {
    logger.error('createEvent error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to create event');
  }
};

const getEvent = async (req, res) => {
  try {
    const { eventId } = req.params;
    const event = await CommunityEvent.findById(eventId).lean();
    if (!event || event.status === 'cancelled') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    }
    const access = await assertCommunityMember(event.connectPageId, req.user._id);
    if (access.error) return sendError(res, access.error[0], access.error[1]);
    const pageDoc = access.page;
    // Members-only / private: return a preview so clients can show a join screen
    // instead of a bare 403 "Members only" string.
    if (event.visibility !== 'public' && !access.isMember) {
      const preview = await withResolvedEventMedia(
        serializeEvent(event, {
          canManage: false,
          isRegistered: false,
          isWaitlisted: false,
          joinRequestPending: false,
          pendingJoinRequestCount: 0,
          registrationStatus: null,
          isFull: isEventFull(event),
          isCommunityMember: false,
          requiresMembership: true,
          myTeam: null,
          competition: null,
          page: pageDoc
            ? {
                _id: pageDoc._id,
                name: pageDoc.name,
                profileImage: pageDoc.profileImage || '',
                category: pageDoc.category,
                type: pageDoc.type || 'public',
              }
            : null,
        })
      );
      return sendSuccess(res, 200, 'Event requires community membership', {
        event: preview,
        requiresMembership: true,
      });
    }

    const competition = await CommunityEventCompetition.findOne({ eventId }).lean();
    const myTeam = await CommunityEventTeam.findOne({
      eventId,
      $or: [
        { captainId: req.user._id },
        { memberIds: req.user._id },
        { pendingInviteIds: req.user._id },
        { pendingCommunityApprovalIds: req.user._id },
      ],
      status: { $ne: 'withdrawn' },
    }).lean();
    const myRegistration = await CommunityEventRegistration.findOne({
      eventId,
      status: { $in: ['active', 'waitlisted', 'pending'] },
      $or: [
        { userId: req.user._id },
        ...(myTeam?._id ? [{ teamId: myTeam._id }] : []),
      ],
    }).lean();
    const isRegistered = !!(myRegistration && myRegistration.status === 'active');
    const isWaitlisted = !!(myRegistration && myRegistration.status === 'waitlisted');
    const joinRequestPending = !!(myRegistration && myRegistration.status === 'pending');
    const canManage =
      canManageCommunity(pageDoc, req.user._id) || isEventHost(event, req.user._id);
    const pendingJoinRequestCount = canManage
      ? await CommunityEventRegistration.countDocuments({ eventId, status: 'pending' })
      : 0;

    return sendSuccess(res, 200, 'Event', {
      event: await withResolvedEventMedia(
        serializeEvent(event, {
          canManage,
          isRegistered,
          isWaitlisted,
          joinRequestPending,
          pendingJoinRequestCount,
          registrationStatus: myRegistration?.status || null,
          isFull: isEventFull(event),
          isCommunityMember: !!access.isMember,
          myTeam: await enrichSerializedTeam(
            serializeMyTeam(myTeam, req.user._id, {
              hasTeamRegistration: !!(isRegistered || isWaitlisted || joinRequestPending),
              participationMode: event.participationMode,
              eventStatus: event.status,
            })
          ),
          competition: competition || null,
          // Event cover first on clients; page.profileImage is the community fallback.
          page: pageDoc
            ? {
                _id: pageDoc._id,
                name: pageDoc.name,
                profileImage: pageDoc.profileImage || '',
                category: pageDoc.category,
              }
            : null,
        })
      ),
    });
  } catch (error) {
    logger.error('getEvent error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to load event');
  }
};

const updateEvent = async (req, res) => {
  try {
    const event = await CommunityEvent.findById(req.params.eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    const page = await loadPage(event.connectPageId);
    if (!page || (!canManageCommunity(page, req.user._id) && !isEventHost(event, req.user._id))) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Not allowed');
    }
    const previousMode = event.participationMode || 'individual';
    const previousTeamSize = event.teamSize;
    const previousVisibility = event.visibility;
    const previousRegistrationOpen = event.registrationOpen !== false;
    const previousStatus = event.status;
    const changeBefore = snapshotEvent(event);
    const originalStartsMs = event.startsAt ? new Date(event.startsAt).getTime() : NaN;
    const originalEndsMs = event.endsAt ? new Date(event.endsAt).getTime() : NaN;
    const eventHasStarted =
      Number.isFinite(originalStartsMs) && Date.now() >= originalStartsMs;
    const sameInstant = (aMs, bMs) =>
      Number.isFinite(aMs) && Number.isFinite(bMs) && Math.abs(aMs - bMs) < 1000;

    // After start: schedule + participation shape are frozen (registration/quiz/uploads key off them).
    if (eventHasStarted) {
      if (req.body.startsAt !== undefined) {
        const next = req.body.startsAt ? new Date(req.body.startsAt).getTime() : NaN;
        if (!sameInstant(next, originalStartsMs)) {
          return sendError(
            res,
            'VALIDATION_FAILED',
            'Start and end times can’t be changed after the event has started'
          );
        }
      }
      if (req.body.endsAt !== undefined) {
        const next = req.body.endsAt ? new Date(req.body.endsAt).getTime() : NaN;
        if (!sameInstant(next, originalEndsMs)) {
          return sendError(
            res,
            'VALIDATION_FAILED',
            'Start and end times can’t be changed after the event has started'
          );
        }
      }
      if (req.body.participationMode !== undefined) {
        const nextMode = req.body.participationMode || 'individual';
        if (nextMode !== previousMode) {
          return sendError(
            res,
            'VALIDATION_FAILED',
            'Participation mode can’t be changed after the event has started'
          );
        }
      }
      if (req.body.teamSize !== undefined) {
        const nextSize = req.body.teamSize ? Number(req.body.teamSize) : null;
        const prevSize = previousTeamSize != null ? Number(previousTeamSize) : null;
        if (nextSize !== prevSize) {
          return sendError(
            res,
            'VALIDATION_FAILED',
            'Team size can’t be changed after the event has started'
          );
        }
      }
      if (req.body.allowedEntryMedia !== undefined) {
        if (!isValidAllowedMediaInput(req.body.allowedEntryMedia)) {
          return sendError(
            res,
            'VALIDATION_FAILED',
            'allowedEntryMedia must be a non-empty list of post, short, long_video, other, and/or quiz'
          );
        }
        const nextMedia = normalizeAllowedMedia(req.body.allowedEntryMedia).slice().sort().join(',');
        const prevMedia = normalizeAllowedMedia(event.allowedEntryMedia).slice().sort().join(',');
        if (nextMedia !== prevMedia) {
          return sendError(
            res,
            'VALIDATION_FAILED',
            'Entry types can’t be changed after the event has started'
          );
        }
      }
    }

    const fields = [
      'title',
      'description',
      'startsAt',
      'endsAt',
      'timezone',
      'coverImage',
      'maxParticipants',
      'teamSize',
      'visibility',
      'participationMode',
      'allowedEntryMedia',
      'entryQuotaMode',
      'maxEntriesTotal',
      'maxEntriesByType',
      'templateKey',
      'registrationOpen',
      'status',
      'rulesEnabled',
      'rulesText',
    ];
    for (const key of fields) {
      if (req.body[key] !== undefined) {
        if (key === 'startsAt' || key === 'endsAt') {
          if (eventHasStarted) {
            // Keep originals — already validated as unchanged above.
            continue;
          }
          if (!req.body[key]) {
            event[key] = null;
          } else {
            const parsed = new Date(req.body[key]);
            if (Number.isNaN(parsed.getTime())) {
              return sendError(res, 'VALIDATION_FAILED', `${key} must be a valid date`);
            }
            event[key] = parsed;
          }
        } else if (key === 'title') {
          const titleCheck = validateEventTitle(req.body.title);
          if (!titleCheck.ok) return sendError(res, 'VALIDATION_FAILED', titleCheck.error);
          event.title = titleCheck.value;
        } else if (key === 'description') {
          const descriptionCheck = validateEventDescription(req.body.description);
          if (!descriptionCheck.ok) {
            return sendError(res, 'VALIDATION_FAILED', descriptionCheck.error);
          }
          event.description = descriptionCheck.value;
        } else if (key === 'timezone') {
          event.timezone = normalizeTimeZone(req.body.timezone || event.timezone || 'UTC');
        } else if (key === 'allowedEntryMedia') {
          if (!isValidAllowedMediaInput(req.body[key])) {
            return sendError(
              res,
              'VALIDATION_FAILED',
              'allowedEntryMedia must be a non-empty list of post, short, long_video, other, and/or quiz'
            );
          }
          const resolved = normalizeAllowedMedia(req.body[key]);
          if (resolved.length === 0) {
            return sendError(res, 'VALIDATION_FAILED', 'Select at least one allowed entry type');
          }
          event[key] = resolved;
        } else if (key === 'templateKey') {
          if (req.body[key] && !EVENT_TEMPLATE_KEYS.includes(req.body[key])) {
            return sendError(res, 'VALIDATION_FAILED', 'Invalid templateKey');
          }
          event[key] = req.body[key] || undefined;
        } else if (key === 'maxParticipants') {
          const maxCheck = validateMaxParticipantsInput(req.body.maxParticipants);
          if (!maxCheck.ok) return sendError(res, 'VALIDATION_FAILED', maxCheck.error);
          const registered = event.participantCount || 0;
          if (maxCheck.value != null && maxCheck.value < registered) {
            return sendError(
              res,
              'VALIDATION_FAILED',
              `Max participants can’t be lower than the ${registered} already registered`
            );
          }
          event.maxParticipants = maxCheck.value;
        } else if (key === 'teamSize') {
          event.teamSize = req.body.teamSize ? Number(req.body.teamSize) : null;
        } else if (key === 'coverImage') {
          const nextCover = normalizeCoverImageInput(req.body.coverImage);
          if (nextCover !== undefined) event.coverImage = nextCover;
        } else if (key === 'rulesEnabled') {
          event.rulesEnabled = !!req.body.rulesEnabled;
        } else if (key === 'rulesText') {
          event.rulesText = String(req.body.rulesText || '').slice(0, 4000);
        } else if (
          key === 'entryQuotaMode' ||
          key === 'maxEntriesTotal' ||
          key === 'maxEntriesByType'
        ) {
          // Applied together after the loop via normalizeEntryQuota
        } else {
          event[key] = req.body[key];
        }
      }
    }
    if (req.body.location) {
      const locationCheck = validateEventLocation(req.body.location?.address);
      if (!locationCheck.ok) return sendError(res, 'VALIDATION_FAILED', locationCheck.error);
      event.location = { ...req.body.location, address: locationCheck.value };
    }

    if (
      req.body.prizesEnabled !== undefined ||
      req.body.prizePlaces !== undefined ||
      req.body.prizeCurrency !== undefined
    ) {
      const prizeSanitized = sanitizePrizeInput(
        {
          prizesEnabled:
            req.body.prizesEnabled !== undefined
              ? req.body.prizesEnabled
              : event.prizesEnabled,
          prizeCurrency:
            req.body.prizeCurrency !== undefined
              ? req.body.prizeCurrency
              : event.prizeCurrency,
          prizePlaces:
            req.body.prizePlaces !== undefined ? req.body.prizePlaces : event.prizePlaces,
        },
        {
          prizesEnabled: event.prizesEnabled,
          prizeCurrency: event.prizeCurrency,
          prizePlaces: event.prizePlaces,
        }
      );
      if (!prizeSanitized.ok) {
        return sendError(res, 'VALIDATION_FAILED', prizeSanitized.error);
      }
      event.prizesEnabled = prizeSanitized.value.prizesEnabled;
      event.prizeCurrency = prizeSanitized.value.prizeCurrency;
      event.prizePlaces = prizeSanitized.value.prizePlaces;
    }

    if (isQuizOnlyMedia(event.allowedEntryMedia)) {
      event.participationMode = 'individual';
      event.teamSize = null;
      event.templateKey = 'quiz';
    } else if (event.participationMode === 'individual') {
      event.teamSize = null;
    } else if (!event.teamSize) {
      event.teamSize = 2;
    }

    // Only re-validate rules when the host touched them, so unrelated updates (cancel, close
    // registration…) on events saved before this validation existed are never blocked.
    if (
      event.rulesEnabled &&
      (req.body.rulesEnabled !== undefined || req.body.rulesText !== undefined)
    ) {
      const rulesCheck = validateEventRulesText(event.rulesText);
      if (!rulesCheck.ok) return sendError(res, 'VALIDATION_FAILED', rulesCheck.error);
    }
    if (!event.rulesEnabled) {
      event.rulesText = event.rulesText || '';
    }

    if (!event.startsAt || !event.endsAt) {
      return sendError(res, 'VALIDATION_FAILED', 'startsAt and endsAt are required');
    }
    if (new Date(event.endsAt).getTime() <= new Date(event.startsAt).getTime()) {
      return sendError(res, 'VALIDATION_FAILED', 'endsAt must be after startsAt');
    }
    if (!eventHasStarted && (req.body.startsAt !== undefined || req.body.endsAt !== undefined)) {
      const boundsError = validateEventScheduleBounds(event.startsAt, event.endsAt);
      if (boundsError) return sendError(res, 'VALIDATION_FAILED', boundsError);
    }

    const teamCapacityError = validateTeamCapacity({
      participationMode: event.participationMode,
      maxParticipants: event.maxParticipants,
      teamSize: event.teamSize,
    });
    if (teamCapacityError) {
      return sendError(res, 'VALIDATION_FAILED', teamCapacityError);
    }

    if (
      req.body.entryQuotaMode !== undefined ||
      req.body.maxEntriesTotal !== undefined ||
      req.body.maxEntriesByType !== undefined ||
      req.body.allowedEntryMedia !== undefined
    ) {
      const quota = normalizeEntryQuota(
        {
          entryQuotaMode:
            req.body.entryQuotaMode !== undefined
              ? req.body.entryQuotaMode
              : event.entryQuotaMode,
          maxEntriesTotal:
            req.body.maxEntriesTotal !== undefined
              ? req.body.maxEntriesTotal
              : event.maxEntriesTotal,
          maxEntriesByType:
            req.body.maxEntriesByType !== undefined
              ? req.body.maxEntriesByType
              : event.maxEntriesByType,
        },
        event.allowedEntryMedia
      );
      event.entryQuotaMode = quota.entryQuotaMode;
      event.maxEntriesTotal = quota.maxEntriesTotal;
      event.maxEntriesByType = quota.maxEntriesByType;
    }

    await event.save();

    // Keep competition media + quota rules in sync when host changes event settings
    if (
      req.body.allowedEntryMedia !== undefined ||
      req.body.entryQuotaMode !== undefined ||
      req.body.maxEntriesTotal !== undefined ||
      req.body.maxEntriesByType !== undefined
    ) {
      await CommunityEventCompetition.updateOne(
        { eventId: event._id },
        {
          $set: {
            allowedMedia: normalizeAllowedMedia(event.allowedEntryMedia),
            entryQuotaMode: event.entryQuotaMode,
            maxEntriesTotal: event.maxEntriesTotal,
            maxEntriesByType: event.maxEntriesByType,
          },
        }
      );
    }

    // Pre-start schedule edits: drop competition overlay windows so they follow the event.
    if (!eventHasStarted) {
      const nextStartsMs = event.startsAt ? new Date(event.startsAt).getTime() : NaN;
      const nextEndsMs = event.endsAt ? new Date(event.endsAt).getTime() : NaN;
      const scheduleChanged =
        !sameInstant(nextStartsMs, originalStartsMs) || !sameInstant(nextEndsMs, originalEndsMs);
      if (scheduleChanged) {
        await CommunityEventCompetition.updateOne(
          { eventId: event._id },
          { $set: { startsAt: null, endsAt: null } }
        );
      }
    }

    let participationReconcile = null;
    try {
      participationReconcile = await reconcileEventParticipationChange({
        event,
        page,
        actorUser: req.user,
        previousMode,
        previousTeamSize,
        previousVisibility,
        previousRegistrationOpen,
        previousStatus,
      });
    } catch (reconcileErr) {
      logger.warn('reconcileEventParticipationChange failed:', reconcileErr?.message);
    }

    await announceEventChanges({
      event,
      page,
      actorUser: req.user,
      before: changeBefore,
      hasStarted: eventHasStarted,
    });

    return sendSuccess(res, 200, 'Event updated', {
      event: await withResolvedEventMedia(serializeEvent(event)),
      participationReconcile,
    });
  } catch (error) {
    logger.error('updateEvent error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to update event');
  }
};

const registerForEvent = async (req, res) => {
  try {
    const { eventId } = req.params;
    const event = await CommunityEvent.findById(eventId);
    if (!event || event.status === 'cancelled') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    }
    if (isEventRegistrationClosed(event)) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', REGISTRATION_CLOSED_MESSAGE);
    }
    if (!event.registrationOpen) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'Registration is closed');
    }
    const page = await loadPage(event.connectPageId);
    if (!page || page.status !== 'active') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Community not found');
    }
    const membership = await ensureMemberForEventParticipation({
      page,
      userId: req.user._id,
      event,
    });
    if (!membership.ok) {
      return sendError(res, membership.code, membership.message);
    }
    if (!canRegisterSoloForEvent(event.participationMode)) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'This event requires team registration');
    }

    // both-mode: individual XOR team — block solo if already on / invited to a team
    const linkedTeam = await CommunityEventTeam.findOne({
      eventId,
      status: { $ne: 'withdrawn' },
      $or: [
        { captainId: req.user._id },
        { memberIds: req.user._id },
        { pendingInviteIds: req.user._id },
        { pendingCommunityApprovalIds: req.user._id },
      ],
    }).select(
      'isComplete expectedSize memberIds pendingInviteIds pendingCommunityApprovalIds name captainId'
    );
    if (linkedTeam) {
      const pendingOnly = (linkedTeam.pendingInviteIds || []).some(
        (id) => String(id) === req.user._id.toString()
      ) &&
        !(linkedTeam.memberIds || []).some((id) => String(id) === req.user._id.toString()) &&
        String(linkedTeam.captainId) !== req.user._id.toString();
      const communityPendingOnly = (linkedTeam.pendingCommunityApprovalIds || []).some(
        (id) => String(id) === req.user._id.toString()
      ) &&
        !(linkedTeam.memberIds || []).some((id) => String(id) === req.user._id.toString()) &&
        String(linkedTeam.captainId) !== req.user._id.toString();
      if (pendingOnly) {
        return sendError(
          res,
          'BUSINESS_INVALID_OPERATION',
          `You have a pending invite to team “${linkedTeam.name || 'Team'}”. Accept or decline it before registering as an individual.`
        );
      }
      if (communityPendingOnly) {
        return sendError(
          res,
          'BUSINESS_INVALID_OPERATION',
          `You’re waiting on community approval for team “${linkedTeam.name || 'Team'}”. Wait for approval or leave that team before registering as an individual.`
        );
      }
      if (!computeTeamComplete(linkedTeam)) {
        const expected = Math.max(2, Number(linkedTeam.expectedSize) || 2);
        const members = Array.isArray(linkedTeam.memberIds) ? linkedTeam.memberIds.length : 0;
        return sendError(
          res,
          'BUSINESS_INVALID_OPERATION',
          `You’re on team “${linkedTeam.name || 'Team'}” (${members}/${expected}). Wait until everyone accepts — or leave the team to register as an individual.`
        );
      }
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        `You’re already on team “${linkedTeam.name || 'Team'}” for this event. Leave that team to register as an individual.`
      );
    }

    const existing = await CommunityEventRegistration.findOne({
      eventId,
      userId: req.user._id,
      status: { $in: ['active', 'waitlisted', 'pending'] },
    });
    if (existing) {
      // Self-heal: ensure active registrants are on event chats even if a prior join missed it
      if (existing.status === 'active') {
        await addUserToEventChats(event, req.user._id);
      }
      if (existing.status === 'pending') {
        return sendSuccess(res, 200, 'Join request already pending', {
          registration: existing,
          isWaitlisted: false,
          isRegistered: false,
          joinRequestPending: true,
        });
      }
      return sendSuccess(res, 200, existing.status === 'waitlisted' ? 'Already waitlisted' : 'Already registered', {
        registration: existing,
        isWaitlisted: existing.status === 'waitlisted',
        isRegistered: existing.status === 'active',
        joinRequestPending: false,
      });
    }

    // Private events require host Accept/Deny before a seat or chat access is granted.
    if (event.visibility === 'private') {
      const priorPrivate = await CommunityEventRegistration.findOne({
        eventId,
        userId: req.user._id,
        status: { $in: ['cancelled', 'rejected'] },
      });
      let pendingReg;
      if (priorPrivate) {
        priorPrivate.status = 'pending';
        priorPrivate.mode = 'individual';
        priorPrivate.teamId = null;
        priorPrivate.reviewedBy = null;
        priorPrivate.reviewedAt = null;
        await priorPrivate.save();
        pendingReg = priorPrivate;
      } else {
        pendingReg = await CommunityEventRegistration.create({
          eventId,
          connectPageId: event.connectPageId,
          mode: 'individual',
          userId: req.user._id,
          status: 'pending',
        });
      }
      try {
        await notifyEventJoinRequest({
          event,
          page: membership.page,
          fromUser: req.user,
          registrationId: pendingReg._id,
        });
      } catch (e) {
        logger.warn('registerForEvent private notify failed:', e?.message);
      }
      return sendSuccess(res, 201, 'Join request sent', {
        registration: pendingReg,
        isRegistered: false,
        isWaitlisted: false,
        joinRequestPending: true,
      });
    }

    // Reactivate a prior cancellation if a seat is free; otherwise waitlist
    const prior = await CommunityEventRegistration.findOne({
      eventId,
      userId: req.user._id,
      status: { $in: ['cancelled', 'rejected'] },
    });

    // Atomically claim a seat; if the event is full, claim a waitlist slot instead
    let nextStatus = 'active';
    let claimedEvent = await claimActiveSeat(event._id);
    if (!claimedEvent) {
      nextStatus = 'waitlisted';
      claimedEvent = await claimWaitlistSlot(event._id);
    }
    const releaseClaim = () =>
      (nextStatus === 'active' ? releaseActiveSeat(event._id) : releaseWaitlistSlot(event._id)).catch(
        () => null
      );

    let registration;
    try {
      if (prior) {
        prior.status = nextStatus;
        prior.mode = 'individual';
        prior.teamId = null;
        prior.reviewedBy = null;
        prior.reviewedAt = null;
        await prior.save();
        registration = prior;
      } else {
        registration = await CommunityEventRegistration.create({
          eventId,
          connectPageId: event.connectPageId,
          mode: 'individual',
          userId: req.user._id,
          status: nextStatus,
        });
      }
    } catch (regErr) {
      await releaseClaim();
      if (regErr && regErr.code === 11000) {
        // Concurrent duplicate request — report the registration that won the race
        const raced = await CommunityEventRegistration.findOne({
          eventId,
          userId: req.user._id,
          status: { $in: ['active', 'waitlisted', 'pending'] },
        });
        if (raced) {
          return sendSuccess(
            res,
            200,
            raced.status === 'pending'
              ? 'Join request already pending'
              : raced.status === 'waitlisted'
                ? 'Already waitlisted'
                : 'Already registered',
            {
              registration: raced,
              isWaitlisted: raced.status === 'waitlisted',
              isRegistered: raced.status === 'active',
              joinRequestPending: raced.status === 'pending',
            }
          );
        }
      }
      throw regErr;
    }
    syncEventCounts(event, claimedEvent);

    if (nextStatus === 'active') {
      await addUserToEventChats(event, req.user._id);
      return sendSuccess(res, 201, 'Registered', {
        registration,
        isRegistered: true,
        isWaitlisted: false,
        joinRequestPending: false,
      });
    }

    return sendSuccess(res, 201, 'Added to waitlist', {
      registration,
      isRegistered: false,
      isWaitlisted: true,
      joinRequestPending: false,
    });
  } catch (error) {
    logger.error('registerForEvent error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to register');
  }
};

const leaveEvent = async (req, res) => {
  try {
    const { eventId } = req.params;
    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');

    const myTeamIds = (
      await CommunityEventTeam.find({
        eventId,
        $or: [{ captainId: req.user._id }, { memberIds: req.user._id }],
        status: { $ne: 'withdrawn' },
      })
        .select('_id')
        .lean()
    ).map((t) => t._id);

    // Atomically cancel (returns the pre-update doc) so a double-leave can't double-decrement
    const registration = await CommunityEventRegistration.findOneAndUpdate(
      {
        eventId,
        status: { $in: ['active', 'waitlisted', 'pending'] },
        $or: [
          { userId: req.user._id },
          ...(myTeamIds.length ? [{ teamId: { $in: myTeamIds } }] : []),
        ],
      },
      { $set: { status: 'cancelled' } },
      { new: false }
    );
    if (!registration) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'You are not registered for this event');
    }

    const wasActive = registration.status === 'active';
    const wasWaitlisted = registration.status === 'waitlisted';
    const wasPending = registration.status === 'pending';

    if (wasActive) {
      const released = await releaseActiveSeat(event._id);
      syncEventCounts(event, released);
      await promoteNextWaitlisted(event);
    } else if (wasWaitlisted) {
      const released = await releaseWaitlistSlot(event._id);
      syncEventCounts(event, released);
    }

    return sendSuccess(res, 200, wasPending ? 'Join request cancelled' : 'Left event', {
      event: serializeEvent(event),
    });
  } catch (error) {
    logger.error('leaveEvent error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to leave event');
  }
};

const createEventTeam = async (req, res) => {
  try {
    const { eventId } = req.params;
    const { name, expectedSize, memberIds = [], logo = '' } = req.body;
    const teamLogo =
      typeof logo === 'string' && logo.trim() && !/^https?:\/\//i.test(logo.trim())
        ? logo.trim().slice(0, 2000)
        : typeof logo === 'string' && /^https?:\/\//i.test(logo.trim())
          ? logo.trim().slice(0, 2000)
          : '';
    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    if (isEventRegistrationClosed(event)) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', REGISTRATION_CLOSED_MESSAGE);
    }
    const pageForTeam = await loadPage(event.connectPageId);
    if (!pageForTeam || pageForTeam.status !== 'active') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Community not found');
    }
    const teamMembership = await ensureMemberForEventParticipation({
      page: pageForTeam,
      userId: req.user._id,
      event,
    });
    if (!teamMembership.ok) {
      return sendError(res, teamMembership.code, teamMembership.message);
    }

    let activeTeamCount = 0;
    if (event.maxParticipants) {
      activeTeamCount = await CommunityEventTeam.countDocuments({
        eventId,
        status: { $in: ['forming', 'active'] },
      });
    }

    const payload = validateCreateEventTeamPayload({
      name,
      participationMode: event.participationMode,
      eventTeamSize: event.teamSize,
      expectedSize,
      captainId: req.user._id,
      memberIds,
      maxParticipants: event.maxParticipants,
      activeTeamCount,
      registrationOpen: event.registrationOpen !== false,
    });
    if (!payload.ok) {
      return sendError(res, payload.code, payload.message);
    }
    const { teamName, size, inviteIds } = payload;

    // both-mode: cannot start a team while registered as an individual
    const soloReg = await CommunityEventRegistration.findOne({
      eventId,
      userId: req.user._id,
      mode: { $ne: 'team' },
      status: { $in: ['active', 'waitlisted', 'pending'] },
    }).select('_id status');
    if (soloReg) {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        soloReg.status === 'pending'
          ? 'Cancel your individual join request before creating a team.'
          : 'Leave your individual registration before creating a team. Pick one path: individual or team.'
      );
    }

    const alreadyOnTeam = await CommunityEventTeam.findOne({
      eventId,
      status: { $ne: 'withdrawn' },
      $or: [{ captainId: req.user._id }, { memberIds: req.user._id }, { pendingInviteIds: req.user._id }, { pendingCommunityApprovalIds: req.user._id }],
    }).select('_id name status');
    if (alreadyOnTeam) {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        alreadyOnTeam.status === 'forming'
          ? `You’re already forming “${alreadyOnTeam.name || 'a team'}”. Cancel or replace pending invites there instead of creating another team.`
          : `You’re already on “${alreadyOnTeam.name || 'a team'}” for this event.`
      );
    }

    for (const mid of inviteIds) {
      if (!mongoose.Types.ObjectId.isValid(mid)) {
        return sendError(res, 'VALIDATION_FAILED', 'Invalid teammate id');
      }
      const inviteeUser = await User.findById(mid).select('_id').lean();
      if (!inviteeUser) {
        return sendError(
          res,
          'BUSINESS_INVALID_OPERATION',
          'Only existing Taatom users can be invited as team members'
        );
      }
      const busy = await CommunityEventTeam.findOne({
        eventId,
        status: { $ne: 'withdrawn' },
        $or: [
          { captainId: mid },
          { memberIds: mid },
          { pendingInviteIds: mid },
          { pendingCommunityApprovalIds: mid },
        ],
      }).select('_id');
      if (busy) {
        return sendError(
          res,
          'BUSINESS_INVALID_OPERATION',
          'One or more invitees are already on another team for this event'
        );
      }
      const inviteeSolo = await CommunityEventRegistration.findOne({
        eventId,
        userId: mid,
        mode: { $ne: 'team' },
        status: { $in: ['active', 'waitlisted', 'pending'] },
      }).select('_id');
      if (inviteeSolo) {
        return sendError(
          res,
          'BUSINESS_INVALID_OPERATION',
          'One or more invitees already registered as individuals — they must leave that registration first'
        );
      }
    }

    const teamChat = await createChatRoom({
      type: 'community_event_team',
      title: `${teamName} · ${event.title}`,
      connectPageId: event.connectPageId,
      participants: [req.user._id],
      ownerId: req.user._id,
      relatedType: 'community_event_team',
    });

    const team = await CommunityEventTeam.create({
      eventId,
      connectPageId: event.connectPageId,
      name: teamName,
      logo: teamLogo,
      captainId: req.user._id,
      memberIds: [req.user._id],
      expectedSize: size,
      pendingInviteIds: inviteIds.map((id) => new mongoose.Types.ObjectId(id)),
      pendingCommunityApprovalIds: [],
      isComplete: false,
      teamChatId: teamChat._id,
      status: 'forming',
    });

    teamChat.relatedEntity = { type: 'community_event_team', refId: team._id };
    await teamChat.save();

    try {
      await sendTeamInviteNotifications({
        team,
        event,
        page: teamMembership.page,
        fromUser: req.user,
        inviteIds,
      });
    } catch (_) {
      /* non-critical */
    }

    return sendSuccess(res, 201, 'Team created', { team });
  } catch (error) {
    logger.error('createEventTeam error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to create team');
  }
};

const acceptTeamInvite = async (req, res) => {
  try {
    const { teamId } = req.params;
    const team = await CommunityEventTeam.findById(teamId);
    if (!team || team.status === 'withdrawn') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Team not found');
    }
    const uid = req.user._id.toString();
    const pending = (team.pendingInviteIds || []).some((id) => id && id.toString() === uid);
    if (!pending) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'No pending invite');
    }

    const inviteEvent = await CommunityEvent.findById(team.eventId).select(
      'startsAt status title visibility chatId announcementChatId connectPageId participationMode'
    );
    if (!inviteEvent || inviteEvent.status === 'cancelled') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    }
    if (inviteEvent.participationMode === 'individual') {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        'This event is now individual only — team invites are no longer valid. Register solo instead.'
      );
    }
    if (isEventRegistrationClosed(inviteEvent)) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', REGISTRATION_CLOSED_MESSAGE);
    }

    const page = await loadPage(team.connectPageId);
    if (!page || page.status !== 'active') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Community not found');
    }

    const communityGate = await ensureCommunityAccessForTeamInvite({
      page,
      userId: req.user._id,
      fromUser: req.user,
    });
    if (!communityGate.ok) {
      return sendError(res, communityGate.code, communityGate.message);
    }

    // Drop from pending invites either way
    team.pendingInviteIds = (team.pendingInviteIds || []).filter((id) => id.toString() !== uid);

    if (!communityGate.ready) {
      // Waiting on community admin approval — occupy a roster slot without joining yet
      if (!(team.pendingCommunityApprovalIds || []).some((id) => String(id) === uid)) {
        team.pendingCommunityApprovalIds = team.pendingCommunityApprovalIds || [];
        team.pendingCommunityApprovalIds.push(req.user._id);
      }
      team.isComplete = false;
      team.status = 'forming';
      await team.save();

      await Notification.updateMany(
        {
          type: 'community_event_team_invite',
          toUser: req.user._id,
          $or: [{ 'metadata.teamId': String(team._id) }, { 'metadata.teamId': team._id }],
          'metadata.inviteDecision': { $nin: ['accepted', 'rejected', 'cancelled', 'expired'] },
        },
        {
          $set: {
            isRead: true,
            'metadata.inviteStatus': 'pending_community',
            'metadata.inviteDecision': 'accepted',
            'metadata.communityApprovalPending': true,
          },
        }
      ).catch(() => null);

      await cancelIndividualRegsForUsers(team.eventId, [req.user._id]);

      return sendSuccess(res, 200, 'Invite accepted — waiting for community approval', {
        team: serializeMyTeam(team, req.user._id),
        communityApprovalPending: true,
        isRegistered: false,
      });
    }

    if (!(team.memberIds || []).some((id) => id.toString() === uid)) {
      team.memberIds.push(req.user._id);
    }
    team.pendingCommunityApprovalIds = (team.pendingCommunityApprovalIds || []).filter(
      (id) => String(id) !== uid
    );
    team.isComplete = computeTeamComplete(team);
    // Stay forming until captain joins competition — do not auto-register
    team.status = 'forming';
    await team.save();

    await cancelIndividualRegsForUsers(team.eventId, [req.user._id]);

    await Notification.updateMany(
      {
        type: 'community_event_team_invite',
        toUser: req.user._id,
        $or: [{ 'metadata.teamId': String(team._id) }, { 'metadata.teamId': team._id }],
        'metadata.inviteDecision': { $nin: ['accepted', 'rejected', 'cancelled', 'expired'] },
      },
      {
        $set: {
          isRead: true,
          'metadata.inviteStatus': 'accepted',
          'metadata.inviteDecision': 'accepted',
          'metadata.communityApprovalPending': false,
        },
      }
    ).catch(() => null);

    if (team.teamChatId) {
      await Chat.findByIdAndUpdate(team.teamChatId, {
        $addToSet: { participants: req.user._id },
      });
    }

    const teamPayload = serializeMyTeam(team, req.user._id);
    return sendSuccess(res, 200, team.isComplete ? 'Joined team — ready for Join Competition' : 'Joined team', {
      team: teamPayload,
      communityApprovalPending: false,
      isRegistered: false,
      canJoinCompetition: !!teamPayload?.canJoinCompetition,
    });
  } catch (error) {
    logger.error('acceptTeamInvite error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to accept invite');
  }
};

const declineTeamInvite = async (req, res) => {
  try {
    const { teamId } = req.params;
    const team = await CommunityEventTeam.findById(teamId);
    if (!team || team.status === 'withdrawn') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Team not found');
    }
    const pending = (team.pendingInviteIds || []).some(
      (id) => id && id.toString() === req.user._id.toString()
    );
    if (!pending) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'No pending invite');
    }

    team.pendingInviteIds = (team.pendingInviteIds || []).filter(
      (id) => id.toString() !== req.user._id.toString()
    );
    team.isComplete = computeTeamComplete(team);
    if (!team.isComplete && team.status !== 'withdrawn') {
      team.status = 'forming';
    }
    await team.save();

    await expireTeamInviteNotifications({
      teamId: team._id,
      inviteeIds: [req.user._id],
      reason: 'declined',
    });

    return sendSuccess(res, 200, 'Invite declined', {
      team: serializeMyTeam(team, req.user._id),
    });
  } catch (error) {
    logger.error('declineTeamInvite error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to decline invite');
  }
};

/**
 * Cancel one or all pending invites (captain who sent them only).
 * Body: { userId?: string } — omit userId to cancel every pending invite.
 * Also clears pendingCommunityApprovalIds for the same target(s).
 */
const cancelTeamInvite = async (req, res) => {
  try {
    const { teamId } = req.params;
    const { userId: targetUserId } = req.body || {};
    const team = await CommunityEventTeam.findById(teamId);
    if (!team || team.status === 'withdrawn') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Team not found');
    }

    const event = await CommunityEvent.findById(team.eventId).select(
      'startsAt status registrationOpen title'
    );
    if (!event || event.status === 'cancelled') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    }
    if (isEventRegistrationClosed(event)) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', REGISTRATION_CLOSED_MESSAGE);
    }
    if (event.registrationOpen === false) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'Registration is closed');
    }

    if (team.isComplete || computeTeamComplete(team)) {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        'Team is already complete — invites cannot be cancelled'
      );
    }

    if (!canCaptainManageInvites({ captainId: team.captainId, userId: req.user._id })) {
      return sendError(
        res,
        'BUSINESS_INSUFFICIENT_PERMISSIONS',
        'Only the team creator who sent the invite can cancel it'
      );
    }

    const page = await loadPage(team.connectPageId);
    const pendingBefore = (team.pendingInviteIds || []).map((id) => String(id));
    const pendingCommunityBefore = (team.pendingCommunityApprovalIds || []).map((id) =>
      String(id)
    );
    if (!pendingBefore.length && !pendingCommunityBefore.length) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'No pending invites to cancel');
    }

    let cancelledIds;
    if (targetUserId) {
      const tid = String(targetUserId);
      const inInvite = pendingBefore.includes(tid);
      const inCommunity = pendingCommunityBefore.includes(tid);
      if (!inInvite && !inCommunity) {
        return sendError(res, 'BUSINESS_INVALID_OPERATION', 'That user has no pending invite');
      }
      cancelledIds = [tid];
      if (inInvite) {
        team.pendingInviteIds = (team.pendingInviteIds || []).filter((id) => String(id) !== tid);
      }
      if (inCommunity) {
        team.pendingCommunityApprovalIds = (team.pendingCommunityApprovalIds || []).filter(
          (id) => String(id) !== tid
        );
      }
    } else {
      cancelledIds = [...new Set([...pendingBefore, ...pendingCommunityBefore])];
      team.pendingInviteIds = [];
      team.pendingCommunityApprovalIds = [];
    }

    team.isComplete = false;
    team.status = 'forming';
    await team.save();

    await expireTeamInviteNotifications({
      teamId: team._id,
      inviteeIds: cancelledIds,
      reason: 'cancelled',
    });

    try {
      const actorName = req.user.fullName || req.user.username || 'Someone';
      const teamName = team.name || 'Team';
      const body = `${actorName} cancelled your invite to team ${teamName}${
        event?.title ? ` for ${event.title}` : ''
      }`;
      await notifyCommunityEventOnce({
        type: 'community_event_team_invite',
        fromUser: req.user._id,
        userIds: cancelledIds,
        matchFromUser: true,
        metadata: {
          kind: 'community_event_team_invite',
          inviteStatus: 'cancelled',
          inviteDecision: 'cancelled',
          connectPageId: String(team.connectPageId),
          eventId: String(team.eventId),
          teamId: String(team._id),
          pageName: page?.name,
          eventTitle: event?.title,
          teamName,
          message: `cancelled your invite to team ${teamName}`,
        },
        title: 'Team invite cancelled',
        body,
        data: {
          inviteStatus: 'cancelled',
          inviteDecision: 'cancelled',
          connectPageId: String(team.connectPageId),
          eventId: String(team.eventId),
          teamId: String(team._id),
          pageName: page?.name,
          eventTitle: event?.title,
          teamName,
          kind: 'community_event_team_invite',
        },
        dedupeHours: 1,
      });
    } catch (_) {
      /* non-critical */
    }

    return sendSuccess(res, 200, 'Invite cancelled', {
      team: await enrichSerializedTeam(serializeMyTeam(team, req.user._id)),
      cancelledUserIds: cancelledIds,
    });
  } catch (error) {
    logger.error('cancelTeamInvite error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to cancel invite');
  }
};

/**
 * Replace pending invites with a fresh set. Old pending invites expire.
 * Body: { memberIds: string[] } — must equal open slots (expected − members).
 */
const replaceTeamInvites = async (req, res) => {
  try {
    const { teamId } = req.params;
    const { memberIds = [] } = req.body || {};
    const team = await CommunityEventTeam.findById(teamId);
    if (!team || team.status === 'withdrawn') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Team not found');
    }

    if (!canCaptainManageInvites({ captainId: team.captainId, userId: req.user._id })) {
      return sendError(
        res,
        'BUSINESS_INSUFFICIENT_PERMISSIONS',
        'Only the team creator who sent the invites can replace them'
      );
    }

    const payload = validateReplaceTeamInvitesPayload({
      team,
      memberIds,
      actorId: req.user._id,
    });
    if (!payload.ok) {
      return sendError(res, payload.code, payload.message);
    }
    const { inviteIds } = payload;

    const event = await CommunityEvent.findById(team.eventId);
    if (!event || event.status === 'cancelled') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    }
    if (isEventRegistrationClosed(event)) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', REGISTRATION_CLOSED_MESSAGE);
    }
    if (event.registrationOpen === false) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'Registration is closed');
    }

    const page = await loadPage(team.connectPageId);

    for (const mid of inviteIds) {
      if (!mongoose.Types.ObjectId.isValid(mid)) {
        return sendError(res, 'VALIDATION_FAILED', 'Invalid teammate id');
      }
      const inviteeUser = await User.findById(mid).select('_id').lean();
      if (!inviteeUser) {
        return sendError(
          res,
          'BUSINESS_INVALID_OPERATION',
          'Only existing Taatom users can be invited as team members'
        );
      }
      const busy = await CommunityEventTeam.findOne({
        eventId: team.eventId,
        _id: { $ne: team._id },
        status: { $ne: 'withdrawn' },
        $or: [
          { captainId: mid },
          { memberIds: mid },
          { pendingInviteIds: mid },
          { pendingCommunityApprovalIds: mid },
        ],
      }).select('_id');
      if (busy) {
        return sendError(
          res,
          'BUSINESS_INVALID_OPERATION',
          'One or more invitees are already on another team for this event'
        );
      }
      const inviteeSolo = await CommunityEventRegistration.findOne({
        eventId: team.eventId,
        userId: mid,
        mode: { $ne: 'team' },
        status: { $in: ['active', 'waitlisted', 'pending'] },
      }).select('_id');
      if (inviteeSolo) {
        return sendError(
          res,
          'BUSINESS_INVALID_OPERATION',
          'One or more invitees already registered as individuals — they must leave that registration first'
        );
      }
    }

    const oldPending = (team.pendingInviteIds || []).map((id) => String(id));
    await expireTeamInviteNotifications({
      teamId: team._id,
      inviteeIds: oldPending,
      reason: 'expired',
    });

    team.pendingInviteIds = inviteIds.map((id) => new mongoose.Types.ObjectId(id));
    team.isComplete = false;
    team.status = 'forming';
    await team.save();

    try {
      await sendTeamInviteNotifications({
        team,
        event,
        page,
        fromUser: req.user,
        inviteIds,
      });
    } catch (_) {
      /* non-critical */
    }

    return sendSuccess(res, 200, 'Invites updated', {
      team: await enrichSerializedTeam(serializeMyTeam(team, req.user._id)),
      expiredUserIds: oldPending,
      inviteIds,
    });
  } catch (error) {
    logger.error('replaceTeamInvites error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to update invites');
  }
};

/**
 * Captain finalizes group registration after the full roster has accepted
 * (and any community approvals landed).
 */
const joinCompetitionForTeam = async (req, res) => {
  try {
    const { teamId } = req.params;
    const team = await CommunityEventTeam.findById(teamId);
    if (!team || team.status === 'withdrawn') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Team not found');
    }
    if (!canCaptainManageInvites({ captainId: team.captainId, userId: req.user._id })) {
      return sendError(
        res,
        'BUSINESS_INSUFFICIENT_PERMISSIONS',
        'Only the team creator can join the competition for the group'
      );
    }

    const event = await CommunityEvent.findById(team.eventId);
    if (!event || event.status === 'cancelled') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    }
    if (isEventRegistrationClosed(event)) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', REGISTRATION_CLOSED_MESSAGE);
    }
    if (event.registrationOpen === false) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'Registration is closed');
    }

    if (!canTeamJoinCompetition(team)) {
      const pendingInvites = (team.pendingInviteIds || []).length;
      const pendingCommunity = (team.pendingCommunityApprovalIds || []).length;
      let reason =
        'All team members must accept their invitations before you can join the competition.';
      if (pendingCommunity > 0) {
        reason =
          'Waiting for community admin approval for one or more teammates before you can join the competition.';
      } else if (pendingInvites > 0) {
        reason =
          'Waiting for all invited teammates to accept before you can join the competition.';
      }
      return sendError(res, 'BUSINESS_INVALID_OPERATION', reason);
    }

    const page = await loadPage(team.connectPageId);
    const result = await finalizeTeamCompetitionRegistration({
      team,
      event,
      page,
      actorUser: req.user,
    });

    return sendSuccess(
      res,
      result.already ? 200 : 201,
      result.joinRequestPending
        ? 'Joined competition — waiting for host approval'
        : result.already
          ? 'Already registered for the competition'
          : 'Group joined the competition',
      {
        team: serializeMyTeam(team, req.user._id, { hasTeamRegistration: true }),
        registration: result.registration,
        isRegistered: result.isRegistered,
        joinRequestPending: result.joinRequestPending,
      }
    );
  } catch (error) {
    logger.error('joinCompetitionForTeam error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to join competition');
  }
};

/**
 * Withdraw a forming team (captain / community admin) so members can switch to individual
 * on both-mode events, or recreate a team. Expires pending invites.
 */
const withdrawEventTeam = async (req, res) => {
  try {
    const { teamId } = req.params;
    const team = await CommunityEventTeam.findById(teamId);
    if (!team || team.status === 'withdrawn') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Team not found');
    }

    const page = await loadPage(team.connectPageId);
    const isCaptain = String(team.captainId) === req.user._id.toString();
    const isAdmin = canManageCommunity(page, req.user._id);
    if (!isCaptain && !isAdmin) {
      return sendError(
        res,
        'BUSINESS_INSUFFICIENT_PERMISSIONS',
        'Only the team creator or a community admin can withdraw this team'
      );
    }

    if (computeTeamComplete(team) || team.isComplete) {
      const teamReg = await CommunityEventRegistration.findOne({
        eventId: team.eventId,
        teamId: team._id,
        status: { $in: ['active', 'pending', 'waitlisted'] },
      });
      if (teamReg) {
        return sendError(
          res,
          'BUSINESS_INVALID_OPERATION',
          'This team is already registered. Leave the event instead of withdrawing the team.'
        );
      }
    }

    const pendingIds = [
      ...(team.pendingInviteIds || []).map((id) => String(id)),
      ...(team.pendingCommunityApprovalIds || []).map((id) => String(id)),
    ];
    team.pendingInviteIds = [];
    team.pendingCommunityApprovalIds = [];
    team.isComplete = false;
    team.status = 'withdrawn';
    await team.save();

    await expireTeamInviteNotifications({
      teamId: team._id,
      inviteeIds: pendingIds,
      reason: 'cancelled',
    });

    return sendSuccess(res, 200, 'Team withdrawn', {
      team: serializeMyTeam(team, req.user._id),
      participationPaths: participationPathsForEvent(
        (await CommunityEvent.findById(team.eventId).select('participationMode').lean())
          ?.participationMode
      ),
    });
  } catch (error) {
    logger.error('withdrawEventTeam error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to withdraw team');
  }
};

/**
 * Leave a forming team as a non-captain member (free to register solo on both-mode).
 */
const leaveEventTeam = async (req, res) => {
  try {
    const { teamId } = req.params;
    const team = await CommunityEventTeam.findById(teamId);
    if (!team || team.status === 'withdrawn') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Team not found');
    }
    if (String(team.captainId) === req.user._id.toString()) {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        'Team creators should withdraw the team instead of leaving'
      );
    }

    const uid = req.user._id.toString();
    const wasMember = (team.memberIds || []).some((id) => String(id) === uid);
    const wasPending = (team.pendingInviteIds || []).some((id) => String(id) === uid);
    const wasCommunityPending = (team.pendingCommunityApprovalIds || []).some(
      (id) => String(id) === uid
    );
    if (!wasMember && !wasPending && !wasCommunityPending) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'You are not on this team');
    }

    const teamReg = await CommunityEventRegistration.findOne({
      eventId: team.eventId,
      teamId: team._id,
      status: { $in: ['active', 'pending', 'waitlisted'] },
    }).select('_id');
    if (teamReg) {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        'This team is already registered. Leave the event registration instead.'
      );
    }

    team.memberIds = (team.memberIds || []).filter((id) => String(id) !== uid);
    team.pendingInviteIds = (team.pendingInviteIds || []).filter((id) => String(id) !== uid);
    team.pendingCommunityApprovalIds = (team.pendingCommunityApprovalIds || []).filter(
      (id) => String(id) !== uid
    );
    team.isComplete = false;
    team.status = 'forming';
    await team.save();

    if (wasPending || wasCommunityPending) {
      await expireTeamInviteNotifications({
        teamId: team._id,
        inviteeIds: [req.user._id],
        reason: 'declined',
      });
    }

    return sendSuccess(res, 200, 'Left team', { team: serializeMyTeam(team, req.user._id) });
  } catch (error) {
    logger.error('leaveEventTeam error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to leave team');
  }
};

const listEventJoinRequests = async (req, res) => {
  try {
    const { eventId } = req.params;
    const event = await CommunityEvent.findById(eventId);
    if (!event || event.status === 'cancelled') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    }
    const page = await loadPage(event.connectPageId);
    if (
      !page ||
      (!canManageCommunity(page, req.user._id) && !isEventHost(event, req.user._id))
    ) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Not allowed');
    }
    const requests = await CommunityEventRegistration.find({
      eventId,
      status: 'pending',
    })
      .populate('userId', 'fullName username profilePic')
      .populate('teamId', 'name captainId memberIds expectedSize isComplete')
      .sort({ createdAt: -1 })
      .lean();
    return sendSuccess(res, 200, 'Event join requests', { requests });
  } catch (error) {
    logger.error('listEventJoinRequests error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to list join requests');
  }
};

const reviewEventJoinRequest = async (req, res) => {
  try {
    const registrationId = req.params.requestId || req.params.registrationId;
    const { action } = req.body;
    if (!['accept', 'reject'].includes(action)) {
      return sendError(res, 'VALIDATION_FAILED', 'action must be accept or reject');
    }
    const pending = await CommunityEventRegistration.findById(registrationId);
    if (!pending || pending.status !== 'pending') {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Join request not found');
    }
    const event = await CommunityEvent.findById(pending.eventId);
    const page = await loadPage(pending.connectPageId);
    if (
      !event ||
      !page ||
      (!canManageCommunity(page, req.user._id) && !isEventHost(event, req.user._id))
    ) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Not allowed');
    }

    const collectJoinNotifyIds = async (registration) => {
      const notifyUserIds = [];
      if (registration.userId) notifyUserIds.push(registration.userId.toString());
      if (registration.teamId) {
        const team = await CommunityEventTeam.findById(registration.teamId).select(
          'captainId memberIds'
        );
        [team?.captainId, ...(team?.memberIds || [])].forEach((id) => {
          const s = id?.toString?.();
          if (s) notifyUserIds.push(s);
        });
      }
      return notifyUserIds;
    };

    if (action === 'reject') {
      const registration = await CommunityEventRegistration.findOneAndUpdate(
        { _id: registrationId, status: 'pending' },
        {
          $set: {
            status: 'rejected',
            reviewedBy: req.user._id,
            reviewedAt: new Date(),
          },
        },
        { new: true }
      );
      if (!registration) {
        return sendError(res, 'RESOURCE_NOT_FOUND', 'Join request not found');
      }
      const actorName = req.user.fullName || req.user.username || 'Someone';
      const body = `${actorName} declined your request to join ${event.title}`;
      await notifyCommunityEventOnce({
        type: 'community_event_join_rejected',
        fromUser: req.user._id,
        userIds: await collectJoinNotifyIds(registration),
        metadata: {
          kind: 'community_event_join',
          connectPageId: event.connectPageId.toString(),
          eventId: event._id.toString(),
          pageName: page.name,
          eventTitle: event.title,
          message: `declined your request to join ${event.title}`,
        },
        title: 'Event join declined',
        body,
        data: {
          connectPageId: event.connectPageId.toString(),
          eventId: event._id.toString(),
          pageName: page.name,
          eventTitle: event.title,
          kind: 'community_event_join',
        },
      });
      return sendSuccess(res, 200, 'Join request rejected', { registration });
    }

    const activated = await activatePendingEventRegistration(pending, event, req.user._id);
    if (activated.already) {
      return sendSuccess(
        res,
        200,
        activated.isWaitlisted ? 'Already waitlisted' : 'Already accepted',
        {
          registration: activated.registration,
          isRegistered: activated.isRegistered,
          isWaitlisted: activated.isWaitlisted,
        }
      );
    }
    const actorName = req.user.fullName || req.user.username || 'Someone';
    const body = activated.isWaitlisted
      ? `${actorName} approved your request — you're on the waitlist for ${event.title}`
      : `${actorName} accepted your request to join ${event.title}`;
    await notifyCommunityEventOnce({
      type: 'community_event_join_approved',
      fromUser: req.user._id,
      userIds: await collectJoinNotifyIds(activated.registration),
      metadata: {
        kind: 'community_event_join',
        connectPageId: event.connectPageId.toString(),
        eventId: event._id.toString(),
        pageName: page.name,
        eventTitle: event.title,
        message: activated.isWaitlisted
          ? `approved your request — you're on the waitlist for ${event.title}`
          : `accepted your request to join ${event.title}`,
      },
      title: activated.isWaitlisted ? 'Event waitlist approved' : 'Event join accepted',
      body,
      data: {
        connectPageId: event.connectPageId.toString(),
        eventId: event._id.toString(),
        pageName: page.name,
        eventTitle: event.title,
        kind: 'community_event_join',
      },
    });

    return sendSuccess(res, 200, activated.isWaitlisted ? 'Approved — waitlisted' : 'Join request accepted', {
      registration: activated.registration,
      isRegistered: activated.isRegistered,
      isWaitlisted: activated.isWaitlisted,
    });
  } catch (error) {
    logger.error('reviewEventJoinRequest error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to review join request');
  }
};

const openEventHostDm = async (req, res) => {
  try {
    const { eventId } = req.params;
    const { hostUserId } = req.body;
    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    if (!mongoose.Types.ObjectId.isValid(hostUserId)) {
      return sendError(res, 'VALIDATION_FAILED', 'Invalid host');
    }
    if (!isEventHost(event, hostUserId)) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'User is not an event host');
    }

    const registered =
      (await CommunityEventRegistration.exists({
        eventId,
        userId: req.user._id,
        status: 'active',
      })) ||
      (await CommunityEventTeam.exists({
        eventId,
        $or: [{ captainId: req.user._id }, { memberIds: req.user._id }],
        status: { $ne: 'withdrawn' },
      }));
    if (!registered && !isEventHost(event, req.user._id)) {
      return sendError(
        res,
        'BUSINESS_INSUFFICIENT_PERMISSIONS',
        'Register for this event first, then you can message the host.'
      );
    }

    let chat = await Chat.findOne({
      type: 'community_event_dm',
      'relatedEntity.refId': event._id,
      participants: { $all: [req.user._id, hostUserId], $size: 2 },
    });
    if (!chat) {
      chat = await createChatRoom({
        type: 'community_event_dm',
        title: `${event.title} · Host chat`,
        connectPageId: event.connectPageId,
        participants: [req.user._id, hostUserId],
        ownerId: hostUserId,
        relatedType: 'community_event',
        relatedId: event._id,
      });
    }

    return sendSuccess(res, 200, 'Event DM ready', { chatId: chat._id });
  } catch (error) {
    logger.error('openEventHostDm error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to open host chat');
  }
};

// ─────────────────────────────────────────────
// Competition rankings
// ─────────────────────────────────────────────

const upsertCompetition = async (req, res) => {
  try {
    const { eventId } = req.params;
    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    const page = await loadPage(event.connectPageId);
    if (!page || (!canManageCommunity(page, req.user._id) && !isEventHost(event, req.user._id))) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only hosts can manage competition');
    }

    const body = req.body || {};
    const hasField = (key) => Object.prototype.hasOwnProperty.call(body, key);

    let competition = await CommunityEventCompetition.findOne({ eventId });
    const wasFrozen = !!competition?.frozen;
    const previousSubmissionsOpen = competition ? competition.submissionsOpen !== false : true;
    const previousEnabled = competition ? !!competition.enabled : false;
    const competitionExistedBefore = !!competition;

    const mediaPreviewInput = hasField('allowedMedia')
      ? body.allowedMedia
      : competition?.allowedMedia || event.allowedEntryMedia || ALL_ENTRY_MEDIA;
    const mediaPreview = normalizeAllowedMedia(mediaPreviewInput);
    const quizOnlyPreview = isQuizOnlyMedia(mediaPreview);
    const othersOnlyPreview = isOthersOnlyMedia(mediaPreview);

    let nextRankBy = hasField('rankBy')
      ? body.rankBy
      : competition?.rankBy || 'likes';
    let nextRankMode = hasField('rankMode')
      ? body.rankMode
      : competition?.rankMode || 'engagement';
    let nextScoringSystem = hasField('scoringSystem')
      ? body.scoringSystem
      : competition?.scoringSystem || 'legacy';
    let nextJudgeScoreMode = hasField('judgeScoreMode')
      ? body.judgeScoreMode
      : competition?.judgeScoreMode || 'scale_1_10';

    if (quizOnlyPreview) {
      nextScoringSystem = 'quiz';
      nextRankMode = 'engagement';
      nextRankBy = 'likes';
      nextJudgeScoreMode = 'scale_1_10';
    } else if (othersOnlyPreview) {
      nextRankMode = 'judges';
      nextJudgeScoreMode = 'free';
      if (nextScoringSystem === 'quiz') nextScoringSystem = 'legacy';
    }

    if (!['likes', 'views'].includes(nextRankBy)) {
      return sendError(res, 'VALIDATION_FAILED', 'rankBy must be likes or views');
    }
    if (!['engagement', 'judges', 'hybrid'].includes(nextRankMode)) {
      return sendError(res, 'VALIDATION_FAILED', 'rankMode must be engagement, judges, or hybrid');
    }
    if (!['legacy', 'points_table', 'quiz'].includes(nextScoringSystem)) {
      return sendError(
        res,
        'VALIDATION_FAILED',
        'scoringSystem must be legacy, points_table, or quiz'
      );
    }
    if (!['scale_1_10', 'free'].includes(nextJudgeScoreMode)) {
      return sendError(res, 'VALIDATION_FAILED', 'judgeScoreMode must be scale_1_10 or free');
    }

    const nextJudgeWeight = hasField('judgeWeight')
      ? Math.max(0, Math.min(100, Number(body.judgeWeight) || 50))
      : Math.max(0, Math.min(100, Number(competition?.judgeWeight) || 50));

    let nextPointsConfig = competition?.pointsConfig || defaultPointsConfig();
    if (hasField('pointsConfig') || (hasField('scoringSystem') && nextScoringSystem === 'points_table')) {
      const pointsSanitized = sanitizePointsConfigInput(
        hasField('pointsConfig') ? body.pointsConfig : nextPointsConfig
      );
      if (!pointsSanitized.ok) {
        return sendError(res, 'VALIDATION_FAILED', pointsSanitized.error);
      }
      nextPointsConfig = pointsSanitized.value;
    }

    const mediaTouched =
      hasField('allowedMedia') ||
      hasField('entryQuotaMode') ||
      hasField('maxEntriesTotal') ||
      hasField('maxEntriesByType') ||
      !competition;
    const mediaInput = hasField('allowedMedia')
      ? body.allowedMedia
      : competition?.allowedMedia || event.allowedEntryMedia || ALL_ENTRY_MEDIA;
    if (mediaTouched) {
      if (!isValidAllowedMediaInput(mediaInput)) {
        return sendError(
          res,
          'VALIDATION_FAILED',
          'allowedMedia must be a non-empty list of post, short, long_video, other, and/or quiz'
        );
      }
    }
    const resolvedMedia = normalizeAllowedMedia(mediaInput);
    if (mediaTouched && resolvedMedia.length === 0) {
      return sendError(res, 'VALIDATION_FAILED', 'Select at least one allowed entry type');
    }

    const resolvedJudgeIds = Array.isArray(body.judgeIds)
      ? [
          ...new Set(
            body.judgeIds
              .map((id) => String(id))
              .filter((id) => mongoose.Types.ObjectId.isValid(id))
          ),
        ].map((id) => new mongoose.Types.ObjectId(id))
      : undefined;

    const resolvedQuota = mediaTouched
      ? normalizeEntryQuota(
          {
            entryQuotaMode: hasField('entryQuotaMode')
              ? body.entryQuotaMode
              : event.entryQuotaMode || competition?.entryQuotaMode,
            maxEntriesTotal: hasField('maxEntriesTotal')
              ? body.maxEntriesTotal
              : event.maxEntriesTotal ?? competition?.maxEntriesTotal,
            maxEntriesByType: hasField('maxEntriesByType')
              ? body.maxEntriesByType
              : event.maxEntriesByType || competition?.maxEntriesByType,
          },
          resolvedMedia
        )
      : null;

    const nextEnabled = hasField('enabled')
      ? !!body.enabled
      : competition
        ? !!competition.enabled
        : true;
    const nextSubmissionsOpen = hasField('submissionsOpen')
      ? !!body.submissionsOpen
      : competition
        ? competition.submissionsOpen !== false
        : true;
    const nextRulesEnabled = hasField('rulesEnabled')
      ? !!body.rulesEnabled
      : competition
        ? !!competition.rulesEnabled
        : !!event.rulesEnabled;
    const nextRulesText = hasField('rulesText')
      ? String(body.rulesText || '').slice(0, 4000)
      : competition?.rulesText || event.rulesText || '';
    if (nextRulesEnabled && !String(nextRulesText || '').trim()) {
      return sendError(res, 'VALIDATION_FAILED', 'Rules text is required when rules are enabled');
    }

    const prizeSource = {
      prizesEnabled: hasField('prizesEnabled')
        ? body.prizesEnabled
        : competition?.prizesEnabled ?? event.prizesEnabled,
      prizeCurrency: hasField('prizeCurrency')
        ? body.prizeCurrency
        : competition?.prizeCurrency || event.prizeCurrency,
      prizePlaces: hasField('prizePlaces')
        ? body.prizePlaces
        : competition?.prizePlaces || event.prizePlaces,
    };
    const prizeSanitized = sanitizePrizeInput(prizeSource, {
      prizesEnabled: competition?.prizesEnabled ?? event.prizesEnabled,
      prizeCurrency: competition?.prizeCurrency || event.prizeCurrency,
      prizePlaces: competition?.prizePlaces?.length
        ? competition.prizePlaces
        : event.prizePlaces,
    });
    if (!prizeSanitized.ok) {
      return sendError(res, 'VALIDATION_FAILED', prizeSanitized.error);
    }

    const nextStartsAt = hasField('startsAt')
      ? body.startsAt
        ? new Date(body.startsAt)
        : null
      : competition?.startsAt || null;
    const nextEndsAt = hasField('endsAt')
      ? body.endsAt
        ? new Date(body.endsAt)
        : null
      : competition?.endsAt || null;
    const nextFrozen = hasField('frozen') ? !!body.frozen : !!competition?.frozen;

    if (!competition) {
      competition = await CommunityEventCompetition.create({
        eventId,
        connectPageId: event.connectPageId,
        enabled: nextEnabled,
        rankBy: nextRankBy,
        rankMode: nextRankMode,
        judgeWeight: nextJudgeWeight,
        scoringSystem: nextScoringSystem,
        judgeScoreMode: nextJudgeScoreMode,
        pointsConfig: nextPointsConfig,
        judgeIds: resolvedJudgeIds || [],
        allowedMedia: resolvedMedia,
        entryQuotaMode: resolvedQuota.entryQuotaMode,
        maxEntriesTotal: resolvedQuota.maxEntriesTotal,
        maxEntriesByType: resolvedQuota.maxEntriesByType,
        rulesEnabled: nextRulesEnabled,
        rulesText: nextRulesEnabled ? nextRulesText : '',
        prizesEnabled: prizeSanitized.value.prizesEnabled,
        prizeCurrency: prizeSanitized.value.prizeCurrency,
        prizePlaces: prizeSanitized.value.prizePlaces,
        submissionsOpen: nextSubmissionsOpen,
        startsAt: nextStartsAt,
        endsAt: nextEndsAt,
        frozen: nextFrozen,
        createdBy: req.user._id,
      });
    } else {
      if (hasField('enabled')) competition.enabled = nextEnabled;
      competition.rankBy = nextRankBy;
      competition.rankMode = nextRankMode;
      if (hasField('judgeWeight')) competition.judgeWeight = nextJudgeWeight;
      competition.scoringSystem = nextScoringSystem;
      competition.judgeScoreMode = nextJudgeScoreMode;
      if (hasField('pointsConfig') || (hasField('scoringSystem') && nextScoringSystem === 'points_table')) {
        competition.pointsConfig = nextPointsConfig;
      }
      if (resolvedJudgeIds !== undefined) competition.judgeIds = resolvedJudgeIds;
      if (mediaTouched && resolvedQuota) {
        competition.allowedMedia = resolvedMedia;
        competition.entryQuotaMode = resolvedQuota.entryQuotaMode;
        competition.maxEntriesTotal = resolvedQuota.maxEntriesTotal;
        competition.maxEntriesByType = resolvedQuota.maxEntriesByType;
      }
      competition.rulesEnabled = nextRulesEnabled;
      competition.rulesText = nextRulesEnabled ? nextRulesText : competition.rulesText || '';
      competition.prizesEnabled = prizeSanitized.value.prizesEnabled;
      competition.prizeCurrency = prizeSanitized.value.prizeCurrency;
      competition.prizePlaces = prizeSanitized.value.prizePlaces;
      if (hasField('submissionsOpen')) competition.submissionsOpen = nextSubmissionsOpen;
      if (hasField('startsAt')) competition.startsAt = nextStartsAt;
      if (hasField('endsAt')) competition.endsAt = nextEndsAt;
      if (hasField('frozen')) competition.frozen = nextFrozen;
      sanitizeCompetitionDoc(competition);
      await competition.save();
    }

    // Keep event fields aligned
    let eventDirty = false;
    if (mediaTouched && resolvedQuota) {
      event.allowedEntryMedia = resolvedMedia;
      event.entryQuotaMode = resolvedQuota.entryQuotaMode;
      event.maxEntriesTotal = resolvedQuota.maxEntriesTotal;
      event.maxEntriesByType = resolvedQuota.maxEntriesByType;
      eventDirty = true;
    }
    if (isQuizOnlyMedia(event.allowedEntryMedia)) {
      event.participationMode = 'individual';
      event.teamSize = null;
      event.templateKey = 'quiz';
      eventDirty = true;
    }
    event.rulesEnabled = nextRulesEnabled;
    event.rulesText = nextRulesEnabled ? nextRulesText : event.rulesText || '';
    event.prizesEnabled = prizeSanitized.value.prizesEnabled;
    event.prizeCurrency = prizeSanitized.value.prizeCurrency;
    event.prizePlaces = prizeSanitized.value.prizePlaces;
    eventDirty = true;
    if (eventDirty) await event.save();

    if (competition.frozen) {
      // Re-saving settings must not overwrite the numbers captured at freeze time.
      await snapshotSubmissionMetrics(competition._id, { onlyMissing: wasFrozen });
    }

    let competitionReconcile = null;
    try {
      const nextSubmissionsOpen = competition.submissionsOpen !== false;
      const nextEnabled = !!competition.enabled;
      const submissionsClosed = previousSubmissionsOpen && !nextSubmissionsOpen;
      const competitionDisabled = previousEnabled && !nextEnabled;
      if (submissionsClosed || competitionDisabled) {
        const notifyIds = new Set();
        const regs = await CommunityEventRegistration.find({
          eventId,
          status: { $in: ['active', 'pending', 'waitlisted'] },
        })
          .select('userId teamId')
          .lean();
        regs.forEach((r) => {
          const uid = String(r.userId?._id || r.userId || '');
          if (uid) notifyIds.add(uid);
        });
        const teams = await CommunityEventTeam.find({
          eventId,
          status: { $ne: 'withdrawn' },
        })
          .select('captainId memberIds')
          .lean();
        teams.forEach((team) => {
          [team.captainId, ...(team.memberIds || [])].forEach((id) => {
            const s = String(id?._id || id || '');
            if (s) notifyIds.add(s);
          });
        });
        const changeKind = competitionDisabled ? 'competition_disabled' : 'submissions_closed';
        const title = competitionDisabled ? 'Competition turned off' : 'Competition entries closed';
        const body = competitionDisabled
          ? `The competition for ${event.title || 'this event'} was turned off by the host.`
          : `New entries for ${event.title || 'this event'} are closed.`;
        await notifyEventSettingsUpdated({
          event,
          page,
          fromUser: req.user,
          userIds: [...notifyIds],
          title,
          body,
          changeKind,
        });
        competitionReconcile = {
          submissionsClosed,
          competitionDisabled,
          notifiedUserIds: [...notifyIds],
        };
      }
      // Scoring switched back ON after the event had begun: people who hit "not available" can go.
      const reenabled =
        competitionExistedBefore &&
        !previousEnabled &&
        nextEnabled &&
        new Date(event.startsAt).getTime() <= Date.now();
      if (reenabled) {
        const ids = await activeRegistrantIds(eventId);
        if (ids.length) {
          await notifyEventSettingsUpdated({
            event,
            page,
            fromUser: req.user,
            userIds: ids,
            title: 'Entries are open',
            body: `${event.title || 'The event'} is now open for entries. You can take part now.`,
            changeKind: 'competition_enabled',
          });
        }
      }
    } catch (reconcileErr) {
      logger.warn('competition settings notify failed:', reconcileErr?.message);
    }

    return sendSuccess(res, 200, 'Competition saved', {
      competition,
      competitionReconcile,
    });
  } catch (error) {
    logger.error('upsertCompetition error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to save competition');
  }
};

/**
 * Attaching an existing post/short/video is no longer allowed.
 * Entries must be freshly uploaded with eventId so likes/views start at zero.
 */
const submitCompetitionEntry = async (req, res) => {
  return sendError(
    res,
    'BUSINESS_INVALID_OPERATION',
    'Event entries must be a new upload for this event — posts, shorts, and videos cannot reuse existing media. Upload from Event entries so counts start fresh.'
  );
};

const removeCompetitionSubmission = async (req, res) => {
  try {
    const { eventId, submissionId } = req.params;
    const { reason = '' } = req.body || {};
    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    const page = await loadPage(event.connectPageId);
    if (!page || (!canModerateCommunity(page, req.user._id) && !isEventHost(event, req.user._id))) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only hosts can remove entries');
    }

    const submission = await CommunityEventSubmission.findOneAndUpdate(
      { _id: submissionId, eventId, status: 'active' },
      {
        $set: {
          status: 'removed_by_host',
          removedBy: req.user._id,
          removedAt: new Date(),
          removeReason: String(reason || '').slice(0, 500),
        },
      },
      { new: true }
    );
    if (!submission) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Submission not found');
    }

    try {
      if (submission.postId) {
        await Post.updateOne(
          { _id: submission.postId, communityEventId: event._id },
          {
            $unset: {
              communityEventId: 1,
              connectPageId: 1,
              communityEventTitle: 1,
              communityPageName: 1,
            },
          }
        );
      }
    } catch (e) {
      logger.warn('Failed to clear community entry tags on post:', e?.message);
    }

    try {
      if (submission.userId) {
        const actorName = req.user.fullName || req.user.username || 'Someone';
        const body = `${actorName} removed your competition entry for ${event.title}. Upload a new post, short, or video for this event — counts start fresh.`;
        await notifyCommunityEventOnce({
          type: 'community_competition_removed',
          fromUser: req.user._id,
          userIds: [submission.userId],
          metadata: {
            kind: 'community_competition_removed',
            connectPageId: event.connectPageId.toString(),
            eventId: event._id.toString(),
            submissionId: submission._id.toString(),
            eventTitle: event.title,
            message: `removed your competition entry for ${event.title}. Upload a new post, short, or video for this event — counts start fresh.`,
          },
          title: 'Competition entry removed',
          body,
          data: {
            connectPageId: event.connectPageId.toString(),
            eventId: event._id.toString(),
            submissionId: submission._id.toString(),
            eventTitle: event.title,
            kind: 'community_competition_removed',
          },
        });
      }
    } catch (_) {
      /* non-critical */
    }

    return sendSuccess(res, 200, 'Submission removed', {
      submission,
      note: 'Participant must upload a new post, short, or video for this event; previous like/view counts do not carry over.',
    });
  } catch (error) {
    logger.error('removeCompetitionSubmission error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to remove submission');
  }
};

/** Hosts, community staff, active registrants, or active/forming team members may browse entries. */
async function canBrowseEventCompetitionEntries(event, page, userId) {
  if (!userId) return false;
  if (page && (canManageCommunity(page, userId) || canModerateCommunity(page, userId))) {
    return true;
  }
  if (isEventHost(event, userId)) return true;
  const registered = await CommunityEventRegistration.exists({
    eventId: event._id,
    userId,
    status: 'active',
  });
  if (registered) return true;
  const onTeam = await CommunityEventTeam.exists({
    eventId: event._id,
    status: { $in: ['forming', 'active'] },
    $or: [{ captainId: userId }, { memberIds: userId }],
  });
  return !!onTeam;
}

/**
 * Read-only check whether the viewer may start a new entry upload (quota, window,
 * membership, team roster). Clients call this before opening the media picker.
 */
const getCompetitionEntryEligibility = async (req, res) => {
  try {
    const eligibility = await checkEventEntryEligibility(req.params.eventId, req.user._id);
    const kind = String(req.query.kind || '');
    if (kind && ENTRY_MEDIA_KINDS.includes(kind)) {
      const k = eligibility.kinds[kind] || { ok: false, reason: null };
      return sendSuccess(res, 200, 'Entry eligibility', {
        ...eligibility,
        kind,
        ok: k.ok,
        reason: k.ok ? null : k.reason || eligibility.reason,
      });
    }
    return sendSuccess(res, 200, 'Entry eligibility', eligibility);
  } catch (error) {
    logger.error('getCompetitionEntryEligibility:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to check entry eligibility');
  }
};

/**
 * Consolidated gallery of all active competition submissions (posts/shorts/videos)
 * for an event — visible to hosts and joined participants.
 */
const getCompetitionEntries = async (req, res) => {
  try {
    const { eventId } = req.params;
    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    const page = await loadPage(event.connectPageId);
    if (!page) return sendError(res, 'RESOURCE_NOT_FOUND', 'Community not found');

    const allowed = await canBrowseEventCompetitionEntries(event, page, req.user._id);
    if (!allowed) {
      return sendError(
        res,
        'BUSINESS_INSUFFICIENT_PERMISSIONS',
        'Join this event to see participants’ entries'
      );
    }

    const competition = await CommunityEventCompetition.findOne({ eventId, enabled: true }).lean();
    if (!competition) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Competition not found');
    }

    const entriesPage = Math.max(1, parseInt(req.query.page, 10) || 1);
    const entriesLimit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 40));
    const submissionFilter = { competitionId: competition._id, status: 'active' };

    const [totalEntries, submissions, myEligibility] = await Promise.all([
      CommunityEventSubmission.countDocuments(submissionFilter),
      CommunityEventSubmission.find(submissionFilter)
        .populate('userId', 'fullName username profilePic')
        .populate('teamId', 'name memberIds captainId isComplete')
        .sort({ createdAt: -1, _id: -1 })
        .skip((entriesPage - 1) * entriesLimit)
        .limit(entriesLimit)
        .lean(),
      checkEventEntryEligibility(eventId, req.user._id).catch(() => null),
    ]);

    const postIds = submissions.map((s) => s.postId).filter(Boolean);
    const posts = await Post.find({ _id: { $in: postIds } })
      .select(
        'type caption thumbnailUrl imageUrl images videoUrl storageKey storageKeys likesCount viewsCount views user createdAt'
      )
      .lean();
    const previewList = await Promise.all(posts.map((p) => resolveCompetitionPostPreview(p)));
    const postById = Object.fromEntries(
      posts.map((p, i) => [p._id.toString(), previewList[i] || p])
    );

    const eventTitle = event.title || 'Event';
    const pageName = page.name || 'Community';
    const entries = submissions
      .map((sub) => {
        const post = postById[sub.postId?.toString()] || null;
        if (!post) return null;
        const user =
          sub.userId && typeof sub.userId === 'object'
            ? sub.userId
            : null;
        const team =
          sub.teamId && typeof sub.teamId === 'object'
            ? sub.teamId
            : null;
        return {
          submissionId: sub._id,
          mode: sub.mode,
          createdAt: sub.createdAt,
          postId: sub.postId,
          entryMediaKind: sub.entryMediaKind || null,
          post: {
            ...post,
            communityEventId: event._id,
            connectPageId: event.connectPageId,
            communityEventTitle: eventTitle,
            communityPageName: pageName,
            isCommunityEventEntry: true,
          },
          user,
          team,
          eventTitle,
          pageName,
          isCommunityEventEntry: true,
          isMine:
            !!(sub.userId && (sub.userId._id || sub.userId).toString() === req.user._id.toString()),
        };
      })
      .filter(Boolean);

    return sendSuccess(res, 200, 'Competition entries', {
      competition: {
        _id: competition._id,
        enabled: competition.enabled,
        submissionsOpen: competition.submissionsOpen,
        allowedMedia: competition.allowedMedia,
        scoringSystem: competition.scoringSystem || 'legacy',
        frozen: !!competition.frozen,
      },
      event: { _id: event._id, title: eventTitle },
      page: { _id: page._id, name: pageName },
      entries,
      myEligibility,
      total: totalEntries,
      // `page` is already the community meta object above, so the page number lives in
      // `pageNumber` / `pagination.page` to keep the existing response shape intact.
      pageNumber: entriesPage,
      limit: entriesLimit,
      hasMore: entriesPage * entriesLimit < totalEntries,
      pagination: {
        page: entriesPage,
        limit: entriesLimit,
        total: totalEntries,
        totalPages: Math.max(1, Math.ceil(totalEntries / entriesLimit)),
        hasMore: entriesPage * entriesLimit < totalEntries,
      },
    });
  } catch (error) {
    logger.error('getCompetitionEntries error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to load event entries');
  }
};

const getCompetitionLeaderboard = async (req, res) => {
  try {
    const { eventId } = req.params;
    let competition = await CommunityEventCompetition.findOne({ eventId });
    if (!competition || !competition.enabled) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Competition not found');
    }

    if ((competition.scoringSystem || 'legacy') === 'quiz') {
      const event = await CommunityEvent.findById(eventId).lean();
      const page = event?.connectPageId ? await loadPage(event.connectPageId) : null;
      const attempts = await CommunityEventQuizAttempt.find({
        eventId,
        status: 'completed',
      })
        .sort({ correctCount: -1, durationMs: 1, completedAt: 1 })
        .populate('userId', 'username fullName profilePic')
        .lean();
      let leaderboard = attempts.map((a, idx) => ({
        rank: idx + 1,
        userId: a.userId?._id || a.userId,
        user: a.userId && typeof a.userId === 'object'
          ? {
              _id: a.userId._id,
              username: a.userId.username,
              fullName: a.userId.fullName,
              profilePic: a.userId.profilePic || '',
            }
          : a.userId,
        correctCount: a.correctCount || 0,
        totalQuestions: a.totalQuestions || 0,
        durationMs: a.durationMs || null,
        quizDurationLabel:
          a.durationMs != null
            ? `${Math.floor(a.durationMs / 60000)}:${String(
                Math.floor((a.durationMs % 60000) / 1000)
              ).padStart(2, '0')}`
            : null,
        metric: a.correctCount || 0,
        mode: 'individual',
        entries: [],
        awaitingEntry: false,
      }));

      // Show registered individuals (and complete teams) even before they finish the quiz.
      const [activeRegs, eventTeams] = await Promise.all([
        CommunityEventRegistration.find({ eventId, status: 'active' })
          .populate('userId', 'fullName username profilePic')
          .lean(),
        CommunityEventTeam.find({
          eventId,
          status: { $in: ['forming', 'active'] },
        })
          .select('name logo memberIds captainId isComplete expectedSize pendingInviteIds status')
          .lean(),
      ]);
      const completeTeams = eventTeams.filter((t) => computeTeamComplete(t));
      const individualUsers = individualsFromActiveRegistrations(activeRegs);
      leaderboard = mergeRosterIntoLeaderboard(
        leaderboard,
        { individuals: individualUsers, teams: completeTeams },
        'quiz'
      );
      // mergeRosterAlready assigns finisher-only ranks via assignFinisherRanks('quiz').
      annotateLeaderboardBoardRoles(leaderboard, event, page);

      const myUid = req.user._id.toString();
      leaderboard.forEach((row) => {
        const uid = String(row.userId?._id || row.userId || row.user?._id || row.user || '');
        if (uid === myUid) row.isMine = true;
      });

      await signLeaderboardAvatars(leaderboard);
      return sendSuccess(res, 200, 'Leaderboard', {
        competition: {
          ...(competition.toObject?.() || competition),
          scoringSystem: 'quiz',
          prizesEnabled: competition.prizesEnabled ?? event?.prizesEnabled,
          prizeCurrency: competition.prizeCurrency || event?.prizeCurrency || 'INR',
          prizePlaces: competition.prizePlaces?.length
            ? competition.prizePlaces
            : event?.prizePlaces || [],
          rulesEnabled: competition.rulesEnabled ?? event?.rulesEnabled,
          rulesText: competition.rulesText || event?.rulesText || '',
        },
        leaderboard,
        totalCompetitors: leaderboard.length,
        truncated: false,
        scoringSystem: 'quiz',
        frozen: !!competition.frozen,
      });
    }

    // Auto-freeze after competition endsAt so display stays but metrics stop changing
    if (
      !competition.frozen &&
      competition.endsAt &&
      new Date(competition.endsAt).getTime() <= Date.now()
    ) {
      // Atomic freeze: only the request that flips frozen false → true writes snapshots
      const won = await CommunityEventCompetition.findOneAndUpdate(
        { _id: competition._id, frozen: false, endsAt: { $lte: new Date() } },
        { $set: { frozen: true, submissionsOpen: false } },
        { new: true }
      );
      if (won) {
        try {
          await snapshotSubmissionMetrics(competition._id);
        } catch (freezeErr) {
          logger.error('getCompetitionLeaderboard freeze snapshot failed:', freezeErr);
        }
      }
      // Reload so every caller (winner or not) sees the frozen competition
      competition = (await CommunityEventCompetition.findOne({ eventId })) || competition;
    }

    // Heal comps frozen without snapshots (e.g. older showcase publishes)
    if (competition.frozen) {
      try {
        await snapshotSubmissionMetrics(competition._id, { onlyMissing: true });
      } catch (healErr) {
        logger.warn('getCompetitionLeaderboard snapshot backfill failed:', healErr?.message);
      }
    }

    const competitionLean = competition.toObject ? competition.toObject() : competition;

    const submissions = await CommunityEventSubmission.find({
      competitionId: competition._id,
      status: 'active',
    })
      .populate('userId', 'fullName username profilePic')
      .populate('teamId', 'name memberIds captainId isComplete')
      .lean();

    const postIds = submissions.map((s) => s.postId);
    const posts = await Post.find({ _id: { $in: postIds } })
      .select(
        'type caption thumbnailUrl imageUrl images videoUrl storageKey storageKeys likesCount viewsCount views user'
      )
      .lean();
    const previewList = await Promise.all(posts.map((p) => resolveCompetitionPostPreview(p)));
    const postById = Object.fromEntries(
      posts.map((p, i) => [p._id.toString(), { ...p, preview: previewList[i] }])
    );

    const likeCounts = {};
    if (!competitionLean.frozen) {
      const counts = await Like.aggregate([
        { $match: { post: { $in: postIds } } },
        { $group: { _id: '$post', count: { $sum: 1 } } },
      ]);
      counts.forEach((c) => {
        likeCounts[c._id.toString()] = c.count;
      });
    }

    const subIds = submissions.map((s) => s._id);
    const scores = await CommunityEventJudgeScore.find({
      competitionId: competition._id,
      submissionId: { $in: subIds },
    }).lean();
    const scoresBySub = {};
    scores.forEach((s) => {
      const key = s.submissionId.toString();
      if (!scoresBySub[key]) scoresBySub[key] = [];
      scoresBySub[key].push(s.score);
    });

    const { rows, scoringSystem, rankMode, judgeWeight, pointsConfig } = buildCompetitionRows({
      competition: competitionLean,
      submissions,
      postById,
      likeCounts,
      scoresBySub,
      includePostPreview: true,
    });
    let leaderboard = aggregateCompetitionLeaderboard(rows, scoringSystem);

    // Roster: show names as soon as individuals register or a team fills completely.
    // Hosts are included only if they registered themselves (no create-time auto-join).
    const event = await CommunityEvent.findById(eventId).lean();
    const page = event?.connectPageId ? await loadPage(event.connectPageId) : null;

    const [activeRegs, eventTeams] = await Promise.all([
      CommunityEventRegistration.find({ eventId, status: 'active' })
        .populate('userId', 'fullName username profilePic')
        .lean(),
      CommunityEventTeam.find({
        eventId,
        status: { $in: ['forming', 'active'] },
      })
        .select('name logo memberIds captainId isComplete expectedSize pendingInviteIds status')
        .lean(),
    ]);
    const completeTeams = eventTeams.filter((t) => computeTeamComplete(t));
    const individualUsers = individualsFromActiveRegistrations(activeRegs);
    // Also surface complete teams that registered via teamId-only docs
    const teamIdsFromRegs = new Set(
      activeRegs
        .filter((r) => r.teamId)
        .map((r) => String(r.teamId._id || r.teamId))
    );
    for (const team of completeTeams) {
      teamIdsFromRegs.add(String(team._id));
    }
    const teamsForBoard = completeTeams.filter((t) => teamIdsFromRegs.has(String(t._id)));
    // Prefer all complete teams (registration is created on complete; keep both paths)
    const rosterTeams = teamsForBoard.length ? teamsForBoard : completeTeams;

    leaderboard = mergeRosterIntoLeaderboard(
      leaderboard,
      { individuals: individualUsers, teams: rosterTeams },
      scoringSystem
    );
    annotateLeaderboardBoardRoles(leaderboard, event, page);

    // Cap the payload to top N, but always keep the requesting user's own row visible
    const lbLimit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 100));
    const totalCompetitors = leaderboard.length;
    const myUid = req.user._id.toString();
    const isMyRow = (row) => {
      if (row.mode === 'team') {
        const t = row.team || {};
        const memberIds = (t.memberIds || []).map((m) => String(m?._id || m));
        return memberIds.includes(myUid) || String(t.captainId?._id || t.captainId || '') === myUid;
      }
      return String(row.userId?._id || row.userId || row.user?._id || row.user || '') === myUid;
    };
    leaderboard.forEach((row) => {
      if (isMyRow(row)) row.isMine = true;
    });
    const truncated = totalCompetitors > lbLimit;
    if (truncated) {
      const top = leaderboard.slice(0, lbLimit);
      if (!top.some((row) => row.isMine)) {
        const mine = leaderboard.slice(lbLimit).find((row) => row.isMine);
        if (mine) {
          mine.outsideTop = true;
          top.push(mine);
        }
      }
      leaderboard = top;
    }

    await signLeaderboardAvatars(leaderboard);
    return sendSuccess(res, 200, 'Leaderboard', {
      competition: {
        ...competitionLean,
        scoringSystem,
        pointsConfig,
      },
      leaderboard,
      totalCompetitors,
      truncated,
      rankBy: competitionLean.rankBy,
      rankMode,
      judgeWeight,
      scoringSystem,
      pointsConfig,
      frozen: !!competitionLean.frozen,
    });
  } catch (error) {
    logger.error('getCompetitionLeaderboard error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to load leaderboard');
  }
};

const scoreCompetitionSubmission = async (req, res) => {
  try {
    const { eventId, submissionId } = req.params;
    const score = Number(req.body.score);

    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    const competition = await CommunityEventCompetition.findOne({ eventId, enabled: true });
    if (!competition) return sendError(res, 'RESOURCE_NOT_FOUND', 'Competition not found');

    const freeMode =
      competition.judgeScoreMode === 'free' || isOthersOnlyMedia(competition.allowedMedia);
    if (freeMode) {
      if (!Number.isFinite(score) || score < 0 || score > 1_000_000) {
        return sendError(
          res,
          'VALIDATION_FAILED',
          'score must be a number between 0 and 1000000'
        );
      }
    } else if (!Number.isFinite(score) || score < 1 || score > 10) {
      return sendError(res, 'VALIDATION_FAILED', 'score must be between 1 and 10');
    }

    const page = await loadPage(event.connectPageId);
    if (!canJudgeCompetition(event, competition, req.user._id, page)) {
      return sendError(
        res,
        'BUSINESS_INSUFFICIENT_PERMISSIONS',
        'Only event hosts, community managers, or assigned judges can score entries'
      );
    }
    // Allow scoring even after freeze/showcase so hosts can finalize hybrid ranks,
    // then republish the showcase if needed.

    const submission = await CommunityEventSubmission.findOne({
      _id: submissionId,
      eventId,
      status: 'active',
    });
    if (!submission) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'That entry is no longer on the leaderboard');
    }

    const doc = await CommunityEventJudgeScore.findOneAndUpdate(
      {
        competitionId: competition._id,
        submissionId: submission._id,
        judgeId: req.user._id,
      },
      {
        $set: {
          score,
          eventId: event._id,
        },
        $setOnInsert: {
          competitionId: competition._id,
          submissionId: submission._id,
          judgeId: req.user._id,
        },
      },
      { upsert: true, new: true }
    );

    // Classic comps historically defaulted to engagement ranking, so Pts ignored
    // judge scores. Promote to judges mode once a host actually scores an entry.
    let rankMode = competition.rankMode || 'engagement';
    const scoringSystem = competition.scoringSystem || 'legacy';
    if (
      scoringSystem !== 'points_table' &&
      rankMode !== 'judges' &&
      rankMode !== 'hybrid'
    ) {
      competition.rankMode = 'judges';
      await competition.save();
      rankMode = 'judges';
    }

    return sendSuccess(res, 200, 'Score saved', {
      score: doc,
      rankMode,
      scoringSystem,
    });
  } catch (error) {
    logger.error('scoreCompetitionSubmission error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to save score');
  }
};

/** Host sets creative score (0–100) for points_table creative axis. */
const setCompetitionCreativeScore = async (req, res) => {
  try {
    const { eventId, submissionId } = req.params;
    const score = Number(req.body.score);
    if (!Number.isFinite(score) || score < 0 || score > 100) {
      return sendError(res, 'VALIDATION_FAILED', 'creative score must be between 0 and 100');
    }

    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    const page = await loadPage(event.connectPageId);
    if (!page || (!canManageCommunity(page, req.user._id) && !isEventHost(event, req.user._id))) {
      return sendError(
        res,
        'BUSINESS_INSUFFICIENT_PERMISSIONS',
        'Only event hosts or community managers can set creative scores'
      );
    }

    const competition = await CommunityEventCompetition.findOne({ eventId, enabled: true });
    if (!competition) return sendError(res, 'RESOURCE_NOT_FOUND', 'Competition not found');

    const submission = await CommunityEventSubmission.findOne({
      _id: submissionId,
      eventId,
      status: 'active',
    });
    if (!submission) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'That entry is no longer on the leaderboard');
    }

    submission.creativeScore = Math.round(score * 10) / 10;
    await submission.save();

    return sendSuccess(res, 200, 'Creative score saved', {
      submissionId: submission._id,
      creativeScore: submission.creativeScore,
    });
  } catch (error) {
    logger.error('setCompetitionCreativeScore error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to save creative score');
  }
};

/**
 * Host sets a score for a custom points-table column (absolute value, then ranked into placePoints).
 * Allowed after freeze; republish showcase to refresh winners.
 */
const setCompetitionCustomScore = async (req, res) => {
  try {
    const { eventId, submissionId } = req.params;
    const columnId = String(req.body.columnId || '').trim();
    const score = Number(req.body.score);
    if (!columnId) {
      return sendError(res, 'VALIDATION_FAILED', 'columnId is required');
    }
    if (!Number.isFinite(score) || score < 0 || score > 99999) {
      return sendError(res, 'VALIDATION_FAILED', 'score must be between 0 and 99999');
    }

    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    const page = await loadPage(event.connectPageId);
    if (!page || (!canManageCommunity(page, req.user._id) && !isEventHost(event, req.user._id))) {
      return sendError(
        res,
        'BUSINESS_INSUFFICIENT_PERMISSIONS',
        'Only event hosts or community managers can set custom column scores'
      );
    }

    const competition = await CommunityEventCompetition.findOne({ eventId, enabled: true });
    if (!competition) return sendError(res, 'RESOURCE_NOT_FOUND', 'Competition not found');

    const ptsCfg = sanitizePointsConfigInput(competition.pointsConfig).value;
    const col = (ptsCfg.customColumns || []).find((c) => c.id === columnId && c.enabled);
    if (!col) {
      return sendError(
        res,
        'VALIDATION_FAILED',
        'That custom column is not enabled on this competition'
      );
    }

    const submission = await CommunityEventSubmission.findOne({
      _id: submissionId,
      eventId,
      status: 'active',
    });
    if (!submission) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'That entry is no longer on the leaderboard');
    }

    const nextScores = {
      ...readCustomScoresMap(submission.customScores),
      [columnId]: Math.round(score * 100) / 100,
    };
    submission.customScores = nextScores;
    if (typeof submission.markModified === 'function') {
      submission.markModified('customScores');
    }
    await submission.save();

    return sendSuccess(res, 200, 'Custom column score saved', {
      submissionId: submission._id,
      columnId,
      label: col.label,
      score: nextScores[columnId],
      customScores: nextScores,
    });
  } catch (error) {
    logger.error('setCompetitionCustomScore error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to save custom column score');
  }
};

const publishCompetitionShowcase = async (req, res) => {
  try {
    const { eventId } = req.params;
    const limit = Math.min(Math.max(Number(req.body.limit) || 5, 1), 20);
    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    const page = await loadPage(event.connectPageId);
    if (!page || (!canManageCommunity(page, req.user._id) && !isEventHost(event, req.user._id))) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only hosts can publish showcase');
    }

    const competition = await CommunityEventCompetition.findOne({ eventId, enabled: true });
    if (!competition) return sendError(res, 'RESOURCE_NOT_FOUND', 'Competition not found');

    const isQuiz = (competition.scoringSystem || 'legacy') === 'quiz';
    let top = [];

    if (isQuiz) {
      const attempts = await CommunityEventQuizAttempt.find({
        eventId,
        status: 'completed',
      })
        .sort({ correctCount: -1, durationMs: 1, completedAt: 1 })
        .populate('userId', 'username fullName profilePic')
        .lean();
      if (!attempts.length) {
        return sendError(
          res,
          'BUSINESS_INVALID_OPERATION',
          'No completed quiz attempts to showcase'
        );
      }
      if (!competition.frozen) {
        competition.frozen = true;
        competition.submissionsOpen = false;
      }
      top = attempts.slice(0, limit).map((a, idx) => ({
        submissionId: null,
        postId: null,
        userId: a.userId?._id || a.userId || null,
        rank: idx + 1,
        metric: a.correctCount || 0,
        correctCount: a.correctCount || 0,
        totalQuestions: a.totalQuestions || 0,
        durationMs: a.durationMs ?? null,
        viewPoints: 0,
        likePoints: 0,
        creativePoints: 0,
        customColumnPoints: 0,
        customBreakdown: [],
        totalPoints: a.correctCount || 0,
      }));
    } else {
      const activeCount = await CommunityEventSubmission.countDocuments({
        competitionId: competition._id,
        status: 'active',
      });
      if (!activeCount) {
        return sendError(res, 'BUSINESS_INVALID_OPERATION', 'No active submissions to showcase');
      }

      // Freezing without snapshots made the points table read 0 likes/views afterwards.
      await snapshotSubmissionMetrics(competition._id, { onlyMissing: !!competition.frozen });
      if (!competition.frozen) {
        competition.frozen = true;
        competition.submissionsOpen = false;
      }

      const { ranked } = await computeCompetitionRanking(competition);
      top = ranked.slice(0, limit).map((r, idx) => ({
        submissionId: r.submissionId,
        postId: r.postId,
        userId: r.userId || r.user?._id || r.user || null,
        rank: idx + 1,
        ...showcaseScoreFields(r),
      }));
    }

    competition.showcase = {
      publishedAt: new Date(),
      entries: top,
    };
    sanitizeCompetitionDoc(competition);
    await competition.save();

    try {
      const regs = await CommunityEventRegistration.find({
        eventId,
        status: 'active',
      })
        .select('userId teamId')
        .lean();
      const recipientIds = new Set();
      regs.forEach((reg) => {
        const uid = String(reg.userId?._id || reg.userId || '');
        if (uid) recipientIds.add(uid);
      });
      const teamIds = [
        ...new Set(regs.map((r) => String(r.teamId?._id || r.teamId || '')).filter(Boolean)),
      ];
      if (teamIds.length) {
        const teams = await CommunityEventTeam.find({ _id: { $in: teamIds } })
          .select('captainId memberIds')
          .lean();
        teams.forEach((team) => {
          [team.captainId, ...(team.memberIds || [])].forEach((id) => {
            const s = String(id?._id || id || '');
            if (s) recipientIds.add(s);
          });
        });
      }
      const pageName = page.name || 'community';
      await notifyCommunityEventOnce({
        type: 'community_event_showcase_published',
        fromUser: req.user._id,
        userIds: [...recipientIds],
        metadata: {
          kind: 'community_event_showcase_published',
          connectPageId: event.connectPageId.toString(),
          eventId: event._id.toString(),
          pageName,
          eventTitle: event.title,
          message: `published winners for ${event.title}`,
        },
        title: 'Event winners',
        body: `Winners are up for ${event.title}`,
        data: {
          connectPageId: event.connectPageId.toString(),
          eventId: event._id.toString(),
          pageName,
          eventTitle: event.title,
          kind: 'community_event_showcase_published',
        },
      });
    } catch (e) {
      logger.warn('showcase notify failed:', e?.message);
    }

    return sendSuccess(res, 200, 'Showcase published', {
      showcase: competition.showcase,
      competition,
    });
  } catch (error) {
    logger.error('publishCompetitionShowcase error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to publish showcase');
  }
};

async function resolveQuizImageUrl(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (/^https?:\/\//i.test(value)) return value;
  try {
    const signed = await generateSignedUrl(value, 'IMAGE');
    return signed && /^https?:\/\//i.test(signed) ? signed : '';
  } catch (error) {
    logger.warn('resolveQuizImageUrl failed:', error?.message);
    return '';
  }
}

/** Persist a storage key or legacy https URL; never overwrite a key with a signed display URL. */
function resolveIncomingQuizImage(q, prior) {
  const imageKey = String(q?.imageKey || '').trim().slice(0, 2000);
  const imageUrl = String(q?.imageUrl || '').trim().slice(0, 2000);
  const candidate = imageKey || imageUrl;
  if (!candidate) return '';
  const candidateIsHttp = /^https?:\/\//i.test(candidate);
  const priorValue = String(prior?.imageUrl || '').trim();
  if (
    candidateIsHttp &&
    priorValue &&
    !/^https?:\/\//i.test(priorValue) &&
    (!imageKey || /^https?:\/\//i.test(imageKey))
  ) {
    return priorValue;
  }
  return candidate;
}

async function mapQuizQuestion(q, { includeCorrectKey = false, includeImageKey = false } = {}) {
  const imageKey = String(q.imageUrl || '').trim();
  return {
    _id: q._id,
    order: q.order,
    prompt: q.prompt,
    imageUrl: await resolveQuizImageUrl(imageKey),
    ...(includeImageKey ? { imageKey } : {}),
    options: q.options || [],
    ...(includeCorrectKey ? { correctKey: q.correctKey } : {}),
  };
}

/** Host: upload a quiz question image (before event start). */
const uploadQuizImage = async (req, res) => {
  try {
    const { eventId } = req.params;
    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    if (!isQuizOnlyMedia(event.allowedEntryMedia)) {
      return sendError(res, 'VALIDATION_FAILED', 'This event is not a quiz event');
    }
    const page = await loadPage(event.connectPageId);
    if (!page || (!canManageCommunity(page, req.user._id) && !isEventHost(event, req.user._id))) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only hosts can upload quiz images');
    }
    const existingCount = await CommunityEventQuizQuestion.countDocuments({ eventId });
    if (!canEditQuizQuestions(event, existingCount)) {
      return sendError(
        res,
        'VALIDATION_FAILED',
        'Cannot edit questions once the quiz is live. Questions can only be changed before the start, or while the quiz is on hold.'
      );
    }
    const file = req.file;
    if (!file) {
      return sendError(res, 'VALIDATION_FAILED', 'No image file provided');
    }
    const extension = file.originalname?.split('.').pop() || 'jpg';
    const storageKey = buildMediaKey({
      type: 'quiz-question',
      userId: req.user._id.toString(),
      entityId: String(eventId),
      filename: file.originalname || 'quiz.jpg',
      extension,
    });
    await uploadObject(file.buffer, storageKey, file.mimetype);
    const signedUrl = await generateSignedUrl(storageKey, 'IMAGE');
    return sendSuccess(res, 200, 'Quiz image uploaded', {
      storageKey,
      signedUrl: signedUrl || '',
    });
  } catch (error) {
    logger.error('uploadQuizImage error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to upload quiz image');
  }
};

/** Host: list quiz questions (includes correctKey). */
const listQuizQuestions = async (req, res) => {
  try {
    const { eventId } = req.params;
    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    const page = await loadPage(event.connectPageId);
    const isHost =
      page &&
      (canManageCommunity(page, req.user._id) || isEventHost(event, req.user._id));
    const questions = await CommunityEventQuizQuestion.find({ eventId })
      .sort({ order: 1, createdAt: 1 })
      .lean();
    const mapped = await Promise.all(
      questions.map((q) =>
        mapQuizQuestion(q, { includeCorrectKey: !!isHost, includeImageKey: !!isHost })
      )
    );
    const editable = canEditQuizQuestions(event, questions.length);
    return sendSuccess(res, 200, 'Quiz questions', {
      questions: mapped,
      canEdit: !!isHost && editable,
      canEditCorrectAnswers: !!isHost && editable,
      availability: isHost ? describeQuizAvailability(event, questions.length) : undefined,
    });
  } catch (error) {
    logger.error('listQuizQuestions error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to load quiz questions');
  }
};

/** Host: replace/set quiz questions (before event start). */
const upsertQuizQuestions = async (req, res) => {
  try {
    const { eventId } = req.params;
    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    if (!isQuizOnlyMedia(event.allowedEntryMedia)) {
      return sendError(res, 'VALIDATION_FAILED', 'This event is not a quiz event');
    }
    const page = await loadPage(event.connectPageId);
    if (!page || (!canManageCommunity(page, req.user._id) && !isEventHost(event, req.user._id))) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only hosts can edit quiz questions');
    }
    const priorCount = await CommunityEventQuizQuestion.countDocuments({ eventId });
    if (!canEditQuizQuestions(event, priorCount)) {
      return sendError(
        res,
        'VALIDATION_FAILED',
        'Cannot edit questions once the quiz is live. Questions can only be changed before the start, or while the quiz is on hold.'
      );
    }
    const raw = Array.isArray(req.body?.questions) ? req.body.questions : [];
    if (!raw.length) {
      return sendError(res, 'VALIDATION_FAILED', 'Add at least one quiz question');
    }
    const existing = await CommunityEventQuizQuestion.find({ eventId })
      .sort({ order: 1, createdAt: 1 })
      .lean();
    const existingById = new Map(existing.map((q) => [String(q._id), q]));
    const keepIds = new Set();
    const saved = [];
    for (let i = 0; i < raw.length; i += 1) {
      const q = raw[i] || {};
      const prompt = String(q.prompt || '').trim().slice(0, 2000);
      const options = Array.isArray(q.options)
        ? q.options
            .map((o, oi) => ({
              key: String(o?.key || String.fromCharCode(65 + oi))
                .trim()
                .slice(0, 8),
              text: String(o?.text || '').trim().slice(0, 500),
            }))
            .filter((o) => o.key && o.text)
        : [];
      const correctKey = String(q.correctKey || '').trim().slice(0, 8);
      // Editable until event start (gated above). Preserve docs by id when possible.
      const incomingId = q._id || q.id ? String(q._id || q.id) : '';
      const prior = incomingId ? existingById.get(incomingId) : null;
      if (incomingId && !prior) {
        return sendError(
          res,
          'VALIDATION_FAILED',
          `Question ${i + 1}: unknown question id — reload and try again`
        );
      }
      if (!prompt || options.length < 2 || !options.some((o) => o.key === correctKey)) {
        return sendError(
          res,
          'VALIDATION_FAILED',
          `Question ${i + 1} needs a prompt, 2+ options, and a valid correctKey`
        );
      }
      // The image is optional — a question can be text-only.
      const imageUrl = resolveIncomingQuizImage(q, prior);
      let doc;
      if (prior) {
        doc = await CommunityEventQuizQuestion.findByIdAndUpdate(
          prior._id,
          {
            $set: {
              order: i,
              prompt,
              imageUrl,
              options,
              correctKey,
            },
          },
          { new: true }
        ).lean();
        keepIds.add(String(prior._id));
      } else {
        doc = await CommunityEventQuizQuestion.create({
          eventId: event._id,
          connectPageId: event.connectPageId,
          order: i,
          prompt,
          imageUrl,
          options,
          correctKey,
          createdBy: req.user._id,
        });
        doc = doc.toObject ? doc.toObject() : doc;
        keepIds.add(String(doc._id));
      }
      saved.push(doc);
    }
    const staleIds = existing.map((q) => q._id).filter((id) => !keepIds.has(String(id)));
    if (staleIds.length) {
      await CommunityEventQuizQuestion.deleteMany({ _id: { $in: staleIds } });
    }
    const competition = await CommunityEventCompetition.findOne({ eventId });
    if (competition) {
      competition.scoringSystem = 'quiz';
      competition.allowedMedia = ['quiz'];
      await competition.save();
    }
    // Track readiness: first save stamps the time (decides auto-live vs. needs a manual release).
    event.quizQuestionCount = saved.length;
    if (!event.quizFirstQuestionsAt) event.quizFirstQuestionsAt = new Date();
    await event.save();
    const availability = describeQuizAvailability(event, saved.length);
    return sendSuccess(res, 200, 'Quiz questions saved', {
      count: saved.length,
      availability,
      questions: await Promise.all(
        saved.map((q, i) =>
          mapQuizQuestion({ ...q, order: i }, { includeCorrectKey: true, includeImageKey: true })
        )
      ),
    });
  } catch (error) {
    logger.error('upsertQuizQuestions error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to save quiz questions');
  }
};

/** Availability + the copy clients show (shared by status, list and save responses). */
function describeQuizAvailability(event, questionCount, now = Date.now()) {
  const a = quizAvailability(event, questionCount, now);
  const message =
    a.state === 'preparing'
      ? QUIZ_COPY.preparing
      : a.state === 'on_hold'
        ? a.readyToRelease
          ? QUIZ_COPY.onHoldReadyParticipant
          : QUIZ_COPY.onHoldParticipant
        : a.state === 'scheduled'
          ? QUIZ_COPY.scheduled
          : '';
  return {
    state: a.state,
    questionCount,
    hasQuestions: a.hasQuestions,
    readyToRelease: a.readyToRelease,
    graceEndsAt: a.graceEndsAt ? new Date(a.graceEndsAt).toISOString() : null,
    releasedAt: event.quizReleasedAt || null,
    extendedMs: event.quizHoldExtendedMs || 0,
    message,
  };
}

/** Anyone: is the quiz open? Hosts also learn what they need to do. */
const getQuizStatus = async (req, res) => {
  try {
    const event = await CommunityEvent.findById(req.params.eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    if (!isQuizOnlyMedia(event.allowedEntryMedia)) {
      return sendError(res, 'VALIDATION_FAILED', 'This event is not a quiz event');
    }
    const count = await CommunityEventQuizQuestion.countDocuments({ eventId: event._id });
    const page = await loadPage(event.connectPageId);
    const isHost = !!page && (canManageCommunity(page, req.user._id) || isEventHost(event, req.user._id));
    const availability = describeQuizAvailability(event, count);
    const hostAction = !isHost
      ? null
      : availability.state === 'on_hold' && !availability.hasQuestions
        ? 'upload_questions'
        : availability.state === 'on_hold' && availability.readyToRelease
          ? 'release'
          : availability.state === 'preparing' || (availability.state === 'scheduled' && !availability.hasQuestions)
            ? 'upload_questions'
            : null;
    return sendSuccess(res, 200, 'Quiz status', {
      availability,
      isHost,
      hostAction,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
    });
  } catch (error) {
    logger.error('getQuizStatus error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to load quiz status');
  }
};

/** Host only: setup problems that would leave participants stuck (scoring off, nobody joined). */
const getEventReadiness = async (req, res) => {
  try {
    const event = await CommunityEvent.findById(req.params.eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    const page = await loadPage(event.connectPageId);
    const isHost = !!page && (canManageCommunity(page, req.user._id) || isEventHost(event, req.user._id));
    if (!isHost) return sendSuccess(res, 200, 'Event readiness', { isHost: false, issues: [] });
    const [competition, registrationCount] = await Promise.all([
      CommunityEventCompetition.findOne({ eventId: event._id }).lean(),
      CommunityEventRegistration.countDocuments({ eventId: event._id, status: 'active' }),
    ]);
    const issues = eventReadiness({
      event,
      competition,
      registrationCount,
      isQuiz: isQuizOnlyMedia(event.allowedEntryMedia),
    });
    return sendSuccess(res, 200, 'Event readiness', { isHost: true, issues });
  } catch (error) {
    logger.error('getEventReadiness error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to load event readiness');
  }
};

/** Everyone who registered (individuals + team members) — used for quiz open / hold notices. */
async function activeRegistrantIds(eventId) {
  const regs = await CommunityEventRegistration.find({
    eventId,
    status: 'active',
    userId: { $ne: null },
  })
    .select('userId')
    .lean();
  return [...new Set(regs.map((r) => String(r.userId?._id || r.userId)).filter(Boolean))];
}

/**
 * Host: open a held quiz. Extends the end time by the delay so no participant loses time,
 * tells the chats, and notifies every registrant.
 */
const releaseQuiz = async (req, res) => {
  try {
    const event = await CommunityEvent.findById(req.params.eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    if (!isQuizOnlyMedia(event.allowedEntryMedia)) {
      return sendError(res, 'VALIDATION_FAILED', 'This event is not a quiz event');
    }
    const page = await loadPage(event.connectPageId);
    if (!page || (!canManageCommunity(page, req.user._id) && !isEventHost(event, req.user._id))) {
      return sendError(res, 'BUSINESS_INSUFFICIENT_PERMISSIONS', 'Only hosts can release the quiz');
    }
    if (event.status === 'cancelled') {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'This event was cancelled');
    }
    const count = await CommunityEventQuizQuestion.countDocuments({ eventId: event._id });
    const current = quizAvailability(event, count);
    if (current.state === 'live') {
      return sendSuccess(res, 200, 'Quiz is already live', {
        availability: describeQuizAvailability(event, count),
      });
    }
    if (!current.hasQuestions) {
      return sendError(res, 'VALIDATION_FAILED', 'Add the quiz questions before releasing the quiz');
    }
    if (current.state !== 'on_hold') {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', 'The quiz is not on hold');
    }

    const now = Date.now();
    const startMs = new Date(event.startsAt).getTime();
    const delayMs = Math.max(0, now - startMs);
    event.quizReleasedAt = new Date(now);
    event.quizHoldExtendedMs = delayMs;
    if (event.endsAt) {
      event.endsAt = new Date(new Date(event.endsAt).getTime() + delayMs);
    }
    await event.save();
    // Competition overlay windows follow the event again.
    await CommunityEventCompetition.updateOne(
      { eventId: event._id },
      { $set: { startsAt: null, endsAt: null } }
    ).catch(() => null);

    const endLabel = formatWhen(new Date(event.endsAt).getTime(), event.timezone);
    const chatText = `Quiz is open · ${event.title}\nEnds: ${endLabel} (extended by the delay, so no time is lost)\nGood luck!`;
    await appendSystemChatMessage(event.announcementChatId, chatText, req.user._id);
    await appendSystemChatMessage(event.chatId, chatText, req.user._id);
    try {
      await notifyEventSettingsUpdated({
        event,
        page,
        fromUser: req.user,
        userIds: await activeRegistrantIds(event._id),
        title: 'Quiz is now open',
        body: `${event.title}: the host released the quiz. You have until ${endLabel}.`,
        changeKind: 'quiz_released',
        changeToken: String(now),
      });
    } catch (notifyErr) {
      logger.warn('releaseQuiz notify failed:', notifyErr?.message);
    }
    return sendSuccess(res, 200, 'Quiz released', {
      availability: describeQuizAvailability(event, count),
      endsAt: event.endsAt,
      extendedMs: delayMs,
    });
  } catch (error) {
    logger.error('releaseQuiz error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to release quiz');
  }
};

/** Participant: start or resume quiz (questions without correctKey). */
const startQuizAttempt = async (req, res) => {
  try {
    const { eventId } = req.params;
    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    if (!isQuizOnlyMedia(event.allowedEntryMedia)) {
      return sendError(res, 'VALIDATION_FAILED', 'This event is not a quiz event');
    }
    const now = Date.now();
    const start = new Date(event.startsAt).getTime();
    const end = event.endsAt ? new Date(event.endsAt).getTime() : null;
    if (!Number.isFinite(start) || now < start) {
      return sendError(res, 'VALIDATION_FAILED', 'Quiz is not open yet');
    }
    const questions = await CommunityEventQuizQuestion.find({ eventId })
      .sort({ order: 1, createdAt: 1 })
      .lean();
    // Hold check comes BEFORE the window check: a held quiz is not "ended", it is waiting.
    const availability = quizAvailability(event, questions.length, now);
    if (availability.state === 'preparing') {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', QUIZ_COPY.preparing);
    }
    if (availability.state === 'on_hold') {
      return sendError(
        res,
        'BUSINESS_INVALID_OPERATION',
        availability.readyToRelease ? QUIZ_COPY.onHoldReadyParticipant : QUIZ_COPY.onHoldParticipant
      );
    }
    if (end != null && now > end) {
      return sendError(res, 'VALIDATION_FAILED', 'Quiz window has ended');
    }
    // Host turned scoring off: results would be lost, so wait rather than let people play for nothing.
    const quizCompetition = await CommunityEventCompetition.findOne({ eventId }).select('enabled').lean();
    if (quizCompetition && quizCompetition.enabled === false) {
      return sendError(res, 'BUSINESS_INVALID_OPERATION', READINESS_COPY.participantWaiting);
    }
    const reg = await CommunityEventRegistration.findOne({
      eventId,
      userId: req.user._id,
      status: 'active',
    });
    if (!reg) {
      return sendError(res, 'BUSINESS_RULE_VIOLATION', 'Register for the event before taking the quiz');
    }
    if (!questions.length) {
      return sendError(res, 'VALIDATION_FAILED', 'Quiz questions are not ready yet');
    }
    let attempt = await CommunityEventQuizAttempt.findOne({
      eventId,
      userId: req.user._id,
    });
    if (attempt?.status === 'completed') {
      return sendSuccess(res, 200, 'Quiz already completed', {
        attempt: {
          status: 'completed',
          correctCount: attempt.correctCount,
          totalQuestions: attempt.totalQuestions,
          durationMs: attempt.durationMs,
          completedAt: attempt.completedAt,
        },
        questions: [],
        alreadyCompleted: true,
      });
    }
    if (!attempt) {
      attempt = await CommunityEventQuizAttempt.create({
        eventId,
        connectPageId: event.connectPageId,
        userId: req.user._id,
        registrationId: reg._id,
        status: 'in_progress',
        startedAt: new Date(),
        totalQuestions: questions.length,
        questionOrder: resolveQuestionOrder(questions.map((q) => q._id), []),
        answers: [],
      });
    } else {
      const nextOrder = resolveQuestionOrder(
        questions.map((q) => q._id),
        attempt.questionOrder || []
      );
      const savedOrder = (attempt.questionOrder || []).map((id) => String(id));
      if (savedOrder.join(',') !== nextOrder.join(',')) {
        attempt.questionOrder = nextOrder;
        await attempt.save();
      }
    }
    const orderedQuestions = orderQuestions(questions, attempt.questionOrder || []);
    return sendSuccess(res, 200, 'Quiz started', {
      attempt: {
        _id: attempt._id,
        status: attempt.status,
        startedAt: attempt.startedAt,
        answeredCount: (attempt.answers || []).length,
      },
      questions: await Promise.all(
        orderedQuestions.map((q, index) => mapQuizQuestion({ ...q, order: index }))
      ),
      hint: 'You can start and finish anytime between the event start and end time.',
    });
  } catch (error) {
    logger.error('startQuizAttempt error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to start quiz');
  }
};

/** Participant: submit all answers and finalize ranking metrics. */
const submitQuizAttempt = async (req, res) => {
  try {
    const { eventId } = req.params;
    const event = await CommunityEvent.findById(eventId);
    if (!event) return sendError(res, 'RESOURCE_NOT_FOUND', 'Event not found');
    const now = Date.now();
    const start = new Date(event.startsAt).getTime();
    const end = event.endsAt ? new Date(event.endsAt).getTime() : null;
    if (!Number.isFinite(start) || now < start) {
      return sendError(res, 'VALIDATION_FAILED', 'Quiz is not open yet');
    }
    if (end != null && now > end) {
      return sendError(res, 'VALIDATION_FAILED', 'Quiz window has ended');
    }
    const attempt = await CommunityEventQuizAttempt.findOne({
      eventId,
      userId: req.user._id,
    });
    if (!attempt) {
      return sendError(res, 'RESOURCE_NOT_FOUND', 'Start the quiz first');
    }
    if (attempt.status === 'completed') {
      return sendSuccess(res, 200, 'Quiz already completed', {
        attempt: {
          status: 'completed',
          correctCount: attempt.correctCount,
          totalQuestions: attempt.totalQuestions,
          durationMs: attempt.durationMs,
        },
      });
    }
    const questions = await CommunityEventQuizQuestion.find({ eventId }).lean();
    const byId = Object.fromEntries(questions.map((q) => [q._id.toString(), q]));
    const rawAnswers = Array.isArray(req.body?.answers) ? req.body.answers : [];
    let correctCount = 0;
    const answers = [];
    for (const a of rawAnswers) {
      const qid = String(a?.questionId || '');
      const q = byId[qid];
      if (!q) continue;
      const selectedKey = String(a?.selectedKey || '').trim();
      const correct = selectedKey === q.correctKey;
      if (correct) correctCount += 1;
      answers.push({
        questionId: q._id,
        selectedKey,
        correct,
        answeredAt: new Date(),
      });
    }
    const completedAt = new Date();
    const durationMs = Math.max(
      0,
      completedAt.getTime() - new Date(attempt.startedAt).getTime()
    );
    attempt.answers = answers;
    attempt.correctCount = correctCount;
    attempt.totalQuestions = questions.length;
    attempt.completedAt = completedAt;
    attempt.durationMs = durationMs;
    attempt.status = 'completed';
    await attempt.save();
    return sendSuccess(res, 200, 'Quiz submitted', {
      attempt: {
        status: 'completed',
        correctCount,
        totalQuestions: questions.length,
        durationMs,
        completedAt,
      },
    });
  } catch (error) {
    logger.error('submitQuizAttempt error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to submit quiz');
  }
};

const getCompetitionShowcase = async (req, res) => {
  try {
    const { eventId } = req.params;
    const competition = await CommunityEventCompetition.findOne({ eventId }).lean();
    if (!competition) return sendError(res, 'RESOURCE_NOT_FOUND', 'Competition not found');
    const showcase = competition.showcase || { publishedAt: null, entries: [] };
    if (!showcase.publishedAt || !showcase.entries?.length) {
      return sendSuccess(res, 200, 'Showcase', { showcase: { publishedAt: null, entries: [] } });
    }

    // Published order stays; points always mirror the points table.
    try {
      if (competition.frozen) {
        await snapshotSubmissionMetrics(competition._id, { onlyMissing: true });
      }
      const { ranked } = await computeCompetitionRanking(competition);
      const bySubmission = new Map(
        ranked.filter((r) => r.submissionId).map((r) => [String(r.submissionId), r])
      );
      showcase.entries = showcase.entries.map((e) => {
        const live = bySubmission.get(String(e.submissionId));
        return live ? { ...e, ...showcaseScoreFields(live) } : e;
      });
    } catch (refreshErr) {
      logger.warn('getCompetitionShowcase points refresh failed:', refreshErr?.message);
    }

    // Quiz events publish winners without a post. Older showcases were saved before the score /
    // time fields existed in the schema (Mongoose dropped them), so rebuild them from the attempts.
    const isQuizShowcase = (competition.scoringSystem || 'legacy') === 'quiz';
    if (isQuizShowcase) {
      try {
        const attempts = await CommunityEventQuizAttempt.find({ eventId, status: 'completed' })
          .select('userId correctCount totalQuestions durationMs')
          .lean();
        const byUser = new Map(attempts.map((a) => [String(a.userId), a]));
        showcase.entries = showcase.entries.map((e) => {
          const a = byUser.get(String(e.userId));
          if (!a) return e;
          return {
            ...e,
            correctCount: e.correctCount ?? a.correctCount ?? 0,
            totalQuestions: e.totalQuestions ?? a.totalQuestions ?? 0,
            durationMs: e.durationMs ?? a.durationMs ?? null,
          };
        });
      } catch (quizErr) {
        logger.warn('getCompetitionShowcase quiz fields failed:', quizErr?.message);
      }
    }

    const postIds = showcase.entries.map((e) => e.postId).filter(Boolean);
    const userIds = showcase.entries.map((e) => e.userId).filter(Boolean);
    const [posts, users] = await Promise.all([
      Post.find({ _id: { $in: postIds } })
        .select('type caption thumbnailUrl imageUrl images storageKey storageKeys')
        .lean(),
      User.find({ _id: { $in: userIds } })
        .select('fullName username profilePic profilePicStorageKey')
        .lean(),
    ]);
    // Profile photos are stored as keys / expiring links — sign them so clients can show them.
    const signedPics = await Promise.all(users.map((u) => resolveProfilePic(u).catch(() => '')));
    users.forEach((u, i) => {
      u.profilePic = signedPics[i] || '';
      delete u.profilePicStorageKey;
    });
    const previews = await Promise.all(posts.map((p) => resolveCompetitionPostPreview(p)));
    const postById = Object.fromEntries(
      posts.map((p, i) => [p._id.toString(), previews[i] || p])
    );
    const userById = Object.fromEntries(users.map((u) => [u._id.toString(), u]));

    return sendSuccess(res, 200, 'Showcase', {
      showcase: {
        publishedAt: showcase.publishedAt,
        kind: isQuizShowcase ? 'quiz' : 'entries',
        entries: showcase.entries.map((e) => ({
          ...e,
          post: postById[e.postId?.toString()] || null,
          user: userById[e.userId?.toString()] || null,
        })),
      },
    });
  } catch (error) {
    logger.error('getCompetitionShowcase error:', error);
    return sendError(res, 'SERVER_ERROR', 'Failed to load showcase');
  }
};

module.exports = {
  searchCommunityMembers,
  listCommunityRoles,
  assignCommunityRole,
  revokeCommunityRole,
  listGroupChats,
  createGroupChat,
  joinGroupChat,
  listGroupJoinRequests,
  reviewGroupJoinRequest,
  inviteToGroupChat,
  listEventsFeed,
  listEvents,
  createEvent,
  getEvent,
  updateEvent,
  registerForEvent,
  leaveEvent,
  createEventTeam,
  acceptTeamInvite,
  declineTeamInvite,
  cancelTeamInvite,
  replaceTeamInvites,
  joinCompetitionForTeam,
  withdrawEventTeam,
  leaveEventTeam,
  listEventJoinRequests,
  reviewEventJoinRequest,
  openEventHostDm,
  upsertCompetition,
  submitCompetitionEntry,
  removeCompetitionSubmission,
  getCompetitionEntries,
  getCompetitionEntryEligibility,
  getCompetitionLeaderboard,
  scoreCompetitionSubmission,
  setCompetitionCreativeScore,
  setCompetitionCustomScore,
  publishCompetitionShowcase,
  getCompetitionShowcase,
  listQuizQuestions,
  getQuizStatus,
  getEventReadiness,
  releaseQuiz,
  uploadQuizImage,
  upsertQuizQuestions,
  startQuizAttempt,
  submitQuizAttempt,
};
