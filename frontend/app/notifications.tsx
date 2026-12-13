import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SectionList,
  TouchableOpacity,
  Image,
  RefreshControl,
  Dimensions,
  Platform,
} from 'react-native';
import LoadingGlobe from '../components/LoadingGlobe';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme } from '../context/ThemeContext';
import { useAlert } from '../context/AlertContext';
import NavBar from '../components/NavBar';
import FollowRequestPopup from '../components/FollowRequestPopup';
import CustomAlert from '../components/CustomAlert';
import { getNotifications, markNotificationAsRead, markAllNotificationsAsRead, handleNotificationClick } from '../services/notifications';
import { socketService } from '../services/socket';
import { approveFollowRequest, rejectFollowRequest } from '../services/profile';
import { acceptConnectFollowRequest, rejectConnectFollowRequest } from '../services/connect';
import { acceptEventTeamInvite, declineEventTeamInvite } from '../services/community';
import { Notification } from '../types/notification';
import { triggerRefreshHaptic } from '../utils/hapticFeedback';
import { theme } from '../constants/theme';
import logger from '../utils/logger';
import { confirmAction, confirmDestructive } from '../utils/confirmDestructive';
import { FILTER_PREVIEW_OVERLAY, ImageFilterType } from '../components/ImageEditModal';
import { getApiUrl } from '../utils/config';
import { contentNoun } from '../utils/contentRoutes';
import * as ExpoNotifications from 'expo-notifications';

const isConnectPageFollowNotification = (n?: Notification | null) =>
  !!(n?.metadata && (n.metadata.kind === 'connect_page_follow' || n.metadata.connectPageId));

const followRequestDedupeKey = (n: Notification) => {
  const fromId = n.fromUser?._id || 'unknown';
  if (isConnectPageFollowNotification(n)) {
    return `${fromId}-connect-${n.metadata?.connectPageId || 'page'}`;
  }
  return `${fromId}-follow_request`;
};

const resolvePhotoUrl = (url?: string | null): string | undefined => {
  if (!url) return undefined;
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  const cleanPath = url.startsWith('/') ? url : `/${url}`;
  return getApiUrl(cleanPath);
};

// Responsive dimensions
const { width: screenWidth, height: screenHeight } = Dimensions.get('window');
const isTablet = screenWidth >= 768;
const isWeb = Platform.OS === 'web';
const isIOS = Platform.OS === 'ios';
const isAndroid = Platform.OS === 'android';

// Elegant font families for each platform
const getFontFamily = (weight: '400' | '500' | '600' | '700' | '800' = '400') => {
  if (isWeb) {
    return 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  }
  if (isIOS) {
    return 'System';
  }
  return 'Roboto';
};

interface NotificationSection {
  title: string;
  data: Notification[];
}

// Module-level cache: persists across navigation within the session.
// Maps notificationId → 'accepted' | 'rejected'
const processedFollowRequests = new Map<string, 'accepted' | 'rejected'>();
const processedTeamInvites = new Map<string, 'accepted' | 'rejected'>();

export default function NotificationsScreen() {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [followRequestPopup, setFollowRequestPopup] = useState({
    visible: false,
    notification: null as Notification | null,
    loading: false,
  });
  const [teamInviteBusyId, setTeamInviteBusyId] = useState<string | null>(null);
  const [failedThumbnails, setFailedThumbnails] = useState<Set<string>>(() => new Set());
  const [contentUnavailableAlert, setContentUnavailableAlert] = useState<{
    visible: boolean;
    title: string;
    message: string;
  }>({ visible: false, title: '', message: '' });
  const router = useRouter();
  const { theme, mode } = useTheme();
  const { showSuccess, showError, showInfo, showWarning } = useAlert();

  const loadNotifications = useCallback(async (pageNum = 1, isRefresh = false) => {
    try {
      if (pageNum === 1) {
        setLoading(true);
      } else {
        setLoadingMore(true);
      }

      const response = await getNotifications(pageNum, 20);
      const rawList = response?.notifications ?? [];
      if (!Array.isArray(rawList)) {
        setNotifications([]);
        setHasMore(false);
        return;
      }

      // Filter out duplicate follow_request notifications (client-side safety check).
      // Keep profile vs community join requests distinct.
      const seenFollowRequests = new Set<string>();
      const filteredNotifications = rawList.filter((n: Notification) => {
        if (n.type === 'follow_request') {
          const key = followRequestDedupeKey(n);
          if (seenFollowRequests.has(key)) {
            return false;
          }
          seenFollowRequests.add(key);
        }
        return true;
      });
      
      // Apply session cache: if we processed a follow request this session,
      // override what the API returned so the correct status is always shown.
      const withSessionState: Notification[] = filteredNotifications.map((n: Notification): Notification => {
        if (n.type === 'follow_request' && processedFollowRequests.has(n._id)) {
          const action = processedFollowRequests.get(n._id)!;
          const resolvedType: Notification['type'] =
            action === 'accepted' ? 'follow_request_accepted' : 'follow_request_rejected';
          return { ...n, type: resolvedType, isRead: true };
        }
        return n;
      });

      if (isRefresh || pageNum === 1) {
        setFailedThumbnails(() => new Set());
        setNotifications(withSessionState);
      } else {
        // For pagination, filter new notifications and merge with existing (avoid duplicates)
        setNotifications(prev => {
          const existingIds = new Set(prev.map(n => n._id));
          const newFiltered = withSessionState.filter(n => !existingIds.has(n._id));
          const followRequestKeys = new Set<string>();
          const allNotifications = [...prev, ...newFiltered];
          return allNotifications.filter(n => {
            if (n.type === 'follow_request') {
              const key = followRequestDedupeKey(n);
              if (followRequestKeys.has(key)) {
                return false;
              }
              followRequestKeys.add(key);
            }
            return true;
          });
        });
      }
      
      setHasMore(response?.pagination?.hasNextPage ?? false);
      setPage(pageNum);
    } catch (error) {
      logger.error('Failed to load notifications:', error);
      if (pageNum === 1) setNotifications([]);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  const onRefresh = useCallback(async () => {
    // Trigger haptic feedback for better UX
    triggerRefreshHaptic();
    setRefreshing(true);
    await loadNotifications(1, true);
    setRefreshing(false);
  }, [loadNotifications]);

  const loadMore = useCallback(async () => {
    if (!loadingMore && hasMore) {
      await loadNotifications(page + 1);
    }
  }, [loadNotifications, loadingMore, hasMore, page]);

  useEffect(() => {
    const init = async () => {
      await loadNotifications();
      try {
        await markAllNotificationsAsRead();
        setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
        if (Platform.OS !== 'web') {
          ExpoNotifications.setBadgeCountAsync(0).catch(() => {});
        }
      } catch (err) {
        logger.error('Failed to auto-clear notifications on mount:', err);
      }
    };
    init();
  }, [loadNotifications]);

  // Real-time: prepend new notifications as they arrive via socket
  // Server emits { userId, notification } — unwrap before list insert.
  useEffect(() => {
    const onNotification = (payload: any) => {
      const incoming = (payload?.notification ?? payload) as Notification | undefined;
      if (!incoming?._id) return;
      setNotifications((prev) => {
        if (prev.some((n) => n._id === incoming._id)) return prev;
        const withCreatedAt: Notification = {
          ...incoming,
          createdAt: incoming.createdAt || new Date().toISOString(),
          updatedAt: incoming.updatedAt || incoming.createdAt || new Date().toISOString(),
          isRead: incoming.isRead ?? false,
        };
        return [withCreatedAt, ...prev];
      });
    };
    socketService.subscribe('notification', onNotification);
    return () => {
      socketService.unsubscribe('notification', onNotification);
    };
  }, []);

  const handleNotificationPress = async (notification: Notification) => {
    try {
      // Handle special cases first
      if (notification.type === 'follow_request_accepted' ||
          notification.type === 'follow_request_rejected') {
        // Already processed — do nothing when tapped
        return;
      }

      if (notification.type === 'follow_request') {
        setFollowRequestPopup({
          visible: true,
          notification: notification,
          loading: false,
        });
        return;
      }

      // Team invites must use Accept/Deny — never auto-join on open/view.
      if (notification.type === 'community_event_team_invite') {
        if (processedTeamInvites.has(notification._id)) {
          const result = await handleNotificationClick(notification);
          if (result.success && result.shouldNavigate && result.navigationPath) {
            router.push(result.navigationPath);
          }
          return;
        }
        // Opening the row only navigates to the event; Accept/Deny are explicit buttons.
        const result = await handleNotificationClick(notification);
        if (result.success) {
          setNotifications((prev) =>
            prev.map((n) => (n._id === notification._id ? { ...n, isRead: true } : n))
          );
          if (result.shouldNavigate && result.navigationPath) {
            router.push(result.navigationPath);
          }
        }
        return;
      }

      // Use the new handleNotificationClick service
      const result = await handleNotificationClick(notification);
      
      if (result.success) {
        // Update notification as read in local state
        setNotifications(prev =>
          prev.map(n =>
            n._id === notification._id ? { ...n, isRead: true } : n
          )
        );

        // Navigate if needed
        if (result.shouldNavigate && result.navigationPath) {
          logger.debug('Navigating to:', result.navigationPath);
          router.push(result.navigationPath);
        } else {
          // Post/content no longer available — show popup
          const isUnavailable = result.contentUnavailable === true || /deleted|no longer available|not available|unavailable/i.test(result.message || '');
          if (isUnavailable) {
            setContentUnavailableAlert({
              visible: true,
              title: 'Content not available',
              message: result.message || 'This post or content is no longer available.',
            });
          } else {
            showInfo(result.message);
          }
        }
      } else {
        showError(result.message);
      }
    } catch (error: any) {
      logger.error('Failed to handle notification press:', error);
      showError('Failed to process notification. Please try again.');
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      await markAllNotificationsAsRead();
      setNotifications(prev =>
        prev.map(n => ({ ...n, isRead: true }))
      );
    } catch (error) {
      logger.error('Failed to mark all as read:', error);
    }
  };

  const handleFollowRequestApprove = async () => {
    if (!followRequestPopup.notification || followRequestPopup.loading) return;

    setFollowRequestPopup(prev => ({ ...prev, loading: true }));

    try {
      const notification = followRequestPopup.notification;
      const requesterId = notification.fromUser._id;
      const isConnect = isConnectPageFollowNotification(notification);
      const connectPageId = notification.metadata?.connectPageId as string | undefined;
      logger.debug(`Approving follow request for user: ${requesterId} connect=${isConnect} page=${connectPageId || ''}`);

      if (isConnect) {
        if (!connectPageId) {
          throw new Error('Missing community page for this join request');
        }
        await acceptConnectFollowRequest(connectPageId, requesterId);
      } else {
        await approveFollowRequest(requesterId);
      }

      processedFollowRequests.set(notification._id, 'accepted');

      setNotifications(prev =>
        prev.map(n => {
          const sameNotif = n._id === notification._id;
          const sameConnectPending =
            isConnect &&
            n.type === 'follow_request' &&
            isConnectPageFollowNotification(n) &&
            n.metadata?.connectPageId === connectPageId &&
            n.fromUser._id === requesterId;
          const sameProfilePending =
            !isConnect &&
            n.type === 'follow_request' &&
            !isConnectPageFollowNotification(n) &&
            n.fromUser._id === requesterId;
          if (sameNotif || sameConnectPending || sameProfilePending) {
            return {
              ...n,
              type: 'follow_request_accepted' as const,
              isRead: true,
              metadata: {
                ...(n.metadata || {}),
                ...(isConnect
                  ? { kind: 'connect_page_follow', connectPageId, audience: 'owner' }
                  : {}),
              },
            };
          }
          return n;
        })
      );

      setFollowRequestPopup({
        visible: false,
        notification: null,
        loading: false,
      });

      showSuccess(isConnect ? 'Join request accepted' : 'Follow request approved successfully!');
    } catch (error: any) {
      logger.error('Failed to approve follow request:', error);
      const errorMessage = error?.message || '';
      if (
        errorMessage.toLowerCase().includes('already processed') ||
        errorMessage.toLowerCase().includes('already approved') ||
        errorMessage.toLowerCase().includes('no pending')
      ) {
        const notification = followRequestPopup.notification!;
        processedFollowRequests.set(notification._id, 'accepted');
        setNotifications(prev =>
          prev.map(n => {
            if (
              n._id === notification._id ||
              (n.type === 'follow_request' && n.fromUser._id === notification.fromUser._id)
            ) {
              return { ...n, type: 'follow_request_accepted', isRead: true };
            }
            return n;
          })
        );
        setFollowRequestPopup({
          visible: false,
          notification: null,
          loading: false,
        });
        showSuccess('Request was already processed');
      } else {
        showError(errorMessage || 'Failed to approve request. Please try again.');
        setFollowRequestPopup(prev => ({ ...prev, loading: false }));
      }
    }
  };

  const handleFollowRequestReject = () => {
    const pending = followRequestPopup.notification;
    if (!pending || followRequestPopup.loading) return;
    // Connect page join requests: confirm before rejecting (profile follow requests stay one-tap).
    if (isConnectPageFollowNotification(pending)) {
      const name = pending.fromUser?.fullName || 'This member';
      confirmDestructive(
        'Reject join request?',
        `${name} will not be added to this page.`,
        'Reject',
        () => runFollowRequestReject()
      );
      return;
    }
    void runFollowRequestReject();
  };

  const runFollowRequestReject = async () => {
    if (!followRequestPopup.notification || followRequestPopup.loading) return;

    setFollowRequestPopup(prev => ({ ...prev, loading: true }));

    try {
      const notification = followRequestPopup.notification;
      const requesterId = notification.fromUser._id;
      const isConnect = isConnectPageFollowNotification(notification);
      const connectPageId = notification.metadata?.connectPageId as string | undefined;
      logger.debug(`Rejecting follow request for user: ${requesterId} connect=${isConnect} page=${connectPageId || ''}`);

      if (isConnect) {
        if (!connectPageId) {
          throw new Error('Missing community page for this join request');
        }
        await rejectConnectFollowRequest(connectPageId, requesterId);
      } else {
        await rejectFollowRequest(requesterId);
      }

      processedFollowRequests.set(notification._id, 'rejected');

      setNotifications(prev =>
        prev.map(n => {
          const sameNotif = n._id === notification._id;
          const sameConnectPending =
            isConnect &&
            n.type === 'follow_request' &&
            isConnectPageFollowNotification(n) &&
            n.metadata?.connectPageId === connectPageId &&
            n.fromUser._id === requesterId;
          const sameProfilePending =
            !isConnect &&
            n.type === 'follow_request' &&
            !isConnectPageFollowNotification(n) &&
            n.fromUser._id === requesterId;
          if (sameNotif || sameConnectPending || sameProfilePending) {
            return {
              ...n,
              type: 'follow_request_rejected' as const,
              isRead: true,
              metadata: {
                ...(n.metadata || {}),
                ...(isConnect
                  ? { kind: 'connect_page_follow', connectPageId, audience: 'owner' }
                  : {}),
              },
            };
          }
          return n;
        })
      );

      setFollowRequestPopup({
        visible: false,
        notification: null,
        loading: false,
      });

      showSuccess(isConnect ? 'Join request declined' : 'Follow request declined.');
    } catch (error: any) {
      logger.error('Failed to reject follow request:', error);
      const errorMessage = error?.message || '';
      if (
        errorMessage.toLowerCase().includes('already processed') ||
        errorMessage.toLowerCase().includes('already rejected') ||
        errorMessage.toLowerCase().includes('no pending')
      ) {
        const notification = followRequestPopup.notification!;
        processedFollowRequests.set(notification._id, 'rejected');
        setNotifications(prev =>
          prev.map(n => {
            if (
              n._id === notification._id ||
              (n.type === 'follow_request' && n.fromUser._id === notification.fromUser._id)
            ) {
              return { ...n, type: 'follow_request_rejected', isRead: true };
            }
            return n;
          })
        );
        setFollowRequestPopup({
          visible: false,
          notification: null,
          loading: false,
        });
        showSuccess('Request was already processed');
      } else {
        showError(errorMessage || 'Failed to reject request. Please try again.');
        setFollowRequestPopup(prev => ({ ...prev, loading: false }));
      }
    }
  };

  const handleFollowRequestCancel = () => {
    setFollowRequestPopup({
      visible: false,
      notification: null,
      loading: false,
    });
  };

  const handleTeamInviteAccept = (notification: Notification) => {
    if (teamInviteBusyId || processedTeamInvites.has(notification._id)) return;
    const teamId = notification.metadata?.teamId as string | undefined;
    if (!teamId) {
      showError('Missing team invite details');
      return;
    }
    confirmAction(
      'Join this team?',
      'You will join the event team after you confirm. If you are not already in the community, public communities add you automatically; private or followers-only communities need admin approval first.',
      'Accept',
      async () => {
        setTeamInviteBusyId(notification._id);
        try {
          const res = await acceptEventTeamInvite(teamId);
          processedTeamInvites.set(notification._id, 'accepted');
          setNotifications((prev) =>
            prev.map((n) =>
              n._id === notification._id
                ? {
                    ...n,
                    isRead: true,
                    metadata: {
                      ...(n.metadata || {}),
                      inviteDecision: 'accepted',
                      joinRequestPending: !!res?.joinRequestPending,
                      communityApprovalPending: !!res?.communityApprovalPending,
                      inviteStatus: res?.communityApprovalPending
                        ? 'pending_community'
                        : 'accepted',
                    },
                  }
                : n
            )
          );
          showSuccess(
            res?.joinRequestPending
              ? 'Joined the team — waiting for host approval to enter the event'
              : 'Joined the event team'
          );
          const result = await handleNotificationClick(notification);
          if (result.success && result.shouldNavigate && result.navigationPath) {
            router.push(result.navigationPath);
          }
        } catch (e: any) {
          showError(e?.message || 'Could not accept team invite');
        } finally {
          setTeamInviteBusyId(null);
        }
      }
    );
  };

  const handleTeamInviteDecline = (notification: Notification) => {
    if (teamInviteBusyId || processedTeamInvites.has(notification._id)) return;
    const teamId = notification.metadata?.teamId as string | undefined;
    if (!teamId) {
      showError('Missing team invite details');
      return;
    }
    confirmDestructive(
      'Decline team invite?',
      'You will not join this event team.',
      'Decline',
      async () => {
        setTeamInviteBusyId(notification._id);
        try {
          await declineEventTeamInvite(teamId);
          processedTeamInvites.set(notification._id, 'rejected');
          setNotifications((prev) =>
            prev.map((n) =>
              n._id === notification._id
                ? {
                    ...n,
                    isRead: true,
                    metadata: { ...(n.metadata || {}), inviteDecision: 'rejected' },
                  }
                : n
            )
          );
          showSuccess('Invite declined');
        } catch (e: any) {
          showError(e?.message || 'Could not decline team invite');
        } finally {
          setTeamInviteBusyId(null);
        }
      }
    );
  };

  const collapseDuplicateEventNotifications = (list: Notification[]): Notification[] => {
    const seen = new Set<string>();
    const out: Notification[] = [];
    for (const n of list) {
      const m = n?.metadata || {};
      const eventId = String(m.eventId || '');
      const groupChatId = String(m.groupChatId || '');
      const fromId = String(n.fromUser?._id || '');
      const collapseTypes = new Set([
        'community_event_showcase_published',
        'community_event_published',
        'community_event_settings_updated',
        'community_event_reminder',
        'community_competition_closing',
        'community_event_waitlist_promoted',
        'community_event_join',
        'community_event_join_approved',
        'community_event_join_rejected',
        'community_event_team_invite',
        'community_competition_removed',
        'community_group_join',
        'community_group_join_approved',
      ]);
      const connectJoin =
        n.type === 'follow_request' &&
        (m.kind === 'connect_page_follow' || !!m.connectPageId);
      const key = connectJoin
        ? `follow_request:${fromId}:${String(m.connectPageId || '')}`
        : collapseTypes.has(n.type) && (eventId || groupChatId)
          ? [
              n.type,
              eventId,
              groupChatId,
              String(m.changeKind || ''),
              String(m.teamId || ''),
              String(m.inviteStatus || ''),
              String(m.submissionId || ''),
              fromId,
            ].join(':')
          : String(n._id);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(n);
    }
    return out;
  };

  const groupNotificationsByTime = (rawNotifications: Notification[]): NotificationSection[] => {
    if (!rawNotifications?.length) return [];
    const notifications = collapseDuplicateEventNotifications(rawNotifications);

    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const yesterdayStart = new Date(todayStart.getTime() - 24 * 60 * 60 * 1000);
    const lastWeekStart = new Date(todayStart.getTime() - 7 * 24 * 60 * 60 * 1000);
    const lastMonthStart = new Date(todayStart.getTime() - 30 * 24 * 60 * 60 * 1000);

    const createdMs = (n: Notification) => {
      const t = n?.createdAt ? new Date(n.createdAt).getTime() : NaN;
      // Realtime payloads without createdAt still belong in Today
      return Number.isFinite(t) ? t : Date.now();
    };
    const todayNotifications = notifications.filter(n => createdMs(n) >= todayStart.getTime());
    const yesterdayNotifications = notifications.filter(n => {
      const t = createdMs(n);
      return t >= yesterdayStart.getTime() && t < todayStart.getTime();
    });
    const lastWeekNotifications = notifications.filter(n => {
      const t = createdMs(n);
      return t >= lastWeekStart.getTime() && t < yesterdayStart.getTime();
    });
    const lastMonthNotifications = notifications.filter(n => {
      const t = createdMs(n);
      return t >= lastMonthStart.getTime() && t < lastWeekStart.getTime();
    });
    const olderNotifications = notifications.filter(n => createdMs(n) < lastMonthStart.getTime());

    const sections: NotificationSection[] = [];
    if (todayNotifications.length > 0) sections.push({ title: 'Today', data: todayNotifications });
    if (yesterdayNotifications.length > 0) sections.push({ title: 'Yesterday', data: yesterdayNotifications });
    if (lastWeekNotifications.length > 0) sections.push({ title: 'Last 7 days', data: lastWeekNotifications });
    if (lastMonthNotifications.length > 0) sections.push({ title: 'Last 30 days', data: lastMonthNotifications });
    if (olderNotifications.length > 0) sections.push({ title: 'Older', data: olderNotifications });

    return sections;
  };

  const getNotificationIconColor = (type: string) => {
    switch (type) {
      case 'like':
      case 'comment':
      case 'comment_like':
      case 'post_mention':
        return '#FF3B30'; // Red color for likes, comments and mentions
      case 'follow':
      case 'follow_request':
      case 'follow_approved':
      case 'route_access_request':
      case 'community_group_join':
      case 'community_event_published':
      case 'community_event_team_invite':
      case 'community_event_join':
      case 'connect_admin_nomination':
      case 'connect_admin_change_request':
        return '#007AFF'; // Blue color for follows and requests
      case 'follow_request_accepted':
      case 'route_access_approved':
      case 'route_access_accepted':
      case 'community_group_join_approved':
      case 'community_event_join_approved':
      case 'connect_admin_accepted':
      case 'connect_admin_change_accepted':
        return '#34C759'; // Green for accepted/approved
      case 'follow_request_rejected':
      case 'route_access_rejected':
      case 'community_competition_removed':
      case 'community_admin_removed':
      case 'community_event_admin_cancelled':
      case 'community_event_join_rejected':
      case 'community_event_settings_updated':
      case 'connect_admin_rejected':
      case 'connect_admin_change_rejected':
        return '#8E8E93'; // Grey for rejected / admin removals
      case 'subscription_active':
        return '#34C759'; // Green for paid activations — distinct from social events
      default:
        return theme.colors.primary;
    }
  };

  const getNotificationIcon = (type: string) => {
    switch (type) {
      case 'like':
      case 'comment_like':
        return 'heart';
      case 'comment':
        return 'chatbubble';
      case 'post_mention':
        return 'at';
      case 'follow':
        return 'person-add';
      case 'follow_request':
      case 'community_group_join':
      case 'community_event_team_invite':
      case 'community_event_join':
      case 'connect_admin_nomination':
      case 'connect_admin_change_request':
        return 'person-add-outline';
      case 'community_event_published':
        return 'calendar-outline';
      case 'follow_approved':
      case 'route_access_approved':
      case 'route_access_accepted':
      case 'community_group_join_approved':
      case 'community_event_join_approved':
      case 'connect_admin_accepted':
      case 'connect_admin_change_accepted':
        return 'checkmark-circle';
      case 'follow_request_accepted':
        return 'checkmark-circle';
      case 'follow_request_rejected':
      case 'route_access_rejected':
      case 'community_competition_removed':
      case 'community_admin_removed':
      case 'community_event_admin_cancelled':
      case 'community_event_join_rejected':
      case 'connect_admin_rejected':
      case 'connect_admin_change_rejected':
        return 'close-circle';
      case 'community_event_settings_updated':
        return 'settings-outline';
      case 'route_access_request':
        return 'map-outline';
      case 'subscription_active':
        return 'cash';
      case 'creator_program':
        return 'cash-outline';
      default:
        return 'notifications';
    }
  };

  const getNotificationMessage = (notification: Notification) => {
    const { type, fromUser, metadata } = notification;
    const userName = fromUser?.fullName || 'Someone';
    const noun = contentNoun(notification.post?.type);
    const isConnect = isConnectPageFollowNotification(notification);
    const pageName = (metadata?.pageName as string) || 'community';

    switch (type) {
      case 'like':
        return `${userName} liked your ${noun}`;
      case 'comment_like':
        return `${userName} liked your comment`;
      case 'comment':
        return `${userName} commented on your ${noun}`;
      case 'post_mention':
        return notification.comment || metadata?.text != null
          ? `${userName} mentioned you in a comment`
          : `${userName} mentioned you in a ${noun}`;
      case 'follow':
        return `${userName} started following you`;
      case 'follow_request':
        // Must match push body for connect_follow_request
        return isConnect
          ? `${userName} requested to join ${pageName}`
          : `${userName} wants to follow you`;
      case 'follow_approved':
        // Must match push body for connect_follow_accepted / Follow Request Approved
        return isConnect
          ? `${userName} accepted your request to join ${pageName}`
          : `${userName} approved your follow request`;
      case 'follow_request_accepted':
        // Lead with actor name so name tap can open their profile
        return isConnect
          ? `${userName} — you accepted their request to join ${pageName}`
          : `${userName} — you accepted their follow request`;
      case 'follow_request_rejected':
        return isConnect
          ? `${userName} — you declined their request to join ${pageName}`
          : `${userName} — you declined their follow request`;
      case 'route_access_request':
        return `${userName} requested access to view your traveling routes`;
      case 'route_access_approved':
        return `${userName} approved your request to view their traveling routes`;
      case 'route_access_accepted':
        return `${userName} — you approved their route access request`;
      case 'route_access_rejected':
        return `${userName} — you declined their route access request`;
      case 'subscription_active': {
        const pageName = metadata?.connectPageName as string | undefined;
        const verb = metadata?.isCommunity ? 'purchased' : 'subscribed to';
        return pageName
          ? `${userName} ${verb} your page "${pageName}"`
          : `${userName} ${verb} your page`;
      }
      case 'creator_program':
        return metadata?.message || 'Creator Monetization was updated. Open Creator Dashboard for the current rules.';
      case 'community_group_join': {
        const groupName = (metadata?.groupName as string) || 'a group chat';
        return metadata?.message
          ? `${userName} ${metadata.message}`
          : `${userName} requested to join ${groupName}`;
      }
      case 'community_group_join_approved': {
        const groupName = (metadata?.groupName as string) || 'the group chat';
        return metadata?.message
          ? `${userName} ${metadata.message}`
          : `${userName} accepted your request to join ${groupName}`;
      }
      case 'community_event_published': {
        const eventTitle = (metadata?.eventTitle as string) || 'a new event';
        return metadata?.message
          ? `${userName} ${metadata.message}`
          : `${userName} published ${eventTitle}`;
      }
      case 'community_event_team_invite': {
        const teamName = (metadata?.teamName as string) || 'a team';
        const eventTitle = (metadata?.eventTitle as string) || 'an event';
        if (metadata?.inviteDecision === 'accepted') {
          if (metadata?.communityApprovalPending || metadata?.inviteStatus === 'pending_community') {
            return `${userName} — you accepted team ${teamName}; waiting for community approval for ${eventTitle}`;
          }
          return metadata?.joinRequestPending
            ? `${userName} — you joined team ${teamName}; waiting for host approval for ${eventTitle}`
            : `${userName} — you joined team ${teamName} for ${eventTitle}`;
        }
        if (metadata?.inviteDecision === 'rejected') {
          return `${userName} — you declined the invite to team ${teamName}`;
        }
        if (
          metadata?.inviteDecision === 'cancelled' ||
          metadata?.inviteStatus === 'cancelled'
        ) {
          return metadata?.message
            ? `${userName} ${metadata.message}`
            : `${userName} cancelled your invite to team ${teamName}`;
        }
        if (
          metadata?.inviteDecision === 'expired' ||
          metadata?.inviteStatus === 'expired' ||
          metadata?.inviteStatus === 'superseded'
        ) {
          return `Invite to team ${teamName} for ${eventTitle} expired — a fresh invite may have been sent`;
        }
        return metadata?.message
          ? `${userName} ${metadata.message}`
          : `${userName} invited you to join team ${teamName} for ${eventTitle}`;
      }
      case 'community_event_join': {
        const eventTitle = (metadata?.eventTitle as string) || 'an event';
        return metadata?.message
          ? `${userName} ${metadata.message}`
          : `${userName} requested to join ${eventTitle}`;
      }
      case 'community_event_join_approved': {
        const eventTitle = (metadata?.eventTitle as string) || 'the event';
        return metadata?.message
          ? `${userName} ${metadata.message}`
          : `${userName} accepted your request to join ${eventTitle}`;
      }
      case 'community_event_join_rejected': {
        const eventTitle = (metadata?.eventTitle as string) || 'the event';
        return metadata?.message
          ? `${userName} ${metadata.message}`
          : `${userName} declined your request to join ${eventTitle}`;
      }
      case 'community_competition_removed': {
        const eventTitle = (metadata?.eventTitle as string) || 'the event';
        return metadata?.message
          ? `${userName} ${metadata.message}`
          : `${userName} removed your competition entry for ${eventTitle}. Upload a new post, short, or video for this event — counts start fresh.`;
      }
      case 'community_event_reminder': {
        const eventTitle = (metadata?.eventTitle as string) || 'an event';
        return metadata?.message
          ? String(metadata.message)
          : `${eventTitle} is coming up soon`;
      }
      case 'community_competition_closing': {
        const eventTitle = (metadata?.eventTitle as string) || 'the event';
        return metadata?.message
          ? String(metadata.message)
          : `Competition for ${eventTitle} closes soon`;
      }
      case 'community_event_waitlist_promoted': {
        const eventTitle = (metadata?.eventTitle as string) || 'the event';
        return metadata?.message
          ? String(metadata.message)
          : `A spot opened — you're in for ${eventTitle}`;
      }
      case 'community_event_showcase_published': {
        const eventTitle = (metadata?.eventTitle as string) || 'the event';
        return metadata?.message
          ? `${userName} ${metadata.message}`
          : `Winners are up for ${eventTitle}`;
      }
      case 'community_admin_removed': {
        const removedName = (metadata?.pageName as string) || 'your community';
        const reason = (metadata?.reason as string) || '';
        return metadata?.message
          ? `${userName} ${metadata.message}`
          : `Taatom Admin removed "${removedName}"${reason ? `. Reason: ${reason}` : ''}`;
      }
      case 'community_event_admin_cancelled': {
        const eventTitle = (metadata?.eventTitle as string) || 'your event';
        const reason = (metadata?.reason as string) || '';
        return metadata?.message
          ? `${userName} ${metadata.message}`
          : `Taatom Admin cancelled "${eventTitle}"${reason ? `. Reason: ${reason}` : ''}`;
      }
      case 'community_event_settings_updated': {
        const eventTitle = (metadata?.eventTitle as string) || 'an event';
        if (metadata?.message) return String(metadata.message);
        return `${userName} updated settings for ${eventTitle}`;
      }
      case 'connect_admin_nomination':
      case 'connect_admin_accepted':
      case 'connect_admin_rejected':
      case 'connect_admin_change_request':
      case 'connect_admin_change_accepted':
      case 'connect_admin_change_rejected':
        // Prefer push-matched body stored on metadata.message
        if (metadata?.message) return String(metadata.message);
        if (type === 'connect_admin_nomination') {
          return `${userName} nominated a member as co-admin of ${pageName}`;
        }
        if (type === 'connect_admin_accepted') {
          return `${userName} approved a co-admin for ${pageName}`;
        }
        if (type === 'connect_admin_rejected') {
          return `${userName} declined a co-admin nomination for ${pageName}`;
        }
        if (type === 'connect_admin_change_request') {
          return `${userName} requested a change for ${pageName}`;
        }
        if (type === 'connect_admin_change_accepted') {
          return `${userName} approved your change for ${pageName}`;
        }
        return `${userName} declined your change for ${pageName}`;
      default:
        return 'You have a new notification';
    }
  };

  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);
    const diffInMinutes = Math.floor(diffInSeconds / 60);
    const diffInHours = Math.floor(diffInMinutes / 60);
    const diffInDays = Math.floor(diffInHours / 24);
    const diffInMonths = Math.floor(diffInDays / 30);

    if (diffInSeconds < 60) {
      return `${diffInSeconds}s ago`;
    } else if (diffInMinutes < 60) {
      return `${diffInMinutes}m ago`;
    } else if (diffInHours < 24) {
      return `${diffInHours}h ago`;
    } else if (diffInDays < 30) {
      return `${diffInDays}d ago`;
    } else if (diffInMonths < 12) {
      return `${diffInMonths}mo ago`;
    } else {
      const years = Math.floor(diffInMonths / 12);
      return `${years}y ago`;
    }
  };

  const openActorProfile = (notification: Notification) => {
    const fromId = notification.fromUser?._id;
    if (!fromId) return;
    router.push(`/profile/${fromId}`);
  };

  const renderNotificationMessage = (item: Notification) => {
    const full = getNotificationMessage(item);
    const userName = item.fromUser?.fullName || 'Someone';
    const fromId = item.fromUser?._id;
    const messageColor = mode === 'dark' ? '#FFFFFF' : '#1C1C1E';
    const canOpenProfile = !!fromId && full.startsWith(userName);
    const rest = canOpenProfile ? full.slice(userName.length).replace(/^\s+/, '') : null;

    if (canOpenProfile) {
      return (
        <Text style={[styles.notificationMessage, { color: messageColor }]}>
          <Text
            onPress={() => openActorProfile(item)}
            style={{ fontWeight: '700', color: messageColor }}
          >
            {userName}
          </Text>
          {rest ? ` ${rest}` : ''}
        </Text>
      );
    }

    return (
      <Text style={[styles.notificationMessage, { color: messageColor }]}>
        {full}
      </Text>
    );
  };

  const renderNotificationItem = ({ item }: { item: Notification }) => (
    <TouchableOpacity
      style={[
        styles.notificationItem,
        {
          backgroundColor: item.isRead
            ? (mode === 'dark' ? '#1C1C1E' : '#FFFFFF')
            : (mode === 'dark' ? '#2C2C2E' : '#F8F9FA'),
          borderLeftWidth: item.isRead ? 0 : 4,
          borderLeftColor: item.isRead ? 'transparent' : '#007AFF',
        },
      ]}
      onPress={() => handleNotificationPress(item)}
      activeOpacity={0.7}
    >
      <View style={styles.notificationContent}>
        <View style={styles.notificationLeft}>
          <View style={styles.avatarContainer}>
            <TouchableOpacity
              onPress={() => openActorProfile(item)}
              disabled={!item.fromUser?._id}
              activeOpacity={0.7}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel="Open profile"
            >
              {item.fromUser?.profilePic ? (
                <Image
                  source={{ uri: resolvePhotoUrl(item.fromUser.profilePic) }}
                  style={[
                    styles.avatar,
                    { borderColor: mode === 'dark' ? '#3A3A3C' : '#E5E5E7' }
                  ]}
                  onError={(error) => {
                    if (__DEV__) {
                      logger.warn('Profile image failed to load:', {
                        userId: item.fromUser?._id,
                        url: item.fromUser?.profilePic?.substring(0, 80),
                        // RN 0.88 types nativeEvent.error as a string (older versions passed an object).
                        error: String((error?.nativeEvent?.error as any)?.message ?? error?.nativeEvent?.error ?? 'Unknown')
                      });
                    }
                  }}
                  defaultSource={require('../assets/avatars/male_avatar.png')}
                />
              ) : (
                <View style={[
                  styles.avatarPlaceholder,
                  { 
                    backgroundColor: mode === 'dark' ? '#3A3A3C' : '#F2F2F7',
                    borderColor: mode === 'dark' ? '#3A3A3C' : '#E5E5E7'
                  }
                ]}>
                  <Ionicons 
                    name="person" 
                    size={24} 
                    color={mode === 'dark' ? '#8E8E93' : '#8E8E93'} 
                  />
                </View>
              )}
            </TouchableOpacity>
            
            <View style={[
              styles.notificationIcon, 
              { 
                backgroundColor: getNotificationIconColor(item.type),
                borderColor: mode === 'dark' ? '#1C1C1E' : '#FFFFFF'
              }
            ]} pointerEvents="none">
              <Ionicons
                name={getNotificationIcon(item.type) as any}
                size={12}
                color="white"
              />
            </View>
          </View>
        </View>

        <View style={styles.notificationText}>
          {renderNotificationMessage(item)}
          <Text style={[
            styles.notificationTime, 
            { color: mode === 'dark' ? '#8E8E93' : '#8E8E93' }
          ]}>
            {formatTime(item.createdAt)}
          </Text>
        </View>

        <View style={styles.notificationRight}>
          {item.type === 'community_event_team_invite' &&
          !processedTeamInvites.has(item._id) &&
          item.metadata?.inviteDecision !== 'accepted' &&
          item.metadata?.inviteDecision !== 'rejected' &&
          item.metadata?.inviteDecision !== 'cancelled' &&
          item.metadata?.inviteDecision !== 'expired' &&
          item.metadata?.inviteStatus !== 'cancelled' &&
          item.metadata?.inviteStatus !== 'declined' &&
          item.metadata?.inviteStatus !== 'expired' &&
          item.metadata?.inviteStatus !== 'superseded' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TouchableOpacity
                disabled={teamInviteBusyId === item._id}
                onPress={(e) => {
                  e.stopPropagation?.();
                  handleTeamInviteAccept(item);
                }}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 14,
                  backgroundColor: mode === 'dark' ? 'rgba(52,199,89,0.18)' : 'rgba(16,124,65,0.12)',
                }}
              >
                <Text style={{ color: '#107C41', fontWeight: '700', fontSize: 12 }}>Accept</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={teamInviteBusyId === item._id}
                onPress={(e) => {
                  e.stopPropagation?.();
                  handleTeamInviteDecline(item);
                }}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 6,
                  borderRadius: 14,
                  backgroundColor: mode === 'dark' ? 'rgba(255,59,48,0.16)' : 'rgba(239,68,68,0.1)',
                }}
              >
                <Text style={{ color: '#EF4444', fontWeight: '700', fontSize: 12 }}>Deny</Text>
              </TouchableOpacity>
            </View>
          ) : (
            (() => {
              const rawThumb =
                (typeof item.post?.imageUrl === 'string' && item.post.imageUrl.trim()) ||
                (typeof (item.post as any)?.thumbnailUrl === 'string' &&
                  (item.post as any).thumbnailUrl.trim()) ||
                '';
              const thumbUri = rawThumb ? resolvePhotoUrl(rawThumb) : '';
              const showPostThumb =
                !!item.post &&
                !!thumbUri &&
                !failedThumbnails.has(item._id) &&
                ['like', 'comment', 'post_mention'].includes(item.type);
              if (!showPostThumb) return null;
              return (
                <View
                  style={[
                    styles.postThumbnailContainer,
                    { borderColor: theme.colors.border, backgroundColor: theme.colors.surfaceSecondary },
                  ]}
                >
                  <View style={{ position: 'relative' }}>
                    <Image
                      source={{ uri: thumbUri }}
                      style={styles.postThumbnail}
                      resizeMode="cover"
                      onError={() => {
                        setFailedThumbnails((prev) => new Set(prev).add(item._id));
                        if (__DEV__) {
                          logger.warn('Post thumbnail failed to load:', { postId: item.post?._id });
                        }
                      }}
                    />
                    {(item.post as any).filter &&
                      FILTER_PREVIEW_OVERLAY[(item.post as any).filter as ImageFilterType] && (
                        <View
                          pointerEvents="none"
                          style={[
                            StyleSheet.absoluteFill,
                            {
                              backgroundColor:
                                FILTER_PREVIEW_OVERLAY[(item.post as any).filter as ImageFilterType]!,
                            },
                          ]}
                        />
                      )}
                  </View>
                </View>
              );
            })()
          )}
          {!item.isRead && item.type !== 'community_event_team_invite' && (
            <View style={[
              styles.unreadDot,
              { borderColor: mode === 'dark' ? '#1C1C1E' : '#FFFFFF' }
            ]} />
          )}
        </View>
      </View>
    </TouchableOpacity>
  );

  const renderSectionHeader = ({ section }: { section: NotificationSection }) => (
    <View style={[
      styles.sectionHeader,
      { backgroundColor: mode === 'dark' ? '#000000' : '#F8F9FA' }
    ]}>
      <Text style={[
        styles.sectionTitle,
        { color: mode === 'dark' ? '#FFFFFF' : '#1C1C1E' }
      ]}>
        {section.title}
      </Text>
    </View>
  );

  const renderFooter = () => {
    if (!loadingMore) return null;
    return (
      <View style={[
        styles.footerLoader,
        { backgroundColor: mode === 'dark' ? '#000000' : '#F8F9FA' }
      ]}>
        <LoadingGlobe size="small" color="#007AFF" />
      </View>
    );
  };

  if (loading) {
    return (
      <View style={[
        styles.container,
        { backgroundColor: mode === 'dark' ? '#000000' : '#F8F9FA' }
      ]}>
        <NavBar title="Notifications" showBack={true} onBack={() => router.back()} />
        <View style={[
          styles.loadingContainer,
          { backgroundColor: mode === 'dark' ? '#000000' : '#F8F9FA' }
        ]}>
          <LoadingGlobe size="large" color="#007AFF" />
        </View>
      </View>
    );
  }

  const sections = groupNotificationsByTime(notifications);

  return (
    <View style={[
      styles.container,
      { backgroundColor: mode === 'dark' ? '#000000' : '#F8F9FA' }
    ]}>
      <NavBar
        title="Notifications"
        showBack={true}
        onBack={() => router.back()}
        rightComponent={
          notifications.some(n => !n.isRead) ? (
            <TouchableOpacity onPress={handleMarkAllAsRead}>
              <Text style={[
                styles.markAllText,
                { color: '#007AFF' }
              ]}>
                Mark All Read
              </Text>
            </TouchableOpacity>
          ) : null
        }
      />

      {notifications.length === 0 ? (
        <View style={[
          styles.emptyContainer,
          { backgroundColor: mode === 'dark' ? '#000000' : '#F8F9FA' }
        ]}>
          <Ionicons 
            name="notifications-outline" 
            size={80} 
            color={mode === 'dark' ? '#3A3A3C' : '#C7C7CC'} 
          />
          <Text style={[
            styles.emptyTitle,
            { color: mode === 'dark' ? '#FFFFFF' : '#1C1C1E' }
          ]}>
            No Notifications Yet
          </Text>
          <Text style={[
            styles.emptyMessage,
            { color: mode === 'dark' ? '#8E8E93' : '#8E8E93' }
          ]}>
            When someone likes your posts, comments, or follows you, you'll see it here.
          </Text>
        </View>
      ) : (
        <View style={styles.listWrapper}>
          <SectionList
            sections={sections}
            keyExtractor={(item) => item._id || String(item.createdAt)}
            renderItem={({ item }) => (
              <View style={styles.notificationItemWrapper}>
                {renderNotificationItem({ item })}
              </View>
            )}
            renderSectionHeader={({ section }) => renderSectionHeader({ section })}
            stickySectionHeadersEnabled={false}
            style={styles.notificationList}
            contentContainerStyle={styles.notificationListContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={[theme.colors.primary]}
                tintColor={theme.colors.primary}
              />
            }
            onEndReached={loadMore}
            onEndReachedThreshold={0.2}
            ListFooterComponent={renderFooter}
            showsVerticalScrollIndicator={true}
          />
        </View>
      )}
      
      <FollowRequestPopup
        visible={followRequestPopup.visible}
        userName={followRequestPopup.notification?.fromUser?.fullName || ''}
        userEmail={followRequestPopup.notification?.fromUser?.email || ''}
        userId={followRequestPopup.notification?.fromUser?._id || null}
        message={
          isConnectPageFollowNotification(followRequestPopup.notification)
            ? `requested to join ${followRequestPopup.notification?.metadata?.pageName || 'this community'}`
            : 'wants to follow you'
        }
        onApprove={handleFollowRequestApprove}
        onReject={handleFollowRequestReject}
        onCancel={handleFollowRequestCancel}
        loading={followRequestPopup.loading}
      />

      <CustomAlert
        visible={contentUnavailableAlert.visible}
        title={contentUnavailableAlert.title}
        message={contentUnavailableAlert.message}
        type="info"
        showCancel={false}
        confirmText="OK"
        onClose={() => setContentUnavailableAlert(prev => ({ ...prev, visible: false }))}
        onConfirm={() => setContentUnavailableAlert(prev => ({ ...prev, visible: false }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    ...(isWeb && {
      maxWidth: isTablet ? 1000 : 800,
      alignSelf: 'center',
      width: '100%',
    } as any),
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: isTablet ? theme.spacing.xl : theme.spacing.lg,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: isTablet ? theme.spacing.xxl : 40,
  },
  emptyTitle: {
    fontSize: isTablet ? theme.typography.h1.fontSize : 28,
    fontFamily: getFontFamily('600'),
    fontWeight: '600',
    marginTop: isTablet ? theme.spacing.xl : 20,
    marginBottom: isTablet ? theme.spacing.md : 12,
    textAlign: 'center',
    letterSpacing: isIOS ? -0.3 : 0,
    ...(isWeb && {
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    } as any),
  },
  emptyMessage: {
    fontSize: isTablet ? theme.typography.body.fontSize + 2 : 17,
    fontFamily: getFontFamily('400'),
    textAlign: 'center',
    lineHeight: isTablet ? 26 : 24,
    fontWeight: '400',
    maxWidth: isTablet ? 500 : 300,
    ...(isWeb && {
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    } as any),
  },
  sectionHeader: {
    paddingHorizontal: isTablet ? theme.spacing.xl : 20,
    paddingVertical: isTablet ? theme.spacing.md : 12,
  },
  sectionTitle: {
    fontSize: isTablet ? theme.typography.body.fontSize + 2 : 17,
    fontFamily: getFontFamily('600'),
    fontWeight: '600',
    letterSpacing: 0.2,
    ...(isWeb && {
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    } as any),
  },
  listWrapper: {
    flex: 1,
    minHeight: 200,
  },
  notificationList: {
    flex: 1,
    width: '100%',
  },
  notificationListContent: {
    flexGrow: 1,
    paddingBottom: isTablet ? theme.spacing.xl : 24,
  },
  notificationItemWrapper: {
    width: '100%',
  },
  notificationItem: {
    marginHorizontal: isTablet ? theme.spacing.xl : theme.spacing.lg,
    marginVertical: isTablet ? 6 : 4,
    borderRadius: isTablet ? theme.borderRadius.lg : 16,
  },
  notificationContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: isTablet ? theme.spacing.lg : 16,
  },
  notificationLeft: {
    marginRight: isTablet ? theme.spacing.lg : 16,
  },
  avatarContainer: {
    position: 'relative',
  },
  avatar: {
    width: isTablet ? 60 : 40,
    height: isTablet ? 60 : 40,
    borderRadius: isTablet ? 30 : 20,
    borderWidth: 2,
  },
  avatarPlaceholder: {
    width: isTablet ? 60 : 40,
    height: isTablet ? 60 : 40,
    borderRadius: isTablet ? 30 : 20,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
  },
  notificationIcon: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: isTablet ? 24 : 20,
    height: isTablet ? 24 : 20,
    borderRadius: isTablet ? 12 : 10,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
  },
  notificationText: {
    flex: 1,
    marginRight: isTablet ? theme.spacing.md : 12,
  },
  notificationMessage: {
    fontSize: isTablet ? theme.typography.body.fontSize + 1 : 15,
    fontFamily: getFontFamily('600'),
    fontWeight: '600',
    lineHeight: isTablet ? 22 : 20,
    marginBottom: 4,
    ...(isWeb && {
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    } as any),
  },
  notificationTime: {
    fontSize: isTablet ? theme.typography.small.fontSize + 1 : 12,
    fontFamily: getFontFamily('500'),
    fontWeight: '500',
    opacity: 0.7,
    ...(isWeb && {
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    } as any),
  },
  notificationRight: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  postThumbnailContainer: {
    borderRadius: isTablet ? theme.borderRadius.md : 12,
    overflow: 'hidden',
    borderWidth: 2,
  },
  postThumbnail: {
    width: isTablet ? 60 : 48,
    height: isTablet ? 60 : 48,
  },
  unreadDot: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: isTablet ? 12 : 10,
    height: isTablet ? 12 : 10,
    borderRadius: isTablet ? 6 : 5,
    backgroundColor: '#FF3B30',
    borderWidth: 2,
  },
  footerLoader: {
    paddingVertical: isTablet ? theme.spacing.xl : 24,
    alignItems: 'center',
  },
  markAllText: {
    fontSize: isTablet ? theme.typography.body.fontSize + 2 : 17,
    fontFamily: getFontFamily('600'),
    fontWeight: '600',
    ...(isWeb && {
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    } as any),
  },
});