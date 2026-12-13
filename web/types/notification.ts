import type { User } from "./user";

export type NotificationType =
  | "like"
  | "comment"
  | "comment_like"
  | "follow"
  | "follow_request"
  | "follow_approved"
  | "follow_request_accepted"
  | "follow_request_rejected"
  | "connect_follow_request"
  | "connect_follow_accepted"
  | "post_mention"
  | "subscription_active"
  | "route_access_request"
  | "route_access_approved"
  | "route_access_accepted"
  | "route_access_rejected"
  | "creator_program"
  | "community_group_join"
  | "community_group_join_approved"
  | "community_event_published"
  | "community_event_team_invite"
  | "community_event_join"
  | "community_event_join_approved"
  | "community_event_join_rejected"
  | "community_competition_removed"
  | "community_event_reminder"
  | "community_competition_closing"
  | "community_event_waitlist_promoted"
  | "community_event_showcase_published"
  | "community_admin_removed"
  | "community_event_admin_cancelled"
  | "community_event_settings_updated"
  | "connect_admin_nomination"
  | "connect_admin_accepted"
  | "connect_admin_rejected"
  | "connect_admin_change_request"
  | "connect_admin_change_accepted"
  | "connect_admin_change_rejected";

export type Notification = {
  _id: string;
  type: NotificationType;
  fromUser?: User | { _id: string; fullName?: string; username?: string; profilePic?: string };
  toUser?: string | User;
  post?: {
    _id: string;
    type?: string;
    imageUrl?: string;
    thumbnailUrl?: string;
    user?: string | { _id: string };
  };
  comment?: { _id: string; text?: string };
  isRead?: boolean;
  metadata?: {
    message?: string;
    text?: string;
    commentId?: string;
    postType?: string;
    postOwnerId?: string;
    connectPageId?: string;
    /** Distinguishes community join requests from profile follows. */
    kind?: string;
    pageName?: string;
    audience?: string;
    groupName?: string;
    groupChatId?: string;
    eventId?: string;
    eventTitle?: string;
    changeKind?: string;
    teamId?: string;
    teamName?: string;
    submissionId?: string;
    /** Decision after Accept/Deny/cancel/expiry on a team invite notification. */
    inviteDecision?: "accepted" | "rejected" | "cancelled" | "expired";
    inviteStatus?:
      | "pending"
      | "accepted"
      | "pending_community"
      | "cancelled"
      | "declined"
      | "expired"
      | "superseded";
    joinRequestPending?: boolean;
    communityApprovalPending?: boolean;
    /** SuperAdmin delete/cancel reason for community_admin_* notifications */
    reason?: string;
  };
  createdAt?: string;
  updatedAt?: string;
};

export type NotificationResponse = {
  notifications: Notification[];
  unreadCount?: number;
  pagination?: {
    currentPage: number;
    totalPages: number;
    totalNotifications?: number;
    hasNextPage: boolean;
    limit: number;
  };
};
