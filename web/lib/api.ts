import { api } from "./axios";
import { newClientRequestId } from "./client-request-id";
import type { Post } from "../types/post";
import type { User } from "../types/user";
import type { Chat, ChatAttachment, ChatMessage } from "../types/chat";
import type { Notification } from "../types/notification";
import type { PaginationCursor, PaginationOffset } from "../types/api";

export async function authMe(): Promise<{ user: User }> {
  const res = await api.get("/auth/me");
  return res.data;
}

export async function authSignIn(input: {
  email: string;
  password: string;
  loginLocation?: string;
}) {
  const res = await api.post("/auth/signin", input);
  return res.data as { success?: boolean; message?: string; user?: User; token?: string };
}

export async function checkUsernameAvailability(username: string): Promise<{ available?: boolean; error?: string }> {
  try {
    const res = await api.get("/auth/check-username", { params: { username } });
    const data = res.data as { available?: boolean; success?: boolean; error?: string };
    if (data && typeof data.available === "boolean") return { available: data.available };
    if (data && data.success === false) return { available: false, error: data.error || "Username check failed" };
    return { available: false, error: "Unable to determine username availability" };
  } catch (err: unknown) {
    const ax = err as { response?: { status: number; data?: { error?: string; message?: string } } };
    if (ax.response?.status === 400) {
      return { available: false, error: ax.response.data?.error || "Invalid username format" };
    }
    if (ax.response?.data && typeof (ax.response.data as { available?: boolean }).available === "boolean") {
      return { available: (ax.response.data as { available: boolean }).available };
    }
    return { error: (ax.response?.data as { error?: string })?.error || "Unable to check username" };
  }
}

export async function authSignUp(input: {
  fullName: string;
  username: string;
  email: string;
  password: string;
  termsAccepted?: boolean;
}) {
  const res = await api.post("/auth/signup", { ...input, termsAccepted: input.termsAccepted ?? true });
  return res.data as { success?: boolean; message?: string; email?: string; data?: { email?: string } };
}

export async function authVerifyOtp(input: { email: string; otp: string }) {
  const res = await api.post("/auth/verify-otp", input);
  return res.data as { success?: boolean; message?: string; user?: User; token?: string };
}

export async function authResendOtp(input: { email: string }) {
  const res = await api.post("/auth/resend-otp", input);
  return res.data;
}

export async function authForgotPassword(input: { email: string }) {
  const res = await api.post("/auth/forgot-password", input);
  return res.data;
}

export async function authResetPassword(input: { email: string; token: string; newPassword: string }) {
  const res = await api.post("/auth/reset-password", input);
  return res.data;
}

export async function authLogout() {
  const res = await api.post("/auth/logout");
  return res.data;
}

export type FeedMode = "recents" | "friends" | "popular";

export async function getFeed(params?: {
  limit?: number;
  cursor?: string;
  useCursor?: boolean;
  page?: number;
  feed?: FeedMode;
}) {
  const search = new URLSearchParams();
  if (params?.limit) search.set("limit", String(params.limit));
  if (params?.cursor) search.set("cursor", params.cursor);
  if (params?.useCursor) search.set("useCursor", "true");
  if (params?.page) search.set("page", String(params.page));
  if (params?.feed && ["recents", "friends", "popular"].includes(params.feed)) {
    search.set("feed", params.feed);
  }

  const res = await api.get(`/posts?${search.toString()}`);
  return res.data as {
    posts: Post[];
    pagination: PaginationOffset | PaginationCursor;
  };
}

function isValidPostId(id: unknown): id is string {
  return typeof id === "string" && /^[a-f0-9]{24}$/i.test(id);
}

export async function getPostById(id: string) {
  if (!isValidPostId(id)) {
    throw new Error("Invalid post ID");
  }
  const res = await api.get(`/posts/${id}`);
  const data = res.data as { post?: Post };
  return (data.post ?? res.data) as Post;
}

export async function toggleLike(postId: string) {
  const res = await api.post(`/posts/${postId}/like`);
  return res.data as { isLiked: boolean; likesCount: number; message?: string };
}

export type PostLiker = Pick<User, "_id" | "fullName" | "username" | "profilePic">;

export async function getPostLikers(postId: string, page = 1, limit = 20) {
  const res = await api.get(`/posts/${postId}/likes`, { params: { page, limit } });
  return res.data as {
    likers: PostLiker[];
    pagination: { total: number; page: number; limit: number; pages: number };
  };
}

export async function addComment(
  postId: string,
  text: string,
  parentCommentId?: string | null
) {
  const body: { text: string; parentCommentId?: string; clientRequestId?: string } = {
    text,
    clientRequestId: newClientRequestId(),
  };
  if (parentCommentId) body.parentCommentId = parentCommentId;
  const res = await api.post(`/posts/${postId}/comments`, body);
  return res.data;
}

/** Instagram-style like / unlike on a comment. */
export async function toggleCommentLike(postId: string, commentId: string) {
  const res = await api.post(`/posts/${postId}/comments/${commentId}/like`);
  return res.data as {
    message?: string;
    commentId: string;
    isLiked: boolean;
    likesCount: number;
  };
}

/** Backend allows the comment author or the post owner to delete a comment. */
export async function deleteComment(postId: string, commentId: string) {
  const res = await api.delete(`/posts/${postId}/comments/${commentId}`);
  return res.data as { message?: string; commentsCount?: number };
}

export async function deletePost(postId: string) {
  const res = await api.delete(`/posts/${postId}`);
  return res.data as { message?: string };
}

export async function archivePost(postId: string) {
  const res = await api.patch(`/posts/${postId}/archive`);
  return res.data as { message?: string; post?: Post };
}

/**
 * Records that a post was shared. Uses optional auth on the backend, so this also
 * counts shares from logged-out visitors.
 */
export async function incrementShareCount(postId: string) {
  const res = await api.post(`/posts/${postId}/share`);
  return res.data as { message: string; sharesCount: number };
}

/**
 * Edits a published post. The backend controller reads only `caption` from the body
 * (hashtags are re-extracted from it server-side), so the caption is the only
 * editable field — sending anything else would be silently ignored.
 */
export async function updatePost(postId: string, caption: string) {
  const res = await api.patch(`/posts/${postId}`, { caption });
  return res.data as { message?: string; post?: Post };
}

/**
 * Flips comments on/off for a post. The backend endpoint is a pure toggle with no
 * request body and is restricted to the post owner; it returns the resulting state.
 */
export async function toggleComments(postId: string) {
  const res = await api.patch(`/posts/${postId}/toggle-comments`);
  return res.data as { message?: string; commentsDisabled: boolean };
}

export async function hidePost(postId: string) {
  const res = await api.patch(`/posts/${postId}/hide`);
  return res.data as { message?: string };
}

export async function unarchivePost(postId: string) {
  const res = await api.patch(`/posts/${postId}/unarchive`);
  return res.data as { message?: string; post?: Post };
}

export async function unhidePost(postId: string) {
  const res = await api.patch(`/posts/${postId}/unhide`);
  return res.data as { message?: string; post?: Post };
}

export async function getArchivedPosts(page = 1, limit = 20) {
  const res = await api.get("/posts/archived", { params: { page, limit } });
  return res.data as {
    success?: boolean;
    posts: Post[];
    page?: number;
    limit?: number;
    total?: number;
  };
}

export async function getHiddenPosts(page = 1, limit = 20) {
  const res = await api.get("/posts/hidden", { params: { page, limit } });
  return res.data as {
    success?: boolean;
    posts: Post[];
    page?: number;
    limit?: number;
    total?: number;
  };
}

export type ReportReason =
  | "spam"
  | "abuse"
  | "inappropriate_content"
  | "harassment"
  | "other";

export async function createReport(params: {
  type: ReportReason;
  reportedUserId: string;
  postId?: string;
  reason: string;
}) {
  const res = await api.post("/reports", params);
  return res.data as { reportId?: string; message?: string };
}

export async function getProfile(id: string) {
  const res = await api.get(`/profile/${id}`);
  return res.data as { profile: User };
}

export type ProfileListUser = User & { isFollowing?: boolean };

export async function getProfileFollowers(
  userId: string,
  page = 1,
  limit = 20
) {
  const res = await api.get(`/profile/${userId}/followers`, { params: { page, limit } });
  return res.data as {
    users: ProfileListUser[];
    pagination?: { currentPage: number; totalPages: number; totalUsers: number; hasNextPage: boolean; limit: number };
  };
}

export async function getProfileFollowing(
  userId: string,
  page = 1,
  limit = 20
) {
  const res = await api.get(`/profile/${userId}/following`, { params: { page, limit } });
  return res.data as {
    users: ProfileListUser[];
    pagination?: { currentPage: number; totalPages: number; totalUsers: number; hasNextPage: boolean; limit: number };
  };
}

export async function followProfile(userId: string) {
  const res = await api.post(`/profile/${userId}/follow`);
  return res.data as { isFollowing?: boolean; followRequestSent?: boolean; message?: string };
}

export async function getBlockStatus(userId: string) {
  const res = await api.get(`/profile/${userId}/block-status`);
  return res.data as { isBlocked: boolean };
}

export async function blockUser(userId: string) {
  const res = await api.post(`/profile/${userId}/block`);
  return res.data as { isBlocked: boolean; message?: string };
}

export async function getFollowRequests() {
  const res = await api.get("/profile/follow-requests");
  return res.data as { followRequests: import("../types/user").FollowRequest[] };
}

/**
 * Despite the `:requestId` route segment and this being "approve a request",
 * the backend matches on the *requester's user id*, not the followRequests
 * subdocument's own `_id` (see profileController.js's own comment on
 * approveFollowRequest: "requestId is actually the requester's user ID").
 * Pass `FollowRequest.user._id`, never `FollowRequest._id`.
 */
export async function approveFollowRequest(requesterUserId: string) {
  const res = await api.post(`/profile/follow-requests/${requesterUserId}/approve`);
  return res.data as { message?: string; followersCount?: number; alreadyProcessed?: boolean };
}

/** Same requester-id-not-subdocument-id quirk as approveFollowRequest above. */
export async function rejectFollowRequest(requesterUserId: string) {
  const res = await api.post(`/profile/follow-requests/${requesterUserId}/reject`);
  return res.data as { message?: string };
}

export type RouteAccessRequest = {
  _id: string;
  user?: User;
  requestedAt?: string;
};

export async function getRouteAccessRequests() {
  const res = await api.get("/profile/route-access/requests");
  const data = res.data as { requests?: RouteAccessRequest[] };
  return { requests: data.requests ?? [] };
}

/**
 * Entries are populated User docs (fullName/username/profilePic/email) — a flat
 * user, not a RouteAccessRequest wrapper, so there is no requestedAt timestamp.
 */
export type RouteAccessApprovedUser = Pick<User, "_id" | "fullName" | "username" | "profilePic" | "email">;

export async function getApprovedUsers() {
  const res = await api.get("/profile/route-access/approved");
  const data = res.data as { approvedUsers?: RouteAccessApprovedUser[] };
  return { approvedUsers: data.approvedUsers ?? [] };
}

export async function approveRouteAccess(requestId: string) {
  const res = await api.post(`/profile/route-access/requests/${requestId}/approve`);
  return res.data as { message?: string };
}

export async function rejectRouteAccess(requestId: string) {
  const res = await api.post(`/profile/route-access/requests/${requestId}/reject`);
  return res.data as { message?: string };
}

export async function requestRouteAccess(userId: string) {
  const res = await api.post(`/profile/${userId}/route-access/request`);
  return res.data as { message?: string; status?: "pending" | "approved" };
}

/** Takes the approved *user's* id — not a request id, unlike approve/reject above. */
export async function revokeRouteAccess(userId: string) {
  const res = await api.delete(`/profile/${userId}/route-access`);
  return res.data as { message?: string };
}

export type TravelMapLocation = {
  number?: number;
  latitude: number;
  longitude: number;
  address?: string;
  date?: string;
  photo?: string;
  postId?: string;
  contentType?: string;
};

export async function getTravelMapData(userId: string) {
  const res = await api.get(`/profile/${userId}/travel-map`);
  const d = res.data as {
    locations?: TravelMapLocation[];
    statistics?: { totalLocations: number; totalDistance: number; totalDays: number };
  };
  return {
    locations: d.locations ?? [],
    statistics: d.statistics ?? { totalLocations: 0, totalDistance: 0, totalDays: 0 },
  };
}

export async function updateProfile(userId: string, form: FormData) {
  const res = await api.put(`/profile/${userId}`, form, {
    headers: { "Content-Type": undefined } as unknown as Record<string, string>,
  });
  // Backend responds with `{ user }` (profileController.updateProfile).
  return res.data as { user?: User; message?: string };
}

export type VideoCreatorStatus = {
  status: "none" | "pending" | "approved" | "rejected" | string;
  canUpload: boolean;
  rejectionReason?: string;
};

export async function getVideoCreatorStatus(): Promise<VideoCreatorStatus> {
  const res = await api.get("/video-creator/status");
  const d = (res.data ?? {}) as Partial<VideoCreatorStatus>;
  return { status: d.status || "none", canUpload: !!d.canUpload, rejectionReason: d.rejectionReason || "" };
}

/** Mirrors mobile services/longVideos.uploadLongVideo (multipart: video + optional image). */
export async function uploadLongVideo(
  params: {
    video: File;
    caption?: string;
    durationSeconds?: number;
    thumbnail?: File | null;
    thumbnailAspectRatio?: number | null;
    /** When set, bypasses global creator approval and enters this event’s competition. */
    eventId?: string;
    /** Stable id so a retry after a dropped connection returns the already-saved video. */
    clientRequestId?: string;
  },
  onUploadProgress?: (pct: number) => void
) {
  const form = new FormData();
  const { newClientRequestId } = await import("./client-request-id");
  form.append("clientRequestId", params.clientRequestId || newClientRequestId());
  form.append("video", params.video, params.video.name || "long-video.mp4");
  if (params.caption) form.append("caption", params.caption);
  if (params.durationSeconds != null) form.append("durationSeconds", String(params.durationSeconds));
  if (params.eventId) form.append("eventId", params.eventId);
  if (params.thumbnail) {
    form.append("image", params.thumbnail, params.thumbnail.name || "thumb.jpg");
    if (params.thumbnailAspectRatio) form.append("thumbnailAspectRatio", String(params.thumbnailAspectRatio));
  }
  const res = await api.post("/long-videos", form, {
    headers: { "Content-Type": undefined } as unknown as Record<string, string>,
    timeout: 10 * 60 * 1000,
    onUploadProgress: (e) => {
      if (!onUploadProgress || !e.total) return;
      onUploadProgress(Math.round((e.loaded / e.total) * 100));
    },
  });
  const data = res.data as {
    video?: Post;
    post?: Post;
    eventEntry?: boolean;
    submission?: { _id?: string } | null;
  };
  return {
    post: (data.video || data.post) as Post | undefined,
    eventEntry: !!data.eventEntry,
    submission: data.submission || null,
  };
}

export async function getUserPosts(userId: string, page = 1, limit = 20) {
  const res = await api.get(`/posts/user/${userId}?page=${page}&limit=${limit}`);
  return res.data as { posts: Post[]; pagination?: PaginationOffset };
}

export async function searchUsers(q: string, limit = 20) {
  const res = await api.get(`/profile/search?query=${encodeURIComponent(q)}&limit=${limit}`);
  return res.data as { users: User[] };
}

export async function getSuggestedUsers(limit = 50) {
  const res = await api.get("/profile/suggested-users", { params: { limit } });
  return res.data as { users: User[] };
}

export async function saveProfileOnboardingPreferences(body: {
  interests?: string[];
  languagesKnown?: string[];
  nationality?: string;
}) {
  const res = await api.post("/profile/interests", body);
  return res.data as {
    success?: boolean;
    message?: string;
    interests?: string[];
    languagesKnown?: string[];
    nationality?: string;
  };
}

export async function saveProfileLocation(body: { city?: string; country?: string }) {
  const res = await api.put("/profile/me/location", body);
  return res.data as {
    currentLocation?: string | null;
    currentCountry?: string | null;
  };
}

export async function completeProfileOnboarding() {
  const res = await api.post("/profile/onboarding/complete", {});
  return res.data as { success?: boolean; profileOnboardingVersion?: number };
}

/** Returns a taatom.com (or configured) short link such as https://taatom.com/s/xxxxx */
export async function createPostShortUrl(postId: string): Promise<string | null> {
  try {
    const res = await api.post("/short-url/create", { postId });
    const body = res.data as { data?: { shortUrl?: string } };
    const url = body.data?.shortUrl;
    return typeof url === "string" && url.length > 0 ? url : null;
  } catch {
    return null;
  }
}

/** Same endpoint as createPostShortUrl, branching server-side on journeyId vs postId. */
export async function createJourneyShortUrl(journeyId: string): Promise<string | null> {
  try {
    const res = await api.post("/short-url/create", { journeyId });
    const body = res.data as { data?: { shortUrl?: string } };
    const url = body.data?.shortUrl;
    return typeof url === "string" && url.length > 0 ? url : null;
  } catch {
    return null;
  }
}

export async function createPost(form: FormData, onUploadProgress?: (pct: number) => void) {
  if (!form.get("clientRequestId")) {
    const { newClientRequestId } = await import("./client-request-id");
    form.append("clientRequestId", newClientRequestId());
  }
  const res = await api.post("/posts", form, {
    headers: { "Content-Type": undefined } as unknown as Record<string, string>,
    onUploadProgress: (e) => {
      if (!onUploadProgress) return;
      if (!e.total) return;
      onUploadProgress(Math.round((e.loaded / e.total) * 100));
    },
  });
  return res.data as {
    message?: string;
    post?: Post;
    eventEntry?: boolean;
    submission?: { _id?: string } | null;
  };
}

export async function createShort(form: FormData, onUploadProgress?: (pct: number) => void) {
  if (!form.get("clientRequestId")) {
    const { newClientRequestId } = await import("./client-request-id");
    form.append("clientRequestId", newClientRequestId());
  }
  const res = await api.post("/shorts", form, {
    headers: { "Content-Type": undefined } as unknown as Record<string, string>,
    timeout: 120_000,
    onUploadProgress: (e) => {
      if (!onUploadProgress) return;
      if (!e.total) return;
      onUploadProgress(Math.round((e.loaded / e.total) * 100));
    },
  });
  return res.data as {
    message?: string;
    short?: Post;
    eventEntry?: boolean;
    submission?: { _id?: string } | null;
  };
}

export async function searchPosts(q: string, page = 1, limit = 20) {
  const res = await api.get(`/search/posts?query=${encodeURIComponent(q)}&page=${page}&limit=${limit}`);
  return res.data as { posts: Post[]; pagination?: PaginationOffset };
}

/**
 * Substring match against a post's location.address. Public, like the other
 * search endpoints. Note the query param is `location`, not `query`/`q`.
 */
export async function searchByLocation(location: string, page = 1, limit = 20) {
  const res = await api.get(
    `/search/location?location=${encodeURIComponent(location)}&page=${page}&limit=${limit}`
  );
  return res.data as { posts: Post[]; pagination?: PaginationOffset };
}

export type MentionUser = {
  _id: string;
  username: string;
  fullName?: string;
  profilePic?: string;
  displayName?: string;
};

/**
 * Autocomplete candidates for an @mention.
 *
 * Two backend behaviours worth knowing: only `isVerified` users are returned
 * (mentions are verified-only by design), and a query that fails the server's
 * username rules — notably anything shorter than 3 characters — comes back as an
 * empty list rather than an error. An empty result is therefore normal, not a
 * failure state.
 */
export async function searchUsersForMention(query: string, limit = 10): Promise<MentionUser[]> {
  const q = query.trim();
  if (q.length === 0) return [];
  const res = await api.get("/mentions/search", { params: { q, limit } });
  const data = res.data as { users?: MentionUser[] };
  return data.users ?? [];
}

// Hashtags (parity with mobile services/hashtags)
export type HashtagInfo = {
  name: string;
  postCount: number;
  lastUsedAt?: string;
};

export async function searchHashtags(q: string, limit = 20): Promise<HashtagInfo[]> {
  const res = await api.get("/hashtags/search", { params: { q, limit } });
  const data = res.data as { hashtags?: HashtagInfo[] };
  return data.hashtags ?? [];
}

export async function getTrendingHashtags(
  limit = 20,
  timeRange: "1h" | "24h" | "7d" | "30d" = "24h"
): Promise<HashtagInfo[]> {
  const res = await api.get("/hashtags/trending", { params: { limit, timeRange } });
  const data = res.data as { hashtags?: HashtagInfo[] };
  return data.hashtags ?? [];
}

export async function getHashtagDetails(name: string): Promise<HashtagInfo> {
  const slug = name.replace(/^#/, "").toLowerCase();
  const res = await api.get(`/hashtags/${encodeURIComponent(slug)}`);
  const data = res.data as { hashtag: HashtagInfo };
  return data.hashtag;
}

export type HashtagPostsPayload = {
  hashtag: HashtagInfo;
  posts: Post[];
  pagination: {
    currentPage: number;
    totalPages: number;
    totalPosts: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
    limit: number;
  };
};

export async function getHashtagPosts(hashtag: string, page = 1, limit = 20): Promise<HashtagPostsPayload> {
  const slug = hashtag.replace(/^#/, "").toLowerCase();
  const res = await api.get(`/hashtags/${encodeURIComponent(slug)}/posts`, {
    params: { page, limit },
  });
  return res.data as HashtagPostsPayload;
}

export async function getUserShorts(userId: string, page = 1, limit = 20) {
  const res = await api.get(`/shorts/user/${userId}`, { params: { page, limit } });
  const data = res.data as { shorts?: Post[]; totalShorts?: number };
  return {
    shorts: data.shorts ?? [],
    totalShorts: typeof data.totalShorts === "number" ? data.totalShorts : 0,
  };
}

/** Watch tab — YouTube long videos */
export async function getLongVideos(params?: { page?: number; limit?: number }) {
  const search = new URLSearchParams();
  if (params?.page) search.set("page", String(params.page));
  if (params?.limit) search.set("limit", String(params.limit));
  const res = await api.get(`/long-videos?${search.toString()}`);
  const data = res.data as {
    videos?: Post[];
    posts?: Post[];
    pagination?: PaginationOffset & { hasMore?: boolean; page?: number; totalPages?: number; total?: number };
  };
  const list = data.videos ?? data.posts ?? [];
  const page = data.pagination?.page ?? params?.page ?? 1;
  const hasMore =
    data.pagination?.hasMore ??
    (typeof data.pagination?.totalPages === "number"
      ? page < data.pagination.totalPages
      : false);
  return {
    posts: list,
    videos: list,
    pagination: {
      currentPage: page,
      totalPages: data.pagination?.totalPages ?? 1,
      totalPosts: data.pagination?.total ?? list.length,
      hasNextPage: hasMore,
      hasPrevPage: page > 1,
      limit: data.pagination?.limit ?? params?.limit ?? 15,
    } as PaginationOffset,
  };
}

/** Profile "Videos" tab: one creator's uploaded long videos, newest first. */
export async function getUserLongVideos(userId: string, page = 1, limit = 20) {
  const res = await api.get(`/long-videos/user/${userId}`, { params: { page, limit } });
  const data = res.data as {
    videos?: Post[];
    posts?: Post[];
    pagination?: { page?: number; hasMore?: boolean; total?: number };
  };
  return {
    videos: data.videos ?? data.posts ?? [],
    hasMore: !!data.pagination?.hasMore,
    total: data.pagination?.total ?? 0,
  };
}

/** Owner-only permanent delete (removes the stored video, not just the post row). */
export async function deleteLongVideo(id: string) {
  const res = await api.delete(`/long-videos/${id}`);
  return res.data as { id?: string };
}

export async function getLongVideoById(id: string) {
  if (!isValidPostId(id)) {
    throw new Error("Invalid video ID");
  }
  const res = await api.get(`/long-videos/${id}`);
  const data = res.data as { video?: Post; post?: Post };
  return (data.video ?? data.post ?? res.data) as Post;
}

// Locale type (places) - aligned with app/backend
export type LocaleTravelInfo = "Drivable" | "Walkable" | "Public Transport" | "Flight Required" | "Not Accessible";

export type Locale = {
  _id: string;
  name: string;
  countryCode: string;
  /** Full country name — detail endpoint only (list omits it). */
  country?: string;
  stateProvince?: string;
  stateCode?: string;
  city?: string;
  imageUrl?: string;
  /** Gallery signed URLs (same order as SuperAdmin upload). */
  imageUrls?: string[];
  blurhash?: string;
  /** Detail endpoint only. */
  description?: string;
  spotTypes?: string[];
  travelInfo?: LocaleTravelInfo | string;
  latitude?: number;
  longitude?: number;
  /** Elevation in meters above sea level. */
  altitude?: number;
  /** Server-computed when `sort=nearest&lat&long` is sent (Number.MAX_VALUE when the locale has no coords). */
  distanceKm?: number;
  createdAt?: string;
  isActive?: boolean;
};

export type LocalesPagination = {
  total: number;
  totalPages: number;
  limit: number;
  hasMore: boolean;
  nextCursor: string | null;
};

/**
 * GET /locales — same params as mobile services/locale.ts. Paging is cursor-based
 * (`pagination.nextCursor`); `page` is ignored by the backend.
 */
export async function getLocales(params?: {
  search?: string;
  countryCode?: string;
  stateCode?: string;
  stateProvince?: string;
  spotTypes?: string[];
  lat?: number;
  long?: number;
  sort?: "nearest";
  cursor?: string | null;
  limit?: number;
}) {
  const search = new URLSearchParams();
  if (params?.search) search.set("search", params.search);
  if (params?.countryCode) search.set("countryCode", params.countryCode);
  if (params?.stateCode) search.set("stateCode", params.stateCode);
  if (params?.stateProvince) search.set("stateProvince", params.stateProvince);
  if (params?.spotTypes?.length) search.set("spotTypes", params.spotTypes.join(","));
  if (typeof params?.lat === "number" && typeof params?.long === "number") {
    search.set("lat", String(params.lat));
    search.set("long", String(params.long));
    if (params.sort) search.set("sort", params.sort);
  }
  if (params?.cursor) search.set("cursor", params.cursor);
  if (params?.limit) search.set("limit", String(params.limit));
  const res = await api.get(`/locales?${search.toString()}`);
  return res.data as { locales: Locale[]; pagination?: Partial<LocalesPagination> };
}

export async function getLocaleCountries() {
  const res = await api.get("/locales/countries");
  const data = res.data as { countries?: Array<{ code: string; name?: string; localeCount?: number }> };
  return { countries: data?.countries ?? [] };
}

export async function getLocaleStates(countryCode: string) {
  const res = await api.get("/locales/states", { params: { countryCode } });
  const data = res.data as { states?: Array<{ stateCode: string; stateProvince: string }> };
  return { states: data?.states ?? [] };
}

export async function getLocaleSpotTypes() {
  const res = await api.get("/locales/spot-types");
  const data = res.data as { spotTypes?: string[] };
  return { spotTypes: data?.spotTypes ?? [] };
}

export async function getLocaleById(id: string) {
  const res = await api.get(`/locales/${id}`);
  return res.data as { locale: Locale };
}

/** GET /shorts is cursor-based. `page` and `totalPages` are not in the payload. */
export type ShortsPagination = {
  nextCursor?: string | null;
  hasNextPage: boolean;
  limit: number;
};

// Shorts (short-form videos)
export async function getShorts(params?: { cursor?: string | null; limit?: number }) {
  const search = new URLSearchParams();
  if (params?.cursor) search.set("cursor", params.cursor);
  if (params?.limit) search.set("limit", String(params.limit));
  const res = await api.get(`/shorts?${search.toString()}`);
  return res.data as { shorts: Post[]; pagination?: ShortsPagination };
}

// Settings
export async function getSettings() {
  const res = await api.get("/settings");
  return res.data as Record<string, unknown>;
}

export async function updateSettings(settings: Record<string, unknown>) {
  const res = await api.put("/settings", { settings });
  return res.data as { settings?: Record<string, unknown> };
}

export async function updateSettingCategory(category: string, data: Record<string, unknown>) {
  const res = await api.put(`/settings/${category}`, data);
  return res.data as Record<string, unknown>;
}

export async function resetSettings() {
  const res = await api.post("/settings/reset");
  return res.data as Record<string, unknown>;
}

// Chat
export async function listChats() {
  const res = await api.get("/chat");
  return res.data as { chats: Chat[] };
}

export async function searchChatContacts(q = "", limit = 50) {
  const res = await api.get("/chat/contacts", {
    params: { ...(q.trim() ? { q: q.trim() } : {}), limit },
  });
  return res.data as { users: ProfileListUser[] };
}

export type ChatLinkPreview = {
  url: string;
  title: string;
  description: string;
  image: string;
  siteName: string;
};

const chatLinkPreviewCache = new Map<string, ChatLinkPreview>();

export async function getChatLinkPreview(url: string): Promise<ChatLinkPreview | null> {
  const key = String(url || "").trim();
  if (!key) return null;
  const cached = chatLinkPreviewCache.get(key);
  if (cached) return cached;
  try {
    const res = await api.get("/chat/link-preview", { params: { url: key } });
    const preview = (res.data as { preview?: ChatLinkPreview }).preview;
    if (!preview?.url) return null;
    chatLinkPreviewCache.set(key, preview);
    return preview;
  } catch {
    return null;
  }
}

export async function getChat(otherUserId: string) {
  const res = await api.get(`/chat/${otherUserId}`);
  return res.data as { chat: Chat };
}

export async function getChatMessages(otherUserId: string, page = 1, limit = 50) {
  const res = await api.get(`/chat/${otherUserId}/messages`, { params: { page, limit } });
  return res.data as { messages: ChatMessage[] };
}

/**
 * Uploads chat attachments and returns their metadata. Sending is a separate
 * second call: pass the returned attachments to sendChatMessage/sendRoomMessage.
 *
 * Backend limits (multer `chatUpload`): max 5 files, 10MB each, restricted to the
 * mimetypes in CHAT_ATTACHMENT_ACCEPT. Uploads get a long timeout since the
 * shared client's 30s default is not enough for several large files.
 */
export async function uploadChatMedia(files: File[]) {
  const form = new FormData();
  for (const file of files) form.append("files", file);
  form.append("metadata", JSON.stringify(files.map((f) => ({ name: f.name }))));
  const res = await api.post("/chat/upload", form, {
    // Leave Content-Type unset so the browser adds the multipart boundary.
    headers: { "Content-Type": undefined } as unknown as Record<string, string>,
    timeout: 600_000,
  });
  return res.data as { attachments: ChatAttachment[] };
}

export async function sendChatMessage(
  otherUserId: string,
  text: string,
  attachments?: ChatAttachment[]
) {
  const body: { text?: string; attachments?: ChatAttachment[] } = {};
  if (text) body.text = text;
  if (attachments && attachments.length > 0) body.attachments = attachments;
  const res = await api.post(`/chat/${otherUserId}/messages`, body);
  return res.data as { message: ChatMessage };
}

export async function markChatMessagesSeen(otherUserId: string) {
  const res = await api.post(`/chat/${otherUserId}/mark-all-seen`);
  return res.data as { success?: boolean };
}

/* ─── Room-based chat (group / connect-page chats) ─── */

export async function getChatByRoomId(roomId: string) {
  const res = await api.get(`/chat/room/${roomId}`);
  return res.data as { chat: Chat };
}

export async function getRoomMessages(roomId: string, page = 1, limit = 50) {
  const res = await api.get(`/chat/room/${roomId}/messages`, { params: { page, limit } });
  return res.data as { messages: ChatMessage[] };
}

export async function sendRoomMessage(
  roomId: string,
  text: string,
  attachments?: ChatAttachment[]
) {
  const body: { text?: string; attachments?: ChatAttachment[] } = {};
  if (text) body.text = text;
  if (attachments && attachments.length > 0) body.attachments = attachments;
  const res = await api.post(`/chat/room/${roomId}/messages`, body);
  return res.data as { message: ChatMessage };
}

/**
 * Deletes an entire chat conversation for every participant.
 *
 * Despite the `/room/` path segment this is not group-only: the backend looks the
 * chat up by its Chat document `_id`, checks the caller is a participant and
 * deletes it, with no branching on chat type. So it applies to 1:1 chats too, and
 * `chatId` is always the chat's `_id` — never the other user's id.
 */
export async function deleteChatRoom(chatId: string) {
  const res = await api.delete(`/chat/room/${chatId}`);
  return res.data as { success?: boolean; message?: string };
}

export async function markRoomMessagesSeen(roomId: string) {
  const res = await api.post(`/chat/room/${roomId}/mark-all-seen`);
  return res.data as { success?: boolean };
}

export async function clearChat(otherUserId: string) {
  const res = await api.delete(`/chat/${otherUserId}/messages`);
  return res.data as { success?: boolean };
}

export async function editChatMessage(chatId: string, messageId: string, text: string) {
  const res = await api.patch(`/chat/${chatId}/messages/${messageId}`, { text });
  return res.data as { message: ChatMessage };
}

export async function deleteChatMessage(chatId: string, messageId: string) {
  const res = await api.delete(`/chat/${chatId}/messages/${messageId}`);
  return res.data as { success?: boolean; messageId: string; isDeleted: boolean };
}

export async function markMessageDelivered(chatId: string, messageId: string) {
  const res = await api.post(`/chat/${chatId}/messages/${messageId}/delivered`);
  return res.data as { success?: boolean };
}

export async function toggleChatMute(otherUserId: string) {
  const res = await api.post(`/chat/${otherUserId}/mute`);
  return res.data as { muted: boolean };
}

export async function getChatMuteStatus(otherUserId: string) {
  const res = await api.get(`/chat/${otherUserId}/mute-status`);
  return res.data as { muted: boolean };
}

// Notifications
export async function getNotifications(page = 1, limit = 20) {
  const res = await api.get("/notifications", { params: { page, limit } });
  return res.data as { notifications: Notification[]; unreadCount?: number; pagination?: PaginationOffset };
}

export async function markNotificationAsRead(id: string) {
  const res = await api.put(`/notifications/${id}/read`);
  return res.data as { success?: boolean };
}

export async function markAllNotificationsAsRead() {
  const res = await api.put("/notifications/read-all");
  return res.data as { success?: boolean };
}

export async function getNotificationsUnreadCount() {
  const res = await api.get("/notifications/unread-count");
  return res.data as { unreadCount: number };
}

// Collections
export type Collection = {
  _id: string;
  name: string;
  description?: string;
  user?: User;
  posts?: Post[];
  coverImage?: string;
  isPublic?: boolean;
  createdAt?: string;
  updatedAt?: string;
};

export async function getCollections(userId?: string) {
  const params = userId ? { userId } : {};
  const res = await api.get("/collections", { params });
  return res.data as { collections: Collection[] };
}

export async function getCollection(id: string) {
  const res = await api.get(`/collections/${id}`);
  return res.data as { collection: Collection };
}

export async function createCollection(data: { name: string; description?: string; isPublic?: boolean }) {
  const res = await api.post("/collections", data);
  return res.data as { collection: Collection };
}

export async function updateCollection(id: string, data: { name?: string; description?: string; isPublic?: boolean }) {
  const res = await api.put(`/collections/${id}`, data);
  return res.data as { collection: Collection };
}

export async function deleteCollection(id: string) {
  const res = await api.delete(`/collections/${id}`);
  return res.data as { success?: boolean };
}

export async function addPostToCollection(collectionId: string, postId: string) {
  const res = await api.post(`/collections/${collectionId}/posts`, { postId });
  return res.data as { collection: Collection };
}

export async function removePostFromCollection(collectionId: string, postId: string) {
  const res = await api.delete(`/collections/${collectionId}/posts/${postId}`);
  return res.data as { collection: Collection };
}

export async function reorderCollectionPosts(collectionId: string, postIds: string[]) {
  const res = await api.put(`/collections/${collectionId}/reorder`, { postIds });
  return res.data as { collection: Collection };
}

// Activity
export type ActivityType = "post_created" | "post_liked" | "comment_added" | "user_followed" | "collection_created";

export async function getActivity(page = 1, limit = 30, type?: ActivityType) {
  const params: Record<string, string | number> = { page, limit };
  if (type) params.type = type;
  const res = await api.get("/activity", { params });
  return res.data as {
    activities: Array<{
      _id: string;
      type: ActivityType | string;
      user?: User;
      targetUser?: User;
      post?: Post;
      collection?: Pick<Collection, "_id" | "name" | "coverImage">;
      createdAt?: string;
      [k: string]: unknown;
    }>;
    pagination?: PaginationOffset;
  };
}

/** Search for a place (Google Places) - for detect place on create post/short */
export type SearchPlaceResult = {
  lat: number;
  lng: number;
  name: string;
  formattedAddress: string;
  city: string;
  country: string;
  countryCode: string;
  stateProvince: string;
  placeId?: string;
  continent?: string;
};
export async function searchPlaceUser(placeName: string): Promise<SearchPlaceResult | null> {
  const res = await api.post<{ success?: boolean; data?: SearchPlaceResult }>("/maps/search-place-user", {
    placeName: placeName.trim(),
  });
  const data = res.data as { success?: boolean; data?: SearchPlaceResult };
  return data?.success && data?.data ? data.data : null;
}

// User management (account activity, sessions, blocked users)
export async function getAccountActivity() {
  const res = await api.get("/users/me/activity");
  return res.data as { activities: import("../types/user").AccountActivity[]; totalCount?: number };
}

export async function getActiveSessions() {
  const res = await api.get("/users/me/sessions");
  return res.data as { sessions: import("../types/user").ActiveSession[]; totalCount?: number };
}

export async function logoutFromSession(sessionId: string) {
  await api.delete(`/users/me/sessions/${sessionId}`);
}

export async function getBlockedUsers() {
  const res = await api.get("/users/me/blocked");
  return res.data as { blockedUsers: import("../types/user").BlockedUser[]; totalCount?: number };
}

export async function unblockUser(userId: string) {
  await api.delete(`/users/me/blocked/${userId}`);
}

export async function resendVerificationEmail() {
  const res = await api.post("/users/me/verify-email");
  return res.data as { email?: string; message?: string };
}

export async function deleteAccount(password: string) {
  const res = await api.delete("/users/me", { data: { password } });
  return res.data as { message?: string };
}

export async function exportUserData() {
  const res = await api.get("/users/me/export");
  return res.data as Record<string, unknown>;
}

/** Taatom music library (shorts audio) */
export type TaatomSong = {
  _id: string;
  title: string;
  artist?: string;
  duration?: number;
  thumbnailUrl?: string;
  cloudinaryUrl?: string;
  s3Url?: string;
};

export async function getTaatomSongs(params?: { search?: string; page?: number; limit?: number; genre?: string }) {
  const search = new URLSearchParams();
  if (params?.search) search.set("search", params.search);
  if (params?.page) search.set("page", String(params.page));
  if (params?.limit) search.set("limit", String(params.limit ?? 40));
  if (params?.genre && params.genre !== "all") search.set("genre", params.genre);
  const res = await api.get(`/songs?${search.toString()}`);
  const d = res.data as { songs?: TaatomSong[] };
  return d.songs ?? [];
}

export async function getTaatomSongById(id: string) {
  const res = await api.get(`/songs/${id}`);
  const d = res.data as { song?: TaatomSong };
  return d.song ?? (res.data as TaatomSong);
}

/** Onboarding — persist interests (same endpoint as mobile) */
export async function saveUserInterests(interests: string[]) {
  await api.post("/profile/interests", { interests });
}

export async function getGlobalSubscriptionStatus(): Promise<{ isPremium: boolean; subscription: unknown }> {
  const res = await api.get("/subscription/status");
  return res.data as { isPremium: boolean; subscription: unknown };
}

export type FeatureFlag = {
  name: string;
  enabled: boolean;
  variant?: string | null;
  metadata?: Record<string, unknown>;
};

/**
 * Mirrors mobile's featureFlags.ts fetch, but sends platform: 'web' — the
 * backend models targetPlatforms as ['ios', 'android', 'web'], a real
 * distinct value, not a guess.
 */
export async function getFeatureFlags(): Promise<FeatureFlag[]> {
  const res = await api.get("/feature-flags", { params: { platform: "web" } });
  const data = res.data as { flags?: FeatureFlag[] };
  return data.flags ?? [];
}

