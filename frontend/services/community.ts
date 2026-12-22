import api from './api';
import { parseError } from '../utils/errorCodes';

async function unwrap<T>(promise: Promise<any>): Promise<T> {
  try {
    const response = await promise;
    return (response.data?.data ?? response.data) as T;
  } catch (error: any) {
    const parsed = parseError(error);
    throw new Error(parsed.userMessage);
  }
}

export type CommunityRole = 'owner' | 'admin' | 'moderator' | 'member' | null;

export type CommunityGroupChat = {
  _id: string;
  connectPageId: string;
  name: string;
  description?: string;
  privacy: 'public' | 'request' | 'invite';
  requireJoinProof?: boolean;
  proofPrompt?: string;
  chatId: string;
  memberCount?: number;
  isDefault?: boolean;
  isMember?: boolean;
  joinRequestPending?: boolean;
  canManage?: boolean;
};

export type AllowedEntryMedia = 'post' | 'short' | 'long_video' | 'other' | 'quiz';

export type EventTemplateKey =
  | 'best_short'
  | 'photo_dump'
  | 'long_story'
  | 'open_media'
  | 'team_challenge'
  | 'quiz';

export type JudgeScoreMode = 'scale_1_10' | 'free';

/** Display-only prize for one finishing place. */
export type EventPrizePlace = { place: number; amount: number };

export type CommunityEvent = {
  _id: string;
  connectPageId: string;
  title: string;
  description?: string;
  startsAt: string;
  endsAt?: string | null;
  /** Server-computed: completion time (endsAt ?? startsAt) has passed. */
  isCompleted?: boolean;
  /** Server-computed: event has started, so registration/team joins are closed. */
  registrationClosed?: boolean;
  /** Server-computed: 48h past completion; listed under Completed only. */
  isArchived?: boolean;
  completedAt?: string | null;
  archivesAt?: string | null;
  /** IANA timezone for wall-clock display (e.g. Asia/Kolkata). */
  timezone?: string | null;
  location?: { address?: string; coordinates?: { latitude?: number; longitude?: number } };
  coverImage?: string;
  maxParticipants?: number | null;
  /** Required roster size for team / both events. */
  teamSize?: number | null;
  visibility?: string;
  participationMode: 'individual' | 'group' | 'both';
  /** Multi-select: post | short | long_video | other. Legacy string 'all'|'both'|single kind still accepted on read. */
  allowedEntryMedia?: AllowedEntryMedia[] | AllowedEntryMedia | 'all' | 'both';
  /** total = shared cap; per_type = cap for each allowed media kind. */
  entryQuotaMode?: 'total' | 'per_type';
  maxEntriesTotal?: number;
  maxEntriesByType?: Partial<Record<AllowedEntryMedia, number>>;
  templateKey?: EventTemplateKey | null;
  /** Display-only prize purse (no payouts in v1). */
  prizesEnabled?: boolean;
  prizeCurrency?: string;
  prizePlaces?: EventPrizePlace[];
  /** Server-computed sum of prizePlaces amounts. */
  prizeTotal?: number;
  rulesEnabled?: boolean;
  rulesText?: string;
  /** Server-computed: allowedEntryMedia is quiz-only. */
  isQuizEvent?: boolean;
  hostIds?: string[];
  registrationOpen?: boolean;
  participantCount?: number;
  waitlistCount?: number;
  chatId?: string | null;
  announcementChatId?: string | null;
  status?: string;
  isRegistered?: boolean;
  isWaitlisted?: boolean;
  /** Private event: member has a pending join request awaiting host Accept/Deny. */
  joinRequestPending?: boolean;
  /** Host-only: number of pending join requests for this event. */
  pendingJoinRequestCount?: number;
  isFull?: boolean;
  registrationStatus?: 'active' | 'waitlisted' | 'cancelled' | 'pending' | 'rejected' | null;
  canManage?: boolean;
  /** Viewer is community owner, staff, or active follower. */
  isCommunityMember?: boolean;
  /** True when event is members-only/private and viewer is not a community member. */
  requiresMembership?: boolean;
  myTeam?: {
    _id?: string;
    chatId?: string;
    name?: string;
    captainId?: string | null;
    isCaptain?: boolean;
    isMember?: boolean;
    invitePending?: boolean;
    communityApprovalPending?: boolean;
    isComplete?: boolean;
    canJoinCompetition?: boolean;
    joinedCompetition?: boolean;
    expectedSize?: number;
    memberCount?: number;
    pendingCount?: number;
    pendingCommunityCount?: number;
    pendingInviteIds?: string[];
    pendingCommunityApprovalIds?: string[];
    pendingInvites?: Array<{
      _id: string;
      username?: string;
      fullName?: string;
      profilePic?: string;
    }>;
    pendingCommunityApprovals?: Array<{
      _id: string;
      username?: string;
      fullName?: string;
      profilePic?: string;
    }>;
    openInviteSlots?: number;
    status?: string;
  } | null;
  competition?: CommunityCompetition | null;
  /** Present on global events feed */
  page?: {
    _id?: string;
    name?: string;
    profileImage?: string;
    category?: string;
    type?: string;
  } | null;
  createdAt?: string;
  updatedAt?: string;
};

export type PointsAxisMethod = 'absolute' | 'ratio';

export type CompetitionCustomColumn = {
  id: string;
  label: string;
  enabled: boolean;
};

export type CompetitionCustomBreakdown = {
  columnId: string;
  label: string;
  score?: number | null;
  points: number;
};

export type CompetitionPointsConfig = {
  places: number;
  placePoints: number[];
  views: { enabled: boolean; method: PointsAxisMethod };
  likes: { enabled: boolean; method: PointsAxisMethod };
  creative: { enabled: boolean };
  customColumns?: CompetitionCustomColumn[];
};

export type CommunityCompetition = {
  _id: string;
  eventId: string;
  enabled: boolean;
  rankBy: 'likes' | 'views';
  rankMode?: 'engagement' | 'judges' | 'hybrid';
  judgeWeight?: number;
  scoringSystem?: 'legacy' | 'points_table' | 'quiz';
  /** free = any non-negative number (Others-only events). */
  judgeScoreMode?: JudgeScoreMode;
  prizesEnabled?: boolean;
  prizeCurrency?: string;
  prizePlaces?: EventPrizePlace[];
  rulesEnabled?: boolean;
  pointsConfig?: CompetitionPointsConfig;
  judgeIds?: string[];
  allowedMedia?: AllowedEntryMedia[] | AllowedEntryMedia | 'all' | 'both';
  entryQuotaMode?: 'total' | 'per_type';
  maxEntriesTotal?: number;
  maxEntriesByType?: Partial<Record<AllowedEntryMedia, number>>;
  rulesText?: string;
  submissionsOpen?: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
  frozen?: boolean;
  showcase?: {
    publishedAt?: string | null;
    entries?: Array<{
      submissionId?: string;
      postId?: string;
      userId?: string;
      rank?: number;
      metric?: number;
      viewPoints?: number;
      likePoints?: number;
      creativePoints?: number;
      customColumnPoints?: number;
      customBreakdown?: CompetitionCustomBreakdown[];
      totalPoints?: number;
      /** Quiz events: score + time (no post). */
      correctCount?: number;
      totalQuestions?: number;
      durationMs?: number | null;
      post?: any;
      user?: any;
    }>;
    /** 'quiz' when the winners come from quiz attempts instead of posts. */
    kind?: 'quiz' | 'entries';
  };
};

export type LeaderboardEntryThumb = {
  submissionId?: string;
  postId?: string;
  likes?: number;
  views?: number;
  metric?: number;
  totalPoints?: number;
  creativeScore?: number | null;
  post?: {
    _id?: string;
    type?: string;
    caption?: string;
    thumbnailUrl?: string;
    imageUrl?: string;
    images?: string[];
  } | null;
};

export type LeaderboardRow = {
  /** Competitive place among finishers only; null while awaiting. */
  rank: number | null;
  mode: 'individual' | 'team';
  metric: number;
  likes: number;
  views: number;
  engagement?: number;
  judgeScore?: number | null;
  judgeCount?: number;
  creativeScore?: number | null;
  customScores?: Record<string, number | null | undefined>;
  viewPoints?: number;
  likePoints?: number;
  creativePoints?: number;
  customColumnPoints?: number;
  customBreakdown?: CompetitionCustomBreakdown[];
  totalPoints?: number;
  user?: any;
  userId?: string | null;
  team?: any;
  post?: any;
  submissions?: any[];
  /** Up to 5 entry media thumbs for the standings strip */
  entries?: LeaderboardEntryThumb[];
  submissionId?: string;
  postId?: string;
  /** True when competitor is on the board from registration but has no entry yet */
  awaitingEntry?: boolean;
  onBoard?: boolean;
  /** Host / community staff label when this competitor also runs the event */
  boardRole?: 'host' | 'owner' | 'admin' | 'moderator' | null;
  /** Quiz mode */
  correctCount?: number;
  totalQuestions?: number;
  durationMs?: number | null;
  quizDurationLabel?: string | null;
  /** Viewer is this competitor (server may set on quiz boards). */
  isMine?: boolean;
};

export const searchCommunityMembers = (pageId: string, q = '', limit = 20) =>
  unwrap<{ members: any[] }>(
    api.get(`/api/v1/connect/page/${pageId}/members/search`, { params: { q, limit } })
  );

export const listCommunityRoles = (pageId: string) =>
  unwrap<{ owner: any; myRole: CommunityRole; staff: any[] }>(
    api.get(`/api/v1/connect/page/${pageId}/roles`)
  );

export const assignCommunityRole = (pageId: string, userId: string, role: 'admin' | 'moderator') =>
  unwrap(api.post(`/api/v1/connect/page/${pageId}/roles`, { userId, role }));

export const revokeCommunityRole = (pageId: string, userId: string) =>
  unwrap(api.delete(`/api/v1/connect/page/${pageId}/roles/${userId}`));

export const listGroupChats = (pageId: string) =>
  unwrap<{ groupChats: CommunityGroupChat[] }>(
    api.get(`/api/v1/connect/page/${pageId}/group-chats`)
  );

export const createGroupChat = (
  pageId: string,
  body: {
    name: string;
    description?: string;
    privacy?: 'public' | 'request' | 'invite';
    requireJoinProof?: boolean;
    proofPrompt?: string;
  }
) => unwrap<{ groupChat: CommunityGroupChat }>(api.post(`/api/v1/connect/page/${pageId}/group-chats`, body));

export const joinGroupChat = (
  groupChatId: string,
  body?: { proofText?: string; proofFileUrl?: string }
) => unwrap(api.post(`/api/v1/connect/group-chats/${groupChatId}/join`, body || {}));

export const inviteToGroupChat = (groupChatId: string, userId: string) =>
  unwrap(api.post(`/api/v1/connect/group-chats/${groupChatId}/invite`, { userId }));

export const listGroupJoinRequests = (groupChatId: string) =>
  unwrap<{ requests: any[] }>(api.get(`/api/v1/connect/group-chats/${groupChatId}/join-requests`));

export const reviewGroupJoinRequest = (requestId: string, action: 'accept' | 'reject') =>
  unwrap(api.post(`/api/v1/connect/group-join-requests/${requestId}/review`, { action }));

/** `active` = upcoming/running/ended < 48h ago; `completed` = ended ≥ 48h ago. */
export type EventListScope = 'active' | 'completed';

export const listCommunityEvents = (
  pageId: string,
  page = 1,
  limit = 30,
  scope: EventListScope = 'active'
) =>
  unwrap<{
    events: CommunityEvent[];
    scope?: EventListScope;
    pagination?: { page: number; limit: number; total: number; totalPages: number; hasMore?: boolean };
  }>(api.get(`/api/v1/connect/page/${pageId}/events`, { params: { page, limit, scope } }));

/** Public events + events the current user has joined. */
export const listEventsFeed = (page = 1, limit = 20, scope: EventListScope = 'active') =>
  unwrap<{
    events: CommunityEvent[];
    scope?: EventListScope;
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>(api.get('/api/v1/connect/events', { params: { page, limit, scope } }));

export const createCommunityEvent = (pageId: string, body: Record<string, unknown>) =>
  unwrap<{ event: CommunityEvent }>(api.post(`/api/v1/connect/page/${pageId}/events`, body));

export const getCommunityEvent = (eventId: string) =>
  unwrap<{ event: CommunityEvent }>(api.get(`/api/v1/connect/events/${eventId}`));

export const updateCommunityEvent = (eventId: string, body: Record<string, unknown>) =>
  unwrap<{
    event: CommunityEvent;
    participationReconcile?: {
      modeChanged?: boolean;
      teamSizeChanged?: boolean;
      visibilityChanged?: boolean;
      registrationClosed?: boolean;
      eventCancelled?: boolean;
      teamsWithdrawn?: number;
      individualRegsCleared?: number;
      teamRegsCleared?: number;
      notifiedUserIds?: string[];
    } | null;
  }>(api.patch(`/api/v1/connect/events/${eventId}`, body));

export const registerForCommunityEvent = (eventId: string) =>
  unwrap<{
    registration?: any;
    isRegistered?: boolean;
    isWaitlisted?: boolean;
    joinRequestPending?: boolean;
  }>(api.post(`/api/v1/connect/events/${eventId}/register`));

export const leaveCommunityEvent = (eventId: string) =>
  unwrap<{ event: CommunityEvent }>(api.delete(`/api/v1/connect/events/${eventId}/register`));

export const createEventTeam = (
  eventId: string,
  body: { name: string; expectedSize: number; memberIds?: string[]; logo?: string }
) => unwrap<{ team: any }>(api.post(`/api/v1/connect/events/${eventId}/teams`, body));

export const acceptEventTeamInvite = (teamId: string) =>
  unwrap<{
    team?: any;
    joinRequestPending?: boolean;
    communityApprovalPending?: boolean;
    isRegistered?: boolean;
  }>(api.post(`/api/v1/connect/event-teams/${teamId}/accept`));

export const declineEventTeamInvite = (teamId: string) =>
  unwrap<{ team?: any }>(api.post(`/api/v1/connect/event-teams/${teamId}/decline`));

export const cancelEventTeamInvite = (teamId: string, body?: { userId?: string }) =>
  unwrap<{ team?: any; cancelledUserIds?: string[] }>(
    api.post(`/api/v1/connect/event-teams/${teamId}/invites/cancel`, body || {})
  );

export const replaceEventTeamInvites = (
  teamId: string,
  body: { memberIds: string[] }
) =>
  unwrap<{ team?: any; inviteIds?: string[]; expiredUserIds?: string[] }>(
    api.post(`/api/v1/connect/event-teams/${teamId}/invites`, body)
  );

export const withdrawEventTeam = (teamId: string) =>
  unwrap<{ team?: any }>(api.post(`/api/v1/connect/event-teams/${teamId}/withdraw`));

export const leaveEventTeam = (teamId: string) =>
  unwrap<{ team?: any }>(api.post(`/api/v1/connect/event-teams/${teamId}/leave`));

export const joinCompetitionForTeam = (teamId: string) =>
  unwrap<{
    team?: any;
    registration?: any;
    isRegistered?: boolean;
    joinRequestPending?: boolean;
  }>(api.post(`/api/v1/connect/event-teams/${teamId}/join-competition`));

export const listEventJoinRequests = (eventId: string) =>
  unwrap<{ requests: any[] }>(api.get(`/api/v1/connect/events/${eventId}/join-requests`));

export const reviewEventJoinRequest = (requestId: string, action: 'accept' | 'reject') =>
  unwrap(api.post(`/api/v1/connect/event-join-requests/${requestId}/review`, { action }));

export const openEventHostDm = (eventId: string, hostUserId: string) =>
  unwrap<{ chatId: string }>(api.post(`/api/v1/connect/events/${eventId}/host-dm`, { hostUserId }));

export const upsertEventCompetition = (eventId: string, body: Record<string, unknown>) =>
  unwrap<{
    competition: CommunityCompetition;
    competitionReconcile?: {
      submissionsClosed?: boolean;
      competitionDisabled?: boolean;
      notifiedUserIds?: string[];
    } | null;
  }>(api.post(`/api/v1/connect/events/${eventId}/competition`, body));

export const submitCompetitionEntry = (eventId: string, postId: string) =>
  unwrap(api.post(`/api/v1/connect/events/${eventId}/competition/submissions`, { postId }));

export const removeCompetitionSubmission = (eventId: string, submissionId: string, reason?: string) =>
  unwrap(
    api.delete(`/api/v1/connect/events/${eventId}/competition/submissions/${submissionId}`, {
      data: { reason },
    })
  );

export type CompetitionEntry = {
  submissionId: string;
  mode: 'individual' | 'team' | string;
  createdAt?: string;
  postId?: string;
  /** Denormalized kind from submission (needed so 'other' ≠ photo post). */
  entryMediaKind?: AllowedEntryMedia | null;
  post?: {
    _id?: string;
    type?: string;
    caption?: string;
    thumbnailUrl?: string;
    imageUrl?: string;
    images?: string[];
    communityEventId?: string;
    communityEventTitle?: string;
    communityPageName?: string;
    isCommunityEventEntry?: boolean;
  } | null;
  user?: {
    _id?: string;
    fullName?: string;
    username?: string;
    profilePic?: string;
  } | null;
  team?: { _id?: string; name?: string } | null;
  eventTitle?: string;
  pageName?: string;
  isCommunityEventEntry?: boolean;
  isMine?: boolean;
};

/** Server-side upload pre-check (quota is shared across a team). */
export type EntryEligibility = {
  ok: boolean;
  reason: string | null;
  mode?: 'individual' | 'team';
  used?: number;
  usedByKind?: Partial<Record<AllowedEntryMedia, number>>;
  allowedMedia?: AllowedEntryMedia[];
  kinds?: Partial<Record<AllowedEntryMedia, { ok: boolean; reason: string | null }>>;
};

export const getCompetitionEntryEligibility = (eventId: string, kind?: AllowedEntryMedia) =>
  unwrap<EntryEligibility>(
    api.get(`/api/v1/connect/events/${eventId}/competition/eligibility`, {
      params: kind ? { kind } : {},
    })
  );

export const getCompetitionEntries = (eventId: string, page = 1, limit = 40) =>
  unwrap<{
    competition: CommunityCompetition;
    event?: { _id?: string; title?: string };
    page?: { _id?: string; name?: string };
    entries: CompetitionEntry[];
    myEligibility?: EntryEligibility | null;
    total: number;
    pageNumber?: number;
    limit?: number;
    hasMore?: boolean;
    pagination?: { page: number; limit: number; total: number; hasMore?: boolean };
  }>(
    api.get(`/api/v1/connect/events/${eventId}/competition/entries`, {
      params: { page, limit },
    })
  );

export const getCompetitionLeaderboard = (eventId: string, limit = 100) =>
  unwrap<{
    competition: CommunityCompetition;
    leaderboard: LeaderboardRow[];
    rankBy: 'likes' | 'views';
    rankMode?: 'engagement' | 'judges' | 'hybrid';
    judgeWeight?: number;
    scoringSystem?: 'legacy' | 'points_table' | 'quiz';
    pointsConfig?: CompetitionPointsConfig;
    frozen: boolean;
    totalCompetitors?: number;
    truncated?: boolean;
  }>(
    api.get(`/api/v1/connect/events/${eventId}/competition/leaderboard`, {
      params: { limit },
    })
  );

export const scoreCompetitionSubmission = (
  eventId: string,
  submissionId: string,
  score: number
) =>
  unwrap(
    api.put(`/api/v1/connect/events/${eventId}/competition/submissions/${submissionId}/score`, {
      score,
    })
  );

export const setCompetitionCreativeScore = (
  eventId: string,
  submissionId: string,
  score: number
) =>
  unwrap<{ submissionId: string; creativeScore: number }>(
    api.put(
      `/api/v1/connect/events/${eventId}/competition/submissions/${submissionId}/creative-score`,
      { score }
    )
  );

export const setCompetitionCustomScore = (
  eventId: string,
  submissionId: string,
  columnId: string,
  score: number
) =>
  unwrap<{
    submissionId: string;
    columnId: string;
    label: string;
    score: number;
    customScores: Record<string, number>;
  }>(
    api.put(
      `/api/v1/connect/events/${eventId}/competition/submissions/${submissionId}/custom-score`,
      { columnId, score }
    )
  );

export const publishCompetitionShowcase = (eventId: string, limit = 5) =>
  unwrap<{ showcase: CommunityCompetition['showcase']; competition: CommunityCompetition }>(
    api.post(`/api/v1/connect/events/${eventId}/competition/showcase`, { limit })
  );

export const getCompetitionShowcase = (eventId: string) =>
  unwrap<{ showcase: NonNullable<CommunityCompetition['showcase']> }>(
    api.get(`/api/v1/connect/events/${eventId}/competition/showcase`)
  );

export type QuizOption = { key: string; text: string };

export type QuizQuestionInput = {
  _id?: string;
  prompt: string;
  imageUrl?: string;
  imageKey?: string;
  options: QuizOption[];
  correctKey: string;
};

export type QuizQuestion = {
  _id?: string;
  order?: number;
  prompt: string;
  imageUrl?: string;
  /** Raw storage key or legacy URL. Hosts use this when saving. */
  imageKey?: string;
  options: QuizOption[];
  /** Only returned to hosts. */
  correctKey?: string;
};

export type QuizState = 'scheduled' | 'preparing' | 'on_hold' | 'live';

export type QuizAvailability = {
  state: QuizState;
  questionCount: number;
  hasQuestions: boolean;
  /** Questions were added late — the host must tap Release to open the quiz. */
  readyToRelease: boolean;
  graceEndsAt: string | null;
  releasedAt?: string | null;
  extendedMs?: number;
  /** Friendly copy to show participants / hosts. */
  message: string;
};

export type QuizHostAction = 'upload_questions' | 'release' | null;

export type QuizAttemptSummary = {
  _id?: string;
  status: 'in_progress' | 'completed';
  startedAt?: string;
  completedAt?: string;
  answeredCount?: number;
  correctCount?: number;
  totalQuestions?: number;
  durationMs?: number | null;
};

export const listQuizQuestions = (eventId: string) =>
  unwrap<{
    questions: QuizQuestion[];
    canEdit?: boolean;
    canEditCorrectAnswers?: boolean;
    availability?: QuizAvailability;
  }>(
    api.get(`/api/v1/connect/events/${eventId}/quiz/questions`)
  );

/** Is the quiz open? Hosts also get what they need to do next. */
export const getQuizStatus = (eventId: string) =>
  unwrap<{
    availability: QuizAvailability;
    isHost: boolean;
    hostAction: QuizHostAction;
    startsAt: string;
    endsAt: string | null;
  }>(api.get(`/api/v1/connect/events/${eventId}/quiz/status`));

export type EventReadinessIssue = {
  code: 'scoring_not_started' | 'no_participants' | string;
  severity: 'warn' | 'info';
  title: string;
  message: string;
  action: 'start_competition' | null;
};

/** Host: setup problems that would leave participants stuck (empty list for everyone else). */
export const getEventReadiness = (eventId: string) =>
  unwrap<{ isHost: boolean; issues: EventReadinessIssue[] }>(
    api.get(`/api/v1/connect/events/${eventId}/readiness`)
  );

/** Unread messages per chat room for the caller (Chat / Announce / Team badges). */
export const getRoomUnreadCounts = (chatIds: string[]) =>
  unwrap<{ counts: Record<string, number> }>(
    api.post('/api/v1/chat/rooms/unread', { chatIds })
  );

/** Host: open a held quiz (end time moves out by the delay). */
export const releaseQuiz = (eventId: string) =>
  unwrap<{ availability: QuizAvailability; endsAt?: string; extendedMs?: number }>(
    api.post(`/api/v1/connect/events/${eventId}/quiz/release`)
  );

export const upsertQuizQuestions = (eventId: string, questions: QuizQuestionInput[]) =>
  unwrap<{ count: number; questions: QuizQuestion[]; availability?: QuizAvailability }>(
    api.put(`/api/v1/connect/events/${eventId}/quiz/questions`, { questions })
  );

export const uploadQuizImage = async (
  eventId: string,
  imageUri: string
): Promise<{ storageKey: string; signedUrl: string }> => {
  const formData = new FormData();
  formData.append('image', {
    uri: imageUri,
    type: 'image/jpeg',
    name: `quiz_${Date.now()}.jpg`,
  } as any);
  return unwrap<{ storageKey: string; signedUrl: string }>(
    api.post(`/api/v1/connect/events/${eventId}/quiz/image`, formData, {
      timeout: 120000,
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  );
};

// ---------- Live poll ----------
export type LivePollOption = {
  key: string;
  text: string;
  imageUrl: string;
  votes: number;
  percent: number;
};
export type LivePoll = {
  _id: string;
  eventId: string;
  question: string;
  options: LivePollOption[];
  status: 'live' | 'closed';
  totalVotes: number;
  winnerKeys: string[];
  myVote: string | null;
  launchedAt: string;
  closesAt: string | null;
  closedAt: string | null;
  closeReason: 'host' | 'timer' | 'event_ended' | null;
  serverNow: string;
};
export type LivePollState = {
  poll: LivePoll | null;
  canHost: boolean;
  canVote: boolean;
  eventLive: boolean;
};
export type LivePollInput = {
  question: string;
  options: { text: string; imageKey?: string }[];
  durationSec?: number | null;
};

/** The live poll (or the latest finished one) for an event. */
export const getCurrentPoll = (eventId: string) =>
  unwrap<LivePollState>(api.get(`/api/v1/connect/events/${eventId}/polls/current`));

export const createLivePoll = (eventId: string, body: LivePollInput) =>
  unwrap<{ poll: LivePoll }>(api.post(`/api/v1/connect/events/${eventId}/polls`, body));

export const voteLivePoll = (eventId: string, pollId: string, optionKey: string) =>
  unwrap<{ poll: LivePoll }>(
    api.post(`/api/v1/connect/events/${eventId}/polls/${pollId}/vote`, { optionKey })
  );

export const closeLivePoll = (eventId: string, pollId: string) =>
  unwrap<{ poll: LivePoll }>(api.post(`/api/v1/connect/events/${eventId}/polls/${pollId}/close`));

export const uploadPollImage = async (
  eventId: string,
  imageUri: string
): Promise<{ storageKey: string; signedUrl: string }> => {
  const formData = new FormData();
  formData.append('image', {
    uri: imageUri,
    type: 'image/jpeg',
    name: `poll_${Date.now()}.jpg`,
  } as any);
  return unwrap<{ storageKey: string; signedUrl: string }>(
    api.post(`/api/v1/connect/events/${eventId}/polls/image`, formData, {
      timeout: 120000,
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  );
};

export const startQuizAttempt = (eventId: string) =>
  unwrap<{
    attempt: QuizAttemptSummary;
    questions: QuizQuestion[];
    alreadyCompleted?: boolean;
    hint?: string;
  }>(api.post(`/api/v1/connect/events/${eventId}/quiz/start`));

export const submitQuizAttempt = (
  eventId: string,
  answers: Array<{ questionId: string; selectedKey: string }>
) =>
  unwrap<{ attempt: QuizAttemptSummary }>(
    api.post(`/api/v1/connect/events/${eventId}/quiz/submit`, { answers })
  );
