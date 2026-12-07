export interface Notification {
  _id: string;
  type:
    | 'like'
    | 'comment'
    | 'comment_like'
    | 'follow'
    | 'follow_request'
    | 'follow_approved'
    | 'post_mention'
    | 'follow_request_accepted'
    | 'follow_request_rejected'
    | 'connect_follow_request'
    | 'connect_follow_accepted'
    | 'subscription_active'
    | 'route_access_request'
    | 'route_access_approved'
    | 'route_access_accepted'
    | 'route_access_rejected'
    | 'creator_program'
    | 'community_group_join'
    | 'community_group_join_approved'
    | 'community_event_published'
    | 'community_event_team_invite'
    | 'community_event_join'
    | 'community_event_join_approved'
    | 'community_event_join_rejected'
    | 'community_competition_removed'
    | 'community_event_reminder'
    | 'community_competition_closing'
    | 'community_event_waitlist_promoted'
    | 'community_event_showcase_published'
    | 'community_admin_removed'
    | 'community_event_admin_cancelled'
    | 'community_event_settings_updated'
    | 'connect_admin_nomination'
    | 'connect_admin_accepted'
    | 'connect_admin_rejected'
    | 'connect_admin_change_request'
    | 'connect_admin_change_accepted'
    | 'connect_admin_change_rejected';
  fromUser: {
    _id: string;
    fullName: string;
    profilePic: string;
    email?: string;
  };
  toUser: string;
  post?: {
    _id: string;
    imageUrl: string;
    caption?: string;
    type?: string;
    user?: string;
  };
  comment?: {
    _id: string;
    text: string;
  };
  metadata?: {
    requesterName?: string;
    requesterProfilePic?: string;
    requestId?: string;
    [key: string]: any;
  };
  isRead: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationResponse {
  notifications: Notification[];
  unreadCount: number;
  pagination: {
    currentPage: number;
    totalPages: number;
    totalNotifications: number;
    hasNextPage: boolean;
    limit: number;
  };
}

export interface MarkAsReadResponse {
  message: string;
  unreadCount: number;
}

