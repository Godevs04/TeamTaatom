import { api } from "./axios";

type ApiEnvelope<T> = {
  data?: T;
} & T;

async function unwrap<T>(res: { data: ApiEnvelope<T> }): Promise<T> {
  return (res.data?.data ?? res.data) as T;
}

export type CommunityMember = {
  _id: string;
  fullName?: string;
  username?: string;
  profilePic?: string;
  communityRole?: "owner" | "admin" | "moderator" | "member" | null;
};

export type CommunityStaffMember = {
  userId: string | { _id?: string };
  role: "admin" | "moderator";
  user?: {
    _id?: string;
    fullName?: string;
    username?: string;
    profilePic?: string;
  } | null;
};

export type CommunityOwner = {
  _id?: string;
  fullName?: string;
  username?: string;
  profilePic?: string;
} | null;

export type CommunityJoinRequest = {
  _id: string;
  userId?: {
    _id?: string;
    fullName?: string;
    username?: string;
  } | null;
  /** Populated team for event team join requests. */
  teamId?: {
    _id?: string;
    name?: string;
  } | null;
};

export type AllowedEntryMedia = "post" | "short" | "long_video" | "other" | "quiz";

export type EventTemplateKey =
  | "best_short"
  | "photo_dump"
  | "long_story"
  | "open_media"
  | "team_challenge"
  | "quiz";

export type JudgeScoreMode = "scale_1_10" | "free";

/** Display-only prize for one finishing place. */
export type EventPrizePlace = { place: number; amount: number };

export type PointsAxisMethod = "absolute" | "ratio";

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
  _id?: string;
  enabled?: boolean;
  submissionsOpen?: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
  rankBy?: "likes" | "views" | string;
  rankMode?: "engagement" | "judges" | "hybrid";
  judgeWeight?: number;
  scoringSystem?: "legacy" | "points_table" | "quiz";
  /** free = any non-negative number (Others-only events). */
  judgeScoreMode?: JudgeScoreMode;
  prizesEnabled?: boolean;
  prizeCurrency?: string;
  prizePlaces?: EventPrizePlace[];
  rulesEnabled?: boolean;
  pointsConfig?: CompetitionPointsConfig;
  rulesText?: string;
  judgeIds?: string[];
  frozen?: boolean;
  allowedMedia?: AllowedEntryMedia[] | AllowedEntryMedia | "all" | "both" | string;
  entryQuotaMode?: "total" | "per_type";
  maxEntriesTotal?: number;
  maxEntriesByType?: Partial<Record<AllowedEntryMedia, number>>;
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
      post?: { _id?: string; type?: string; caption?: string; thumbnailUrl?: string; imageUrl?: string };
      user?: { _id?: string; fullName?: string; username?: string; profilePic?: string };
    }>;
    /** 'quiz' when the winners come from quiz attempts instead of posts. */
    kind?: "quiz" | "entries";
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
  metric?: number | string;
  submissionId?: string;
  postId?: string;
  mode?: "individual" | "team" | string;
  likes?: number;
  views?: number;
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
  user?: { _id?: string; fullName?: string; username?: string; profilePic?: string; avatar?: string } | null;
  userId?: string | null;
  team?: { _id?: string; name?: string; logo?: string } | null;
  post?: {
    _id?: string;
    type?: string;
    caption?: string;
    thumbnailUrl?: string;
    imageUrl?: string;
    images?: string[];
  } | null;
  entries?: LeaderboardEntryThumb[];
  submissions?: LeaderboardEntryThumb[];
  /** True when competitor is on the board from registration but has no entry yet */
  awaitingEntry?: boolean;
  onBoard?: boolean;
  /** Host / community staff label when this competitor also runs the event */
  boardRole?: "host" | "owner" | "admin" | "moderator" | null;
  /** Quiz mode */
  correctCount?: number;
  totalQuestions?: number;
  durationMs?: number | null;
  quizDurationLabel?: string | null;
  isMine?: boolean;
};

export type CommunityGroupChat = {
  _id: string;
  name: string;
  privacy: "public" | "request" | "invite";
  requireJoinProof?: boolean;
  chatId: string;
  memberCount?: number;
  isDefault?: boolean;
  isMember?: boolean;
  joinRequestPending?: boolean;
  canManage?: boolean;
  description?: string;
};

export type CommunityEvent = {
  _id: string;
  connectPageId?: string;
  title: string;
  startsAt: string;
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
  endsAt?: string | null;
  participationMode: "individual" | "group" | "both";
  /** Multi-select array; legacy string still accepted on read. */
  allowedEntryMedia?: AllowedEntryMedia[] | AllowedEntryMedia | "all" | "both";
  /** total = shared cap; per_type = cap for each allowed media kind. */
  entryQuotaMode?: "total" | "per_type";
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
  waitlistCount?: number;
  isRegistered?: boolean;
  isWaitlisted?: boolean;
  joinRequestPending?: boolean;
  pendingJoinRequestCount?: number;
  isFull?: boolean;
  registrationStatus?: "active" | "waitlisted" | "cancelled" | "pending" | "rejected" | null;
  canManage?: boolean;
  /** Viewer is community owner, staff, or active follower. */
  isCommunityMember?: boolean;
  /** True when event is members-only/private and viewer is not a community member. */
  requiresMembership?: boolean;
  chatId?: string | null;
  announcementChatId?: string | null;
  hostIds?: string[];
  registrationOpen?: boolean;
  participantCount?: number;
  description?: string;
  coverImage?: string;
  maxParticipants?: number | null;
  /** Required roster size for team / both events. */
  teamSize?: number | null;
  visibility?: string;
  status?: string;
  location?: { address?: string };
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

export async function searchCommunityMembers(pageId: string, q = "") {
  const res = await api.get(`/connect/page/${pageId}/members/search`, { params: { q } });
  return unwrap<{ members: CommunityMember[] }>(res);
}

export async function listCommunityRoles(pageId: string) {
  const res = await api.get(`/connect/page/${pageId}/roles`);
  return unwrap<{ owner: CommunityOwner; myRole: string; staff: CommunityStaffMember[] }>(res);
}

export async function assignCommunityRole(
  pageId: string,
  userId: string,
  role: "admin" | "moderator"
) {
  const res = await api.post(`/connect/page/${pageId}/roles`, { userId, role });
  return unwrap<Record<string, unknown>>(res);
}

export async function revokeCommunityRole(pageId: string, userId: string) {
  const res = await api.delete(`/connect/page/${pageId}/roles/${userId}`);
  return unwrap<Record<string, unknown>>(res);
}

export async function inviteToGroupChat(groupChatId: string, userId: string) {
  const res = await api.post(`/connect/group-chats/${groupChatId}/invite`, { userId });
  return unwrap<Record<string, unknown>>(res);
}

export async function getCommunityEvent(eventId: string) {
  const res = await api.get(`/connect/events/${eventId}`);
  return unwrap<{ event: CommunityEvent }>(res);
}

export async function updateCommunityEvent(eventId: string, body: Record<string, unknown>) {
  const res = await api.patch(`/connect/events/${eventId}`, body);
  return unwrap<{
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
  }>(res);
}

export async function openEventHostDm(eventId: string, hostUserId: string) {
  const res = await api.post(`/connect/events/${eventId}/host-dm`, { hostUserId });
  return unwrap<{ chatId: string }>(res);
}

export async function listGroupChats(pageId: string) {
  const res = await api.get(`/connect/page/${pageId}/group-chats`);
  return unwrap<{ groupChats: CommunityGroupChat[] }>(res);
}

export async function createGroupChat(
  pageId: string,
  body: {
    name: string;
    privacy?: string;
    requireJoinProof?: boolean;
    proofPrompt?: string;
    description?: string;
  }
) {
  const res = await api.post(`/connect/page/${pageId}/group-chats`, body);
  return unwrap<{ groupChat: CommunityGroupChat }>(res);
}

export async function joinGroupChat(
  groupChatId: string,
  body?: { proofText?: string; proofFileUrl?: string }
) {
  const res = await api.post(`/connect/group-chats/${groupChatId}/join`, body || {});
  return unwrap<Record<string, unknown>>(res);
}

export async function listGroupJoinRequests(groupChatId: string) {
  const res = await api.get(`/connect/group-chats/${groupChatId}/join-requests`);
  return unwrap<{ requests: CommunityJoinRequest[] }>(res);
}

export async function reviewGroupJoinRequest(requestId: string, action: "accept" | "reject") {
  const res = await api.post(`/connect/group-join-requests/${requestId}/review`, { action });
  return unwrap<Record<string, unknown>>(res);
}

/** `active` = upcoming/running/ended < 48h ago; `completed` = ended ≥ 48h ago. */
export type EventListScope = "active" | "completed";

export async function listCommunityEvents(
  pageId: string,
  page = 1,
  limit = 30,
  scope: EventListScope = "active"
) {
  const res = await api.get(`/connect/page/${pageId}/events`, { params: { page, limit, scope } });
  return unwrap<{
    events: CommunityEvent[];
    scope?: EventListScope;
    pagination?: { page: number; limit: number; total: number; totalPages: number; hasMore?: boolean };
  }>(res);
}

/** Public events + events the current user has joined. */
export async function listEventsFeed(page = 1, limit = 20, scope: EventListScope = "active") {
  const res = await api.get(`/connect/events`, { params: { page, limit, scope } });
  return unwrap<{
    events: CommunityEvent[];
    scope?: EventListScope;
    pagination: { page: number; limit: number; total: number; totalPages: number };
  }>(res);
}

export async function createCommunityEvent(pageId: string, body: Record<string, unknown>) {
  const res = await api.post(`/connect/page/${pageId}/events`, body);
  return unwrap<{ event: CommunityEvent }>(res);
}

export async function registerForCommunityEvent(eventId: string) {
  const res = await api.post(`/connect/events/${eventId}/register`);
  return unwrap<{
    registration?: unknown;
    isRegistered?: boolean;
    isWaitlisted?: boolean;
    joinRequestPending?: boolean;
  }>(res);
}

export async function leaveCommunityEvent(eventId: string) {
  const res = await api.delete(`/connect/events/${eventId}/register`);
  return unwrap<{ event: CommunityEvent }>(res);
}

export async function createEventTeam(
  eventId: string,
  body: { name: string; expectedSize: number; memberIds?: string[]; logo?: string }
) {
  const res = await api.post(`/connect/events/${eventId}/teams`, body);
  return unwrap<Record<string, unknown>>(res);
}

export async function acceptEventTeamInvite(teamId: string) {
  const res = await api.post(`/connect/event-teams/${teamId}/accept`);
  return unwrap<{
    team?: unknown;
    joinRequestPending?: boolean;
    communityApprovalPending?: boolean;
    isRegistered?: boolean;
  }>(res);
}

export async function declineEventTeamInvite(teamId: string) {
  const res = await api.post(`/connect/event-teams/${teamId}/decline`);
  return unwrap<{ team?: unknown }>(res);
}

export async function cancelEventTeamInvite(teamId: string, body?: { userId?: string }) {
  const res = await api.post(`/connect/event-teams/${teamId}/invites/cancel`, body || {});
  return unwrap<{ team?: unknown; cancelledUserIds?: string[] }>(res);
}

export async function replaceEventTeamInvites(teamId: string, body: { memberIds: string[] }) {
  const res = await api.post(`/connect/event-teams/${teamId}/invites`, body);
  return unwrap<{ team?: unknown; inviteIds?: string[]; expiredUserIds?: string[] }>(res);
}

export async function withdrawEventTeam(teamId: string) {
  const res = await api.post(`/connect/event-teams/${teamId}/withdraw`);
  return unwrap<{ team?: unknown }>(res);
}

export async function leaveEventTeam(teamId: string) {
  const res = await api.post(`/connect/event-teams/${teamId}/leave`);
  return unwrap<{ team?: unknown }>(res);
}

export async function joinCompetitionForTeam(teamId: string) {
  const res = await api.post(`/connect/event-teams/${teamId}/join-competition`);
  return unwrap<{
    team?: unknown;
    registration?: unknown;
    isRegistered?: boolean;
    joinRequestPending?: boolean;
  }>(res);
}

export async function listEventJoinRequests(eventId: string) {
  const res = await api.get(`/connect/events/${eventId}/join-requests`);
  return unwrap<{ requests: CommunityJoinRequest[] }>(res);
}

export async function reviewEventJoinRequest(requestId: string, action: "accept" | "reject") {
  const res = await api.post(`/connect/event-join-requests/${requestId}/review`, { action });
  return unwrap(res);
}

export async function upsertEventCompetition(eventId: string, body: Record<string, unknown>) {
  const res = await api.post(`/connect/events/${eventId}/competition`, body);
  return unwrap<{
    competition?: Record<string, unknown>;
    competitionReconcile?: {
      submissionsClosed?: boolean;
      competitionDisabled?: boolean;
      notifiedUserIds?: string[];
    } | null;
  }>(res);
}

export async function submitCompetitionEntry(eventId: string, postId: string) {
  const res = await api.post(`/connect/events/${eventId}/competition/submissions`, { postId });
  return unwrap<Record<string, unknown>>(res);
}

export async function removeCompetitionSubmission(
  eventId: string,
  submissionId: string,
  reason?: string
) {
  const res = await api.delete(`/connect/events/${eventId}/competition/submissions/${submissionId}`, {
    data: { reason },
  });
  return unwrap<Record<string, unknown>>(res);
}

export type CompetitionEntry = {
  submissionId: string;
  mode?: "individual" | "team" | string;
  createdAt?: string;
  postId?: string;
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
  user?: { _id?: string; fullName?: string; username?: string; profilePic?: string } | null;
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
  mode?: "individual" | "team";
  used?: number;
  usedByKind?: Partial<Record<AllowedEntryMedia, number>>;
  allowedMedia?: AllowedEntryMedia[];
  kinds?: Partial<Record<AllowedEntryMedia, { ok: boolean; reason: string | null }>>;
};

export async function getCompetitionEntryEligibility(eventId: string, kind?: AllowedEntryMedia) {
  const res = await api.get(`/connect/events/${eventId}/competition/eligibility`, {
    params: kind ? { kind } : {},
  });
  return unwrap<EntryEligibility>(res);
}

export async function getCompetitionEntries(eventId: string, page = 1, limit = 40) {
  const res = await api.get(`/connect/events/${eventId}/competition/entries`, {
    params: { page, limit },
  });
  return unwrap<{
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
  }>(res);
}

export async function getCompetitionLeaderboard(eventId: string, limit = 100) {
  const res = await api.get(`/connect/events/${eventId}/competition/leaderboard`, {
    params: { limit },
  });
  return unwrap<{
    competition: CommunityCompetition;
    leaderboard: LeaderboardRow[];
    rankBy: "likes" | "views";
    rankMode?: "engagement" | "judges" | "hybrid";
    judgeWeight?: number;
    scoringSystem?: "legacy" | "points_table" | "quiz";
    pointsConfig?: CompetitionPointsConfig;
    frozen: boolean;
    totalCompetitors?: number;
    truncated?: boolean;
  }>(res);
}

export async function scoreCompetitionSubmission(
  eventId: string,
  submissionId: string,
  score: number
) {
  const res = await api.put(
    `/connect/events/${eventId}/competition/submissions/${submissionId}/score`,
    { score }
  );
  return unwrap<Record<string, unknown>>(res);
}

export async function setCompetitionCreativeScore(
  eventId: string,
  submissionId: string,
  score: number
) {
  const res = await api.put(
    `/connect/events/${eventId}/competition/submissions/${submissionId}/creative-score`,
    { score }
  );
  return unwrap<{ submissionId: string; creativeScore: number }>(res);
}

export async function setCompetitionCustomScore(
  eventId: string,
  submissionId: string,
  columnId: string,
  score: number
) {
  const res = await api.put(
    `/connect/events/${eventId}/competition/submissions/${submissionId}/custom-score`,
    { columnId, score }
  );
  return unwrap<{
    submissionId: string;
    columnId: string;
    label: string;
    score: number;
    customScores: Record<string, number>;
  }>(res);
}

export async function publishCompetitionShowcase(eventId: string, limit = 5) {
  const res = await api.post(`/connect/events/${eventId}/competition/showcase`, { limit });
  return unwrap<{ showcase: CommunityCompetition["showcase"]; competition: CommunityCompetition }>(
    res
  );
}

export async function getCompetitionShowcase(eventId: string) {
  const res = await api.get(`/connect/events/${eventId}/competition/showcase`);
  return unwrap<{ showcase: NonNullable<CommunityCompetition["showcase"]> }>(res);
}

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

export type QuizState = "scheduled" | "preparing" | "on_hold" | "live";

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

export type QuizHostAction = "upload_questions" | "release" | null;

export type QuizAttemptSummary = {
  _id?: string;
  status: "in_progress" | "completed";
  startedAt?: string;
  completedAt?: string;
  answeredCount?: number;
  correctCount?: number;
  totalQuestions?: number;
  durationMs?: number | null;
};

export async function listQuizQuestions(eventId: string) {
  const res = await api.get(`/connect/events/${eventId}/quiz/questions`);
  return unwrap<{
    questions: QuizQuestion[];
    canEdit?: boolean;
    canEditCorrectAnswers?: boolean;
    availability?: QuizAvailability;
  }>(res);
}

/** Is the quiz open? Hosts also get what they need to do next. */
export async function getQuizStatus(eventId: string) {
  const res = await api.get(`/connect/events/${eventId}/quiz/status`);
  return unwrap<{
    availability: QuizAvailability;
    isHost: boolean;
    hostAction: QuizHostAction;
    startsAt: string;
    endsAt: string | null;
  }>(res);
}

export type EventReadinessIssue = {
  code: "scoring_not_started" | "no_participants" | string;
  severity: "warn" | "info";
  title: string;
  message: string;
  action: "start_competition" | null;
};

/** Host: setup problems that would leave participants stuck (empty list for everyone else). */
export async function getEventReadiness(eventId: string) {
  const res = await api.get(`/connect/events/${eventId}/readiness`);
  return unwrap<{ isHost: boolean; issues: EventReadinessIssue[] }>(res);
}

/** Unread messages per chat room for the caller (Chat / Announce / Team badges). */
export async function getRoomUnreadCounts(chatIds: string[]) {
  const res = await api.post(`/chat/rooms/unread`, { chatIds });
  return unwrap<{ counts: Record<string, number> }>(res);
}

/** Host: open a held quiz (end time moves out by the delay). */
export async function releaseQuiz(eventId: string) {
  const res = await api.post(`/connect/events/${eventId}/quiz/release`);
  return unwrap<{ availability: QuizAvailability; endsAt?: string; extendedMs?: number }>(res);
}

export async function upsertQuizQuestions(eventId: string, questions: QuizQuestionInput[]) {
  const res = await api.put(`/connect/events/${eventId}/quiz/questions`, { questions });
  return unwrap<{ count: number; questions: QuizQuestion[]; availability?: QuizAvailability }>(res);
}

export async function uploadQuizImage(eventId: string, file: File) {
  const form = new FormData();
  form.append("image", file);
  const res = await api.post(`/connect/events/${eventId}/quiz/image`, form, {
    headers: { "Content-Type": undefined } as unknown as Record<string, string>,
  });
  return unwrap<{ storageKey: string; signedUrl: string }>(res);
}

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
  status: "live" | "closed";
  totalVotes: number;
  winnerKeys: string[];
  myVote: string | null;
  launchedAt: string;
  closesAt: string | null;
  closedAt: string | null;
  closeReason: "host" | "timer" | "event_ended" | null;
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
export async function getCurrentPoll(eventId: string) {
  const res = await api.get(`/connect/events/${eventId}/polls/current`);
  return unwrap<LivePollState>(res);
}

export async function createLivePoll(eventId: string, body: LivePollInput) {
  const res = await api.post(`/connect/events/${eventId}/polls`, body);
  return unwrap<{ poll: LivePoll }>(res);
}

export async function voteLivePoll(eventId: string, pollId: string, optionKey: string) {
  const res = await api.post(`/connect/events/${eventId}/polls/${pollId}/vote`, { optionKey });
  return unwrap<{ poll: LivePoll }>(res);
}

export async function closeLivePoll(eventId: string, pollId: string) {
  const res = await api.post(`/connect/events/${eventId}/polls/${pollId}/close`);
  return unwrap<{ poll: LivePoll }>(res);
}

export async function uploadPollImage(eventId: string, file: File) {
  const form = new FormData();
  form.append("image", file);
  const res = await api.post(`/connect/events/${eventId}/polls/image`, form, {
    headers: { "Content-Type": undefined } as unknown as Record<string, string>,
  });
  return unwrap<{ storageKey: string; signedUrl: string }>(res);
}

export async function startQuizAttempt(eventId: string) {
  const res = await api.post(`/connect/events/${eventId}/quiz/start`);
  return unwrap<{
    attempt: QuizAttemptSummary;
    questions: QuizQuestion[];
    alreadyCompleted?: boolean;
    hint?: string;
  }>(res);
}

export async function submitQuizAttempt(
  eventId: string,
  answers: Array<{ questionId: string; selectedKey: string }>
) {
  const res = await api.post(`/connect/events/${eventId}/quiz/submit`, { answers });
  return unwrap<{ attempt: QuizAttemptSummary }>(res);
}
