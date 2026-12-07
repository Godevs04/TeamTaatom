import api from './api';
import { NotificationResponse, MarkAsReadResponse } from '../types/notification';
import logger from '../utils/logger';
import { parseError } from '../utils/errorCodes';
import { contentNoun, contentRoute, refId } from '../utils/contentRoutes';
import { connectPagePath } from '../utils/connectRoutes';

const notificationConnectPath = (notification: any) => {
  const connectPageId =
    notification.metadata?.connectPageId ||
    notification.connectPageId ||
    notification.entityId;
  if (!connectPageId) return null;
  const eventId = notification.metadata?.eventId || notification.eventId || null;
  return connectPagePath(connectPageId, { eventId });
};

/** Route for a notification about a post, short or long video; null when the content is gone. */
const notificationContentRoute = (notification: any, openComments: boolean) => {
  const postId = refId(notification.postId) || refId(notification.post);
  if (!postId) return null;
  const postType = notification.post?.type || notification.postType;
  const ownerId = refId(notification.post?.user) || notification.postOwnerId || null;
  return { path: contentRoute(postId, postType, ownerId, { openComments }), noun: contentNoun(postType) };
};

// Get notifications
export const getNotifications = async (page: number = 1, limit: number = 20): Promise<NotificationResponse> => {
  try {
    const response = await api.get(`/api/v1/notifications?page=${page}&limit=${limit}`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// Mark notification as read
export const markNotificationAsRead = async (notificationId: string): Promise<MarkAsReadResponse> => {
  try {
    const response = await api.put(`/api/v1/notifications/${notificationId}/read`);
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// Mark all notifications as read
export const markAllNotificationsAsRead = async (): Promise<MarkAsReadResponse> => {
  try {
    const response = await api.put('/api/v1/notifications/read-all');
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// Get unread notification count
export const getUnreadCount = async (): Promise<{ unreadCount: number }> => {
  try {
    const response = await api.get('/api/v1/notifications/unread-count');
    return response.data;
  } catch (error: any) {
    const parsedError = parseError(error);
    throw new Error(parsedError.userMessage);
  }
};

// Handle notification click - navigate to appropriate content
export const handleNotificationClick = async (notification: any): Promise<{ 
  success: boolean; 
  message: string; 
  shouldNavigate: boolean; 
  navigationPath?: string;
  contentUnavailable?: boolean;
}> => {
  try {
    // Mark notification as read first
    await markNotificationAsRead(notification._id);
    
    logger.debug(`Processing notification: ${notification.type}`, notification);
    
    // Determine navigation based on notification type
    switch (notification.type) {
      case 'like':
      case 'comment':
      case 'comment_like':
      case 'mention':
      case 'post_mention':
      case 'share': {
        const openComments =
          notification.type === 'comment' ||
          notification.type === 'comment_like' ||
          (notification.type === 'post_mention' &&
            !!(notification.comment || notification.commentId || notification.metadata?.text != null));
        const route = notificationContentRoute(notification, openComments);
        if (route) {
          return {
            success: true,
            message: `Opening ${route.noun}...`,
            shouldNavigate: true,
            navigationPath: route.path,
          };
        }
        // Content was deleted
        return {
          success: true,
          message: 'This content is no longer available.',
          shouldNavigate: false,
          contentUnavailable: true
        };
      }
        
      case 'follow':
        // Navigate to user profile
        if (notification.fromUserId || notification.fromUser?._id) {
          const userId = notification.fromUserId || notification.fromUser?._id;
          return {
            success: true,
            message: 'Navigating to profile...',
            shouldNavigate: true,
            navigationPath: `/profile/${userId}`
          };
        }
        // User account was deleted
        return {
          success: true,
          message: 'This user is no longer available.',
          shouldNavigate: false,
          contentUnavailable: true
        };

      case 'connect_follow_request':
      case 'connect_follow_accepted': {
        const navigationPath = notificationConnectPath(notification);
        if (navigationPath) {
          return {
            success: true,
            message: 'Opening community...',
            shouldNavigate: true,
            navigationPath,
          };
        }
        return {
          success: true,
          message: 'This community is no longer available.',
          shouldNavigate: false,
          contentUnavailable: true,
        };
      }

      case 'follow_request': {
        const meta = notification.metadata || {};
        const connectPageId = meta.connectPageId || notification.connectPageId;
        if ((meta.kind === 'connect_page_follow' || connectPageId) && connectPageId) {
          return {
            success: true,
            message: 'Opening community...',
            shouldNavigate: true,
            navigationPath: notificationConnectPath(notification) || `/connect/page/${connectPageId}`,
          };
        }
        // Match push deep link: profile follow requests open the inbox for Approve/Decline
        return {
          success: true,
          message: 'Opening notifications...',
          shouldNavigate: true,
          navigationPath: '/notifications',
        };
      }

      case 'follow_approved':
      case 'route_access_approved': {
        const meta = notification.metadata || {};
        const connectPageId = meta.connectPageId || notification.connectPageId;
        if (meta.kind === 'connect_page_follow' && connectPageId) {
          return {
            success: true,
            message: 'Opening community...',
            shouldNavigate: true,
            navigationPath: notificationConnectPath(notification) || `/connect/page/${connectPageId}`,
          };
        }
        // Navigate to approver's profile
        if (notification.fromUserId || notification.fromUser?._id) {
          const userId = notification.fromUserId || notification.fromUser?._id;
          return {
            success: true,
            message: 'Navigating to profile...',
            shouldNavigate: true,
            navigationPath: `/profile/${userId}`
          };
        }
        return {
          success: true,
          message: 'This user account is no longer available.',
          shouldNavigate: false
        };
      }

      case 'route_access_request':
        // Navigate to Route Access Requests screen under settings
        return {
          success: true,
          message: 'Opening route access requests...',
          shouldNavigate: true,
          navigationPath: '/settings/route-access-requests'
        };

      case 'route_access_accepted':
      case 'route_access_rejected':
        // No navigation needed, just read-marked
        return {
          success: true,
          message: 'Notification marked as read',
          shouldNavigate: false
        };

      case 'subscription_active': {
        // Sent to the page owner when someone activates a paid subscription /
        // purchase on their Connect page. Tapping opens the page so they can
        // see the new subscriber list.
        const navigationPath = notificationConnectPath(notification);
        if (navigationPath) {
          return {
            success: true,
            message: 'Opening your Connect page...',
            shouldNavigate: true,
            navigationPath,
          };
        }
        return {
          success: true,
          message: 'This page is no longer available.',
          shouldNavigate: false,
          contentUnavailable: true,
        };
      }

      case 'creator_program':
        return {
          success: true,
          message: notification.metadata?.message || 'Opening Creator Dashboard...',
          shouldNavigate: true,
          navigationPath: '/creator-monetization',
        };

      case 'connect_admin_nomination':
      case 'connect_admin_accepted':
      case 'connect_admin_rejected':
      case 'connect_admin_change_request':
      case 'connect_admin_change_accepted':
      case 'connect_admin_change_rejected': {
        const connectPageId =
          notification.metadata?.connectPageId ||
          notification.connectPageId ||
          notification.entityId;
        if (connectPageId) {
          return {
            success: true,
            message: 'Opening members...',
            shouldNavigate: true,
            navigationPath: connectPagePath(connectPageId, { members: true }),
          };
        }
        return {
          success: true,
          message: 'This page is no longer available.',
          shouldNavigate: false,
          contentUnavailable: true,
        };
      }

      case 'community_group_join':
      case 'community_group_join_approved':
      case 'community_event_published':
      case 'community_event_team_invite':
      case 'community_event_join':
      case 'community_event_join_approved':
      case 'community_event_join_rejected':
      case 'community_competition_removed':
      case 'community_event_reminder':
      case 'community_competition_closing':
      case 'community_event_waitlist_promoted':
      case 'community_event_showcase_published':
      case 'community_admin_removed':
      case 'community_event_admin_cancelled':
      case 'community_event_settings_updated': {
        const navigationPath = notificationConnectPath(notification);
        if (navigationPath) {
          return {
            success: true,
            message: 'Opening community...',
            shouldNavigate: true,
            navigationPath,
          };
        }
        return {
          success: true,
          message: 'This community is no longer available.',
          shouldNavigate: false,
          contentUnavailable: true,
        };
      }

      case 'post_deleted':
      case 'short_deleted':
        return {
          success: true,
          message: 'This content has been deleted by the user.',
          shouldNavigate: false
        };
        
      default: {
        // For unknown notification types, navigate by content type if available
        const route = notificationContentRoute(notification, false);
        if (route) {
          return {
            success: true,
            message: `Opening ${route.noun}...`,
            shouldNavigate: true,
            navigationPath: route.path,
          };
        }
        if (notification.fromUserId || notification.fromUser?._id) {
          const userId = notification.fromUserId || notification.fromUser?._id;
          return {
            success: true,
            message: 'Navigating to profile...',
            shouldNavigate: true,
            navigationPath: `/profile/${userId}`
          };
        }
        // No navigation possible, but successfully processed
        return {
          success: true,
          message: 'Notification processed successfully.',
          shouldNavigate: false
        };
      }
    }
  } catch (error: any) {
    logger.error('handleNotificationClick', error);
    const errorMessage = error?.message || '';
    
    // Check if error indicates content was deleted
    if (errorMessage.toLowerCase().includes('deleted') || 
        errorMessage.toLowerCase().includes('removed') ||
        errorMessage.toLowerCase().includes('not found')) {
      return {
        success: true,
        message: 'This content is no longer available.',
        shouldNavigate: false
      };
    }
    
    return {
      success: false,
      message: errorMessage || 'Failed to process notification. Please try again.',
      shouldNavigate: false
    };
  }
};

