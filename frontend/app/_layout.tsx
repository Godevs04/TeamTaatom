import React, { useEffect, useState, Suspense, useRef, useCallback } from 'react';
import { View, StyleSheet, Text, TouchableOpacity, AppState, Platform } from 'react-native';
import LoadingGlobe from '../components/LoadingGlobe';
import WebSeo from '../components/WebSeo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useFonts } from 'expo-font';
import Ionicons from '@expo/vector-icons/Ionicons';
import { initializeAuth, getLastAuthError, getUserFromStorage, refreshAuthState, getCurrentUser } from '../services/auth';
import { PROFILE_ONBOARDING_VERSION } from '../constants/profileOnboarding';
import { updateFCMPushToken, saveExpoPushToken } from '../services/profile';
import { fcmService } from '../services/fcm';
import { registerForPushNotificationsAsync } from '../services/pushNotifications';
import { contentRoute } from '../utils/contentRoutes';
import { connectPagePath } from '../utils/connectRoutes';
import { ThemeProvider, useTheme } from '../context/ThemeContext';
import { SettingsProvider } from '../context/SettingsContext';
import { AlertProvider, useAlert } from '../context/AlertContext';
import { installAlertShim } from '../utils/installAlertShim';

// Every Alert.alert(...) in the app now shows the in-app dialog (not the stock native popup).
installAlertShim();
import { ScrollProvider } from '../context/ScrollContext';
import NetInfo from '@react-native-community/netinfo';
import { socketService } from '../services/socket';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter, usePathname, useSegments } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as Linking from 'expo-linking';
import ResponsiveContainer from '../components/ResponsiveContainer';
import { useWebOptimizations } from '../hooks/useWebOptimizations';
import { analyticsService } from '../services/analytics';
import { featureFlagsService } from '../services/featureFlags';
import { crashReportingService } from '../services/crashReporting';
import { ErrorBoundary } from '../utils/errorBoundary';
import { registerServiceWorker } from '../utils/serviceWorker';
import { JourneyProvider } from '../context/JourneyContext';
import { BackgroundLocationDisclosureHost } from '../components/permissions/BackgroundLocationDisclosureHost';
import BrandCampaignHost from '../components/BrandCampaignHost';
import StoreReviewHost from '../components/StoreReviewHost';
import { SubscriptionProvider } from '../context/SubscriptionContext';
import * as Sentry from '@sentry/react-native';
import * as Location from 'expo-location';
import logger from '../utils/logger';
import { Audio } from '../utils/expoAv';

function setAudioModeSafe(mode: Parameters<typeof Audio.setAudioModeAsync>[0]) {
  return Audio.setAudioModeAsync(mode).catch((error) => {
    logger.warn('[RootLayout] Audio mode is not available in Expo Go', error);
  });
}
import { audioManager } from '../utils/audioManager';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { imageCacheManager } from '../utils/imageCacheManager';
import LottieSplashScreen from '../components/LottieSplashScreen';
import { testAPIConnectivity } from '../utils/connectivity';
import Constants from 'expo-constants';
import { runStartupDiagnostics } from '../utils/startupDiagnostics';
import { getCachedAuthToken } from '../utils/authTokenCache';
import { readRawStoredUserData } from '../utils/secureUserStorage';
import { shortCodeFromPath, wasShortLinkOpenedRecently } from '../utils/shortLinkIntent';

const extra = Constants.expoConfig?.extra || {};
const parseSampleRate = (value: unknown, fallback: number) => {
  const num = typeof value === 'string' ? Number(value) : Number.NaN;
  if (!Number.isFinite(num) || num < 0 || num > 1) return fallback;
  return num;
};

// Initialize Sentry in a crash-safe manner (never throw during bootstrap).
const SENTRY_DSN = (process.env.EXPO_PUBLIC_SENTRY_DSN || extra.EXPO_PUBLIC_SENTRY_DSN || extra.SENTRY_DSN) as
  | string
  | undefined;
try {
  if (SENTRY_DSN) {
    Sentry.init({
      dsn: SENTRY_DSN,
      sendDefaultPii: true,
      enableLogs: true,
      // @ts-ignore - Sentry requires 8.5.0+ for tombstone collection
      enableTombstone: true,
      replaysSessionSampleRate: parseSampleRate(
        process.env.EXPO_PUBLIC_SENTRY_REPLAY_SESSION_SAMPLE_RATE || extra.EXPO_PUBLIC_SENTRY_REPLAY_SESSION_SAMPLE_RATE,
        0.1
      ),
      replaysOnErrorSampleRate: parseSampleRate(
        process.env.EXPO_PUBLIC_SENTRY_REPLAY_ON_ERROR_SAMPLE_RATE || extra.EXPO_PUBLIC_SENTRY_REPLAY_ON_ERROR_SAMPLE_RATE,
        1
      ),
      integrations: [Sentry.mobileReplayIntegration(), Sentry.feedbackIntegration()],
      environment: (process.env.EXPO_PUBLIC_ENV || extra.EXPO_PUBLIC_ENV || process.env.NODE_ENV || 'development') as string,
    });
  } else {
    logger.warn('Sentry DSN not found. Sentry error tracking is disabled.');
  }
} catch (sentryInitError) {
  logger.error('Sentry initialization failed (non-blocking):', sentryInitError);
}


// Keep the splash screen visible while we fetch resources
SplashScreen.preventAutoHideAsync();

// Expo notification handler: show alert, sound, badge (iOS / native only)
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: true,
    }),
  });
}

const POST_NOTIFICATION_TYPES = new Set(['like', 'comment', 'mention', 'post_mention', 'share', 'trip_created', 'trip_approved']);
const PROFILE_NOTIFICATION_TYPES = new Set(['follow', 'follow_approved', 'route_access_approved']);
const CONNECT_NOTIFICATION_TYPES = new Set([
  'subscription_active',
  'connect_follow_request',
  'connect_follow_accepted',
  'connect_admin_nomination',
  'connect_admin_accepted',
  'connect_admin_rejected',
  'connect_admin_change_request',
  'connect_admin_change_accepted',
  'connect_admin_change_rejected',
  'community_group_join',
  'community_group_join_approved',
  'community_event_published',
  'community_event_team_invite',
  'community_event_join',
  'community_event_join_approved',
  'community_event_join_rejected',
  'community_competition_removed',
  'community_event_reminder',
  'community_competition_closing',
  'community_event_waitlist_promoted',
  'community_event_showcase_published',
  'community_admin_removed',
  'community_event_admin_cancelled',
  'community_event_settings_updated',
]);
const REQUEST_INBOX_TYPES = new Set([
  'follow_request',
  'follow_request_accepted',
  'follow_request_rejected',
]);

/** Maps a push notification's data payload (Expo or FCM) to the in-app route it should open. */
function notificationTargetPath(data: Record<string, unknown> | undefined | null): string | null {
  if (!data) return null;
  const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : null);

  let metadata: Record<string, any> | undefined;
  if (data.metadata) {
    try {
      metadata = typeof data.metadata === 'string' ? JSON.parse(data.metadata) : (data.metadata as Record<string, any>);
    } catch (e) {
      logger.error('Failed to parse push notification metadata:', e);
    }
  }

  const type = str(data.type);
  const rawScreen = str(data.screen) || str(data.path) || str(data.url);
  // Legacy pushes used /home as a dead-end fallback — treat it as "no screen"
  const screen = rawScreen && rawScreen !== '/home' && rawScreen !== 'home' ? rawScreen : null;
  const postId = str(data.postId) || str(data.post_id) ||
    (type && POST_NOTIFICATION_TYPES.has(type) ? str(data.entityId) : null);
  const userId =
    str(data.userId) || str(data.user_id) || str(data.profileId) || str(data.profile_id) ||
    str(data.fromUserId) || str(data.senderId);
  const chatWith = str(data.chatWith);
  const chatId = str(data.chatId);
  const isConnectKind =
    str(data.kind) === 'connect_page_follow' || metadata?.kind === 'connect_page_follow';
  const connectPageId =
    str(data.connectPageId) ||
    str(metadata?.connectPageId) ||
    (type && CONNECT_NOTIFICATION_TYPES.has(type) ? str(data.entityId) : null) ||
    (isConnectKind ? str(data.entityId) : null);
  const eventId = str(data.eventId) || str(metadata?.eventId);

  if (chatWith) return `/chat/thread?userId=${encodeURIComponent(chatWith)}`;
  if (chatId) return `/chat/thread?chatId=${encodeURIComponent(chatId)}`;

  // Community join / subscription — before generic screen so a stale /home never wins
  if (connectPageId && ((type && CONNECT_NOTIFICATION_TYPES.has(type)) || isConnectKind)) {
    const openMembers =
      type === 'connect_admin_nomination' ||
      type === 'connect_admin_accepted' ||
      type === 'connect_admin_rejected' ||
      type === 'connect_admin_change_request' ||
      type === 'connect_admin_change_accepted' ||
      type === 'connect_admin_change_rejected';
    return connectPagePath(connectPageId, { eventId, members: openMembers });
  }
  if (connectPageId && type === 'follow_request') {
    return connectPagePath(connectPageId, { eventId });
  }

  // Explicit deep link from server (already validated above that it isn't /home)
  if (screen) return screen.startsWith('/') ? screen : `/${screen}`;

  if (postId && type && POST_NOTIFICATION_TYPES.has(type)) {
    // Keep openComments in sync with backend getScreenForType + in-app handleNotificationClick
    const openComments =
      type === 'comment' ||
      (type === 'post_mention' &&
        !!(str(data.commentId) || metadata?.commentId || metadata?.text));
    return contentRoute(postId, str(data.postType), str(data.postOwnerId), { openComments });
  }

  // Profile follow requests open the in-app inbox so Approve/Decline is available
  if (type && REQUEST_INBOX_TYPES.has(type)) {
    return '/notifications';
  }

  if (type === 'route_access_request') {
    return '/settings/route-access-requests';
  }
  if (type === 'creator_program') {
    return '/creator-monetization';
  }
  if (type === 'message') {
    if (chatWith) return `/chat/thread?userId=${encodeURIComponent(chatWith)}`;
    if (chatId) return `/chat/thread?chatId=${encodeURIComponent(chatId)}`;
    return '/chat';
  }

  if (userId && type && PROFILE_NOTIFICATION_TYPES.has(type)) {
    return `/profile/${userId}`;
  }
  if (postId) {
    return contentRoute(postId, str(data.postType), str(data.postOwnerId), {
      openComments: type === 'comment',
    });
  }
  if (userId) return `/profile/${userId}`;
  // Last resort: notifications list, never home
  return type ? '/notifications' : null;
}

function RootLayoutInner() {
  const [fontsLoaded, fontError] = useFonts({
    ...Ionicons.font,
  });

  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [showSessionBanner, setShowSessionBanner] = useState(true);
  const [isInitializing, setIsInitializing] = useState(true);
  const router = useRouter();
  const { showWarning, showSuccess } = useAlert();
  const pathname = usePathname();
  const segments = useSegments();
  const previousPathnameRef = useRef<string | null>(null);
  const pendingDeepLinkRef = useRef<string | null>(null);
  // True once the signed-in startup redirect has run. Until then, a push from a
  // deep link or notification tap would be overwritten by the replace to home,
  // so targets are queued in pendingDeepLinkRef for that redirect to use instead.
  const startupNavDoneRef = useRef(false);
  const handledNotificationIdsRef = useRef<Set<string>>(new Set());
  /** Dedupe Linking.useURL + url listener delivering the same Universal Link twice. */
  const lastHandledDeepLinkRef = useRef<{ url: string; at: number } | null>(null);
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const isShortLinkPath = (path: string) => {
    const bare = path.split('?')[0];
    return bare === '/s' || bare.startsWith('/s/');
  };

  const openOrQueueRoute = useCallback((target: string) => {
    const current = pathnameRef.current || '';
    // Expo Router already opens Universal Links on app/s/[code]. Pushing again
    // stacks a second "Opening…" screen that Back returns to.
    if (isShortLinkPath(target) && isShortLinkPath(current)) {
      logger.debug('[DeepLinking] Already on short-link route, skip duplicate push', {
        current,
        target,
      });
      return;
    }
    const shortCode = shortCodeFromPath(target);
    if (shortCode && startupNavDoneRef.current) {
      // Expo Router opens the Universal Link on its own. Give it a moment, and only step in
      // if it did not — otherwise two resolver screens fight over the back stack (endless
      // "Opening…" loop).
      setTimeout(() => {
        if (wasShortLinkOpenedRecently(shortCode)) return;
        if (isShortLinkPath(pathnameRef.current || '')) return;
        router.push(target as any);
      }, 700);
      return;
    }
    if (startupNavDoneRef.current) {
      router.push(target as any);
    } else {
      pendingDeepLinkRef.current = target;
    }
  }, [router]);
  const insets = useSafeAreaInsets();
  const topInset = Platform.OS === 'web' ? 0 : insets.top;

  // Apply web optimizations
  useWebOptimizations();

  // Configure audio session once at app start
  // This ensures proper audio behavior across all platforms
  useEffect(() => {
    const configureAudioSession = async () => {
      try {
        await setAudioModeSafe({
          playsInSilentModeIOS: true,        // Play audio in silent mode on iOS
          staysActiveInBackground: false,    // Stop audio when app goes to background
          shouldDuckAndroid: true,           // Duck audio for notifications on Android
          allowsRecordingIOS: false,         // Don't allow recording
        });
        logger.debug('[RootLayout] Audio session configured successfully');
      } catch (error) {
        logger.error('[RootLayout] Failed to configure audio session:', error);
      }
    };

    configureAudioSession();
  }, []);

  // Hide Expo Dev Client floating Tools (gear) button — it sits above RN Modals
  // (Likes sheet, etc.) and looks like a product bug. Dev menu still opens via
  // shake / three-finger long-press / terminal `m`.
  useEffect(() => {
    if (!__DEV__ || Platform.OS === 'web') return;
    let cancelled = false;
    (async () => {
      try {
        const DevClient = await import('expo-dev-client');
        if (cancelled) return;
        DevClient.setToolsButtonVisible?.(false);
      } catch {
        // Expo Go / builds without the API — ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Use default Expo splash screen (no longer hiding immediately for Lottie)
  // The native splash screen will show until app is ready
  useEffect(() => {
    // expo-image manages its own memory + disk cache lifecycle, so no manual
    // populate/cleanup is needed at startup.
  }, []);

  // Robust network connectivity tracking using @react-native-community/netinfo.
  // Triggers global offline warnings and automatic dismiss on reconnect.
  const wasConnectedRef = useRef<boolean | null>(null);
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      const isConnected = !!state.isConnected;
      setIsOffline(!isConnected);

      // Warning when transitioning from online to offline
      if (!isConnected && (wasConnectedRef.current === null || wasConnectedRef.current === true)) {
        showWarning('Offline Mode', 'You are offline. Some features may not work.');
      } 
      // Success when transitioning from offline to online
      else if (isConnected && wasConnectedRef.current === false) {
        showSuccess('Back Online', 'Your internet connection has been restored.');
      }
      wasConnectedRef.current = isConnected;
    });

    return () => unsubscribe();
  }, [showWarning, showSuccess]);
  
  const handleDeepLink = (url: string) => {
    try {
      if (!url || typeof url !== 'string') return;

      // Guard empty custom-scheme URLs that previously crashed production
      // (e.g. broken taatom:/// handoff → Unmatched Route).
      const trimmed = url.trim();
      if (
        trimmed === 'taatom://' ||
        trimmed === 'taatom:///' ||
        /^taatom:\/{0,3}$/.test(trimmed)
      ) {
        logger.warn('[DeepLinking] Ignoring empty custom-scheme URL:', trimmed);
        return;
      }

      const parsed = Linking.parse(trimmed);
      let targetPath = parsed.path || '';

      // For custom scheme (taatom://), if hostname is present (e.g. 'post', 'navigate', 'connect'),
      // prepend it to the targetPath as Linking.parse treats the first path segment as the hostname.
      // Also handles legacy taatom:///post/id (empty hostname, path already /post/id).
      if (parsed.scheme === 'taatom' && parsed.hostname && parsed.hostname !== '') {
        // Ignore web hosts mistakenly attached to custom scheme
        if (parsed.hostname === 'taatom.com' || parsed.hostname === 'www.taatom.com') {
          // path already holds /s/... or /post/...
        } else {
          targetPath = parsed.hostname + (targetPath ? '/' + targetPath.replace(/^\//, '') : '');
        }
      }

      // HTTPS Universal / App Links: use pathname from the URL directly
      if (
        (parsed.scheme === 'https' || parsed.scheme === 'http') &&
        (!targetPath || targetPath === '/')
      ) {
        try {
          const u = new URL(trimmed);
          targetPath = u.pathname || '';
        } catch {
          /* keep parsed.path */
        }
      }

      if (!targetPath || targetPath === '/') {
        logger.warn('[DeepLinking] No usable path in URL:', trimmed);
        return;
      }

      if (!targetPath.startsWith('/')) {
        targetPath = '/' + targetPath;
      }

      // Normalize known web aliases → in-app routes
      if (targetPath.startsWith('/trip/')) {
        targetPath = `/post/${targetPath.slice('/trip/'.length)}`;
      } else if (targetPath.startsWith('/journeys/')) {
        const id = targetPath.slice('/journeys/'.length).split(/[/?#]/)[0];
        targetPath = `/navigate/detail?journeyId=${id}`;
      } else if (targetPath.startsWith('/journey/')) {
        const id = targetPath.slice('/journey/'.length).split(/[/?#]/)[0];
        targetPath = `/navigate/detail?journeyId=${id}`;
      } else if (
        targetPath === '/shorts' ||
        targetPath.startsWith('/shorts?') ||
        targetPath.startsWith('/shorts/')
      ) {
        // Custom-scheme / web alias → main Shorts tab (keeps bottom nav + vertical scroll)
        const q = targetPath.includes('?') ? targetPath.slice(targetPath.indexOf('?')) : '';
        targetPath = `/(tabs)/shorts${q}`;
      }

      // Reconstruct query parameters (unless already present, e.g. journey rewrite)
      if (
        !targetPath.includes('?') &&
        parsed.queryParams &&
        Object.keys(parsed.queryParams).length > 0
      ) {
        const queryString = Object.entries(parsed.queryParams)
          .map(([key, val]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(val))}`)
          .join('&');
        targetPath = `${targetPath}?${queryString}`;
      }

      // Drop exact duplicate deliveries (cold-boot useURL + foreground listener).
      const now = Date.now();
      const last = lastHandledDeepLinkRef.current;
      if (last && last.url === trimmed && now - last.at < 2500) {
        logger.debug('[DeepLinking] Ignoring duplicate deep link:', trimmed);
        return;
      }
      lastHandledDeepLinkRef.current = { url: trimmed, at: now };

      // /s/:code is handled by app/s/[code].tsx (resolves via API)
      logger.debug('[DeepLinking] Parsed deep link target:', targetPath);
      openOrQueueRoute(targetPath);
    } catch (err) {
      logger.error('[DeepLinking] Error handling deep link:', err);
    }
  };

  // Listen for initial deep link (cold boot)
  const initialUrl = Linking.useURL();
  useEffect(() => {
    if (initialUrl) {
      logger.debug('[DeepLinking] Cold-boot deep link received:', initialUrl);
      handleDeepLink(initialUrl);
    }
  }, [initialUrl]);

  // Listen for deep links when app is backgrounded/active
  useEffect(() => {
    const subscription = Linking.addEventListener('url', (event) => {
      logger.debug('[DeepLinking] Foreground deep link received:', event.url);
      handleDeepLink(event.url);
    });
    return () => subscription.remove();
  }, [isAuthenticated]);

  // Stop all audio when navigating away from tabs (home/shorts) to other routes
  // Use a flag to prevent multiple rapid calls and conflicts with tabs layout
  const isStoppingAudioRef = useRef(false);
  
  useEffect(() => {
    // Skip on initial mount
    if (previousPathnameRef.current === null) {
      previousPathnameRef.current = pathname;
      return;
    }

    const previousPath = previousPathnameRef.current;
    
    // Prevent infinite loops - only process if pathname actually changed
    if (previousPath === pathname) {
      return;
    }

    // Prevent rapid-fire calls
    if (isStoppingAudioRef.current) {
      return;
    }

    previousPathnameRef.current = pathname;

    // Only handle navigation OUT of tabs (not tab-to-tab navigation)
    // Be more specific to avoid false matches
    const isCurrentTab = pathname === '/(tabs)/home' || pathname === '/(tabs)/shorts' || pathname === '/(tabs)/post' || pathname === '/(tabs)/locale' || pathname === '/(tabs)/connect' || pathname === '/(tabs)/profile' ||
                        pathname?.startsWith('/(tabs)/') || pathname?.endsWith('/home') || pathname?.endsWith('/shorts') || pathname?.endsWith('/post') || pathname?.endsWith('/locale') || pathname === '/connect' || pathname?.endsWith('/profile');
    const wasTab = previousPath === '/(tabs)/home' || previousPath === '/(tabs)/shorts' || previousPath === '/(tabs)/post' || previousPath === '/(tabs)/locale' || previousPath === '/(tabs)/connect' || previousPath === '/(tabs)/profile' ||
                   previousPath?.startsWith('/(tabs)/') || previousPath?.endsWith('/home') || previousPath?.endsWith('/shorts') || previousPath?.endsWith('/post') || previousPath?.endsWith('/locale') || previousPath === '/connect' || previousPath?.endsWith('/profile');
    
    // Only handle navigation from tabs to non-tabs (not tab-to-tab)
    if (wasTab && !isCurrentTab) {
      const wasHomeOrShorts = previousPath === '/(tabs)/home' || previousPath === '/(tabs)/shorts' || 
                             previousPath?.endsWith('/home') || previousPath?.endsWith('/shorts');
      
      // If leaving home or shorts tab to go outside tabs, stop all audio
      if (wasHomeOrShorts) {
        isStoppingAudioRef.current = true;
        logger.debug('[RootLayout] Stopping all audio - navigating away from home/shorts to:', pathname);
        audioManager.stopAll()
          .catch((error) => {
            logger.error('[RootLayout] Error stopping audio:', error);
          })
          .finally(() => {
            // Reset flag after a short delay to allow for navigation
            setTimeout(() => {
              isStoppingAudioRef.current = false;
            }, 100);
          });
      }
    }
  }, [pathname]);

  // Load Poppins font for web (elegant font for auth pages)
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      // Check if Poppins font is already loaded
      const existingLink = document.querySelector('link[href*="fonts.googleapis.com"]');
      if (!existingLink) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&display=swap';
        document.head.appendChild(link);
        logger.debug('Poppins font loaded for web');
      }
    }
  }, []);

  // Global Audio Mode Setup (MANDATORY for iOS streaming)
  // Optimized for Shorts: allows Video + Audio.Sound to play together
  useEffect(() => {
    setAudioModeSafe({
      allowsRecordingIOS: false,
      playsInSilentModeIOS: true,   // 🔴 REQUIRED for iOS
      staysActiveInBackground: false,  // Audio stops when app backgrounded
      shouldDuckAndroid: true,  // Android audio ducks for notifications
      playThroughEarpieceAndroid: false,
      // 🔴 Allow Audio.Sound (song) to play alongside Video component in Shorts.
      // Without this, muted Video holds the audio session and Audio.Sound is silenced.
      interruptionModeIOS: 0, // MIX_WITH_OTHERS = 0
      interruptionModeAndroid: 1, // DO_NOT_MIX = 1 (default; Android handles mixing via Video's audioFocus)
    }).catch(err => logger.error('Error setting audio mode:', err));
  }, []);

  useEffect(() => {
    let unsubFeed: (() => void) | null = null;
    let unsubProfile: (() => void) | null = null;
    let isMounted = true;
    async function setupSocket() {
      if (isAuthenticated) {
        // CRITICAL: Always disconnect first to ensure fresh connection with correct URL
        // This prevents reusing cached connections with wrong IP
        await socketService.disconnect();
        await socketService.connect();
        // Subscribe to invalidate events for cache invalidation
        // These handlers will trigger refetch when backend signals data changes
        // Note: Currently these are placeholders. When a global state management system
        // (e.g., React Query, Zustand, or Context API) is implemented, these handlers
        // should trigger cache invalidation and refetch operations.
        const feedHandler = () => {
          logger.debug('Feed invalidation event received - notifying listeners');
          const { savedEvents } = require('../utils/savedEvents');
          savedEvents.emitFeedInvalidate();
        };
        const profileHandler = (userId: string) => {
          // Future: Trigger profile refetch for specific userId via global state management
          // Example: queryClient.invalidateQueries(['profile', userId]) or profileContext.refetch(userId)
          logger.debug(`Profile invalidation event received for user ${userId} - refetch will be implemented with state management`);
        };
        await socketService.subscribe('invalidate:feed', feedHandler);
        await socketService.subscribe('invalidate:profile', profileHandler);
        unsubFeed = () => socketService.unsubscribe('invalidate:feed', feedHandler);
        unsubProfile = () => socketService.unsubscribe('invalidate:profile', profileHandler);
      }
    }
    setupSocket();
    
    // For web: Reconnect on page visibility change to ensure correct URL
    let visibilityHandler: (() => void) | null = null;
    if (typeof document !== 'undefined') {
      visibilityHandler = () => {
        if (document.visibilityState === 'visible' && isAuthenticated) {
          // Page became visible - reconnect to ensure correct URL
          setupSocket();
        }
      };
      document.addEventListener('visibilitychange', visibilityHandler);
    }
    
    return () => {
      if (unsubFeed) unsubFeed();
      if (unsubProfile) unsubProfile();
      socketService.disconnect();
      if (visibilityHandler && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', visibilityHandler);
      }
      isMounted = false;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    const initialize = async () => {
      try {
        // Keep launch focused on auth. These services can warm in parallel
        // without holding the splash screen or first route render hostage.
        const backgroundStartup = Promise.all([
          analyticsService.initialize(),
          featureFlagsService.initialize(),
          crashReportingService.initialize(),
          registerServiceWorker(), // Register service worker for offline support (web only)
        ]).catch((error) => {
          logger.warn('[RootLayout] Background startup services failed:', error);
        });

        // Populate image cache from disk so cached R2 images load instantly
        imageCacheManager.populateCacheFromDisk().catch(() => {});
        // Delay cleanup of old files to prevent startup bottleneck
        setTimeout(() => {
          imageCacheManager.cleanupOldFiles(3).catch(() => {});
        }, 15000); // Wait 15 seconds after app startup

        // Defer non-critical validation and diagnostics (run after first paint)
        setTimeout(() => {
          try {
            const { validateEnvironmentVariables } = require('../utils/envValidator');
            const report = validateEnvironmentVariables();
            if (!report.ok) {
              logger.error('Environment validation reported critical issues:', report.errors);
            }
          } catch (envValidationError: any) {
            logger.error('Environment validation failed unexpectedly (non-blocking):', envValidationError?.message);
          }

          runStartupDiagnostics().then((startupReport) => {
            if (!startupReport.ok) {
              crashReportingService.captureMessage('Startup diagnostics reported errors', 'error', {
                screen: 'root_layout',
                action: 'startup_diagnostics',
                details: startupReport.errors.join(' | '),
              });
            }
          }).catch(() => {});

          try {
            const { validateProductionEnvironment } = require('../utils/productionValidator');
            const validationReport = validateProductionEnvironment();
            if (!validationReport.ok) {
              crashReportingService.captureMessage('Production validation errors detected', 'error', {
                screen: 'root_layout',
                action: 'production_validation',
                details: validationReport.errors.join(' | '),
              });
            }
          } catch (validationError: any) {
            logger.warn('Production validation failed unexpectedly (non-blocking):', validationError?.message);
          }
        }, 3000); // Run 3 seconds after startup

        // ATT → AdMob init on native (sequential, during splash). Skipped when ads disabled.
        const isExpoGo = Constants.appOwnership === 'expo';
        if ((Platform.OS === 'ios' || Platform.OS === 'android') && !isExpoGo) {
          try {
            const { isAdsEnabled } = await import('../constants/admob');
            if (isAdsEnabled()) {
              const { ensureAttResolvedBeforeAds } = await import('../services/attPermission');
              const { initializeAds } = await import('../services/admob');
              // Splash → ATT (iOS 14.5+) → AdMob → continue app
              await ensureAttResolvedBeforeAds();
              await initializeAds();
            }
          } catch (adMobError: unknown) {
            const message = adMobError instanceof Error ? adMobError.message : String(adMobError);
            logger.warn('[RootLayout] ATT/Ads init failed (non-blocking):', message);
          }
        }

        // Initialize update service and check for updates
        try {
          const { updateService } = require('../services/updateService');
          // Start automatic update checking (checks every 24 hours)
          updateService.startAutomaticChecking();
          // Also check immediately on app launch
          updateService.checkForUpdatesIfNeeded().catch((error: any) => {
            logger.debug('Update check failed (non-critical):', error);
          });
        } catch (error: any) {
          // Update service might not be available in development - that's okay
          logger.debug('Update service not available (development mode):', error.message);
        }

        // Store binary update prompt (App Store / Play) — separate from OTA
        try {
          const { checkStoreUpdate } = require('../services/storeUpdateService');
          checkStoreUpdate({ force: false }).catch((error: any) => {
            logger.debug('Store update check failed (non-critical):', error);
          });
        } catch (error: any) {
          logger.debug('Store update service not available:', error?.message);
        }

        const user = await initializeAuth();
        backgroundStartup.catch(() => {});
        
        // Set user for analytics and crash reporting
        if (user && user !== 'network-error') {
          analyticsService.setUser(user._id).catch(() => {});
          crashReportingService.setUser(user._id, {
            username: user.username,
            email: user.email,
          });

          // Track user login/retention
          analyticsService.trackRetention('app_open', {
            is_new_user: false,
          }).catch(() => {});
        }
        logger.debug('[RootLayoutInner] initializeAuth returned:', user);
        const lastAuthError = getLastAuthError();
        
        if (user === 'network-error') {
          // Network error - keep user signed in with stored data
          // Try to get user from storage to ensure we have user data
          const storedUser = await getUserFromStorage();
          if (storedUser) {
            // Set user for analytics even on network error
            analyticsService.setUser(storedUser._id).catch(() => {});
            crashReportingService.setUser(storedUser._id, {
              username: storedUser.username,
              email: storedUser.email,
            });
            logger.debug('[RootLayoutInner] Using stored user data due to network error:', storedUser._id);
          }
          setIsAuthenticated(true);
          setIsOffline(true);
          setSessionExpired(false);
          logger.warn('Network error during auth initialization. User kept signed in with stored data.');
        } else if (lastAuthError === 'Session expired. Please sign in again.') {
          // Session expired - user needs to sign in again
          setIsAuthenticated(false);
          setIsOffline(false);
          setSessionExpired(true);
        } else if (user) {
          // Valid user - authenticated
          setIsAuthenticated(true);
          setIsOffline(false);
          setSessionExpired(false);
        } else {
          // No user - not authenticated
          setIsAuthenticated(false);
          setIsOffline(false);
          setSessionExpired(false);
        }
        logger.debug('[RootLayoutInner] isAuthenticated set to:', !!user);
      } catch (error) {
        logger.error('Auth initialization error:', error);
        // Fallback: check if we have stored user data
        try {
          const token = await getCachedAuthToken();
          const userData = await readRawStoredUserData();
          logger.debug('[RootLayoutInner] Fallback', { hasToken: !!token, hasUserData: !!userData });
          
          if (token && userData) {
            // We have both token and user data - keep signed in
            setIsAuthenticated(true);
            setIsOffline(true);
            setSessionExpired(false);
            logger.debug('[RootLayoutInner] Fallback: Keeping user signed in with stored data');
          } else {
            // No stored data - not authenticated
            setIsAuthenticated(false);
            setIsOffline(false);
            setSessionExpired(false);
          }
        } catch (fallbackError) {
          logger.error('Fallback auth check error:', fallbackError);
          setIsAuthenticated(false);
          setIsOffline(false);
          setSessionExpired(false);
        }
      } finally {
        setIsInitializing(false);
      }
    };
    initialize();
  }, []);


  // Hide splash screen once fonts and initial auth states have resolved
  useEffect(() => {
    if (!isInitializing && (fontsLoaded || fontError)) {
      SplashScreen.hideAsync().catch((error) => {
        logger.error('[RootLayout] Error hiding splash screen:', error);
      });
    }
  }, [isInitializing, fontsLoaded, fontError]);

  // Periodic check for auth state changes (detects signout)
  useEffect(() => {
    if (isInitializing || isAuthenticated === null) {
      return;
    }

    // Check auth state periodically to detect signout
    const checkAuthState = async () => {
      try {
        const token = await getCachedAuthToken();
        const userData = await readRawStoredUserData();
        
        // If we think we're authenticated but storage is cleared, user signed out
        if (isAuthenticated && !token && !userData) {
          logger.debug('[RootLayout] Auth state mismatch detected: storage cleared but state is authenticated, updating state');
          setIsAuthenticated(false);
          setSessionExpired(false);
          setIsOffline(false);
          // Navigation will be handled by the navigation useEffect
        }
        // If we think we're not authenticated but storage has data, re-check
        else if (!isAuthenticated && (token || userData)) {
          logger.debug('[RootLayout] Auth state mismatch detected: storage has data but state is not authenticated, re-checking');
          // Re-initialize auth to get current state
          try {
            const user = await initializeAuth();
            if (user && user !== 'network-error') {
              setIsAuthenticated(true);
            }
          } catch (error) {
            logger.debug('[RootLayout] Re-auth check failed:', error);
          }
        }
      } catch (error) {
        logger.debug('[RootLayout] Auth state check error:', error);
      }
    };

    // Check every 15 seconds (reduced from 2s to avoid unnecessary AsyncStorage reads)
    const interval = setInterval(checkAuthState, 15000);
    return () => clearInterval(interval);
  }, [isAuthenticated, isInitializing]);

  // Listen for storage changes to detect signout (web only)
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      // On web, listen for storage events (triggered when storage is cleared in another tab/window)
      const handleStorageChange = async (e: StorageEvent) => {
        if (e.key === 'authToken' && e.newValue === null && isAuthenticated) {
          // Auth token was removed - user signed out
          logger.debug('[RootLayout] Storage change detected: authToken removed, signing out');
          setIsAuthenticated(false);
          setSessionExpired(false);
          setIsOffline(false);
          router.replace('/(auth)/signin');
        }
      };
      
      window.addEventListener('storage', handleStorageChange);
      return () => window.removeEventListener('storage', handleStorageChange);
    }
  }, [isAuthenticated, router]);

  useEffect(() => {
    // Don't navigate during initialization to prevent flash to signin screen
    if (isInitializing || isAuthenticated === null) {
      return;
    }
    
    const checkOnboardingAndNavigate = async () => {
      // Get current route to avoid navigation during hot reload/refresh
      const currentPath = pathname || segments.join('/');
      const normalizedPath = currentPath.toLowerCase();
      const isOnAuthScreen = normalizedPath.includes('(auth)') ||
                             normalizedPath.includes('signin') ||
                             normalizedPath.includes('signup') ||
                             normalizedPath.includes('verifyotp') ||
                             normalizedPath.includes('forgot') ||
                             normalizedPath.includes('reset-password');
      // Password-change auth screens are legitimate destinations for an
      // already-logged-in user (they're navigated to from Settings → Change
      // Password). Without this exception the auth guard below would yank the
      // user back to /(tabs)/home the moment the screen mounted, because
      // (auth) paths aren't in `isOnValidRoute`.
      const isOnPasswordChangeScreen = normalizedPath.includes('forgot') ||
                             normalizedPath.includes('reset-password');
      const isOnHomeScreen = normalizedPath.includes('(tabs)/home') || 
                             normalizedPath === '/(tabs)/home' || 
                             normalizedPath === '/home';
      
      // Public routes that don't require authentication
      const isPublicRoute = segments[0] === 'policies' ||
                          segments[0] === 'support' ||
                          segments[0] === 'help' ||
                          segments[0] === 'privacy' ||
                          segments[0] === 'terms' ||
                          segments[0] === 'copyright' ||
                          normalizedPath.startsWith('/policies') ||
                          normalizedPath.startsWith('/support') ||
                          normalizedPath.startsWith('/help') ||
                          normalizedPath.startsWith('/privacy') ||
                          normalizedPath.startsWith('/terms') ||
                          normalizedPath.startsWith('/copyright');
      
      // Check if we're on any valid authenticated route (not just home)
      // Include all possible route formats and nested routes
      const isOnValidRoute = segments[0] === '(tabs)' ||
                              segments[0] === 'settings' ||
                              segments[0] === 'post' ||
                              segments[0] === 'profile' ||
                              segments[0] === 'chat' ||
                              segments[0] === 'search' ||
                              segments[0] === 'notifications' ||
                              segments[0] === 'followers' ||
                              segments[0] === 'activity' ||
                              segments[0] === 'collections' ||
                              segments[0] === 'hashtag' ||
                              segments[0] === 'user-posts' ||
                              segments[0] === 'user-shorts' ||
                              segments[0] === 'saved-posts' ||
                              segments[0] === 'saved-shorts' ||
                              segments[0] === 'map' ||
                              segments[0] === 'tripscore' ||
                              segments[0] === 'navigate' ||
                              segments[0] === 'journeys' ||
                              segments[0] === 'connect' ||
                              segments[0] === 'onboarding' ||
                              segments[0] === 'policies' ||
                              segments[0] === 'support' ||
                              segments[0] === 'help' ||
                              segments[0] === 'watch' ||
                              segments[0] === 'upload-long-video' ||
                              segments[0] === 'request-video-creator' ||
                              segments[0] === 'creator-monetization' ||
                              segments[0] === 's' ||
                              normalizedPath.startsWith('/s/') ||
                              normalizedPath.startsWith('/post/') ||
                              normalizedPath.startsWith('/profile/') || 
                              normalizedPath.startsWith('/chat') ||
                              normalizedPath.startsWith('/search') ||
                              normalizedPath.startsWith('/notifications') ||
                              normalizedPath.startsWith('/followers') ||
                              normalizedPath.startsWith('/activity') ||
                              normalizedPath.startsWith('/collections') ||
                              normalizedPath.startsWith('/settings') ||
                              normalizedPath.startsWith('/policies') ||
                              normalizedPath.startsWith('/support') ||
                              normalizedPath.startsWith('/help') ||
                              normalizedPath.startsWith('/hashtag/') ||
                              normalizedPath.startsWith('/user-posts/') ||
                              normalizedPath.startsWith('/user-shorts/') ||
                              normalizedPath.startsWith('/saved-posts') ||
                              normalizedPath.startsWith('/saved-shorts') ||
                              normalizedPath.startsWith('/map') ||
                              normalizedPath.startsWith('/tripscore') ||
                              normalizedPath.startsWith('/connect') ||
                              normalizedPath.startsWith('/onboarding') ||
                              normalizedPath.startsWith('/watch') ||
                              normalizedPath.startsWith('/upload-long-video') ||
                              normalizedPath.startsWith('/request-video-creator') ||
                              normalizedPath.startsWith('/creator-monetization');
      
      // Double-check storage before trusting isAuthenticated state
      // This ensures we detect signout even if state hasn't updated yet
      const token = await getCachedAuthToken();
      const userData = await readRawStoredUserData();
      const hasAuthData = !!(token || userData);
      
      // If state says authenticated but storage is cleared, user signed out
      if (isAuthenticated && !hasAuthData) {
        logger.debug('[Navigation] Storage cleared but state says authenticated - user signed out, updating state');
        setIsAuthenticated(false);
        setSessionExpired(false);
        setIsOffline(false);
        // Will navigate to signin in the else block below
        return;
      }

      // Login writes token/userData and replaces to Home, but root auth state
      // can still be false until the next periodic check. Rehydrate immediately
      // so a Profile recovery is not treated as a signed-out session.
      if (isAuthenticated === false && hasAuthData && !sessionExpired) {
        try {
          const restored = await initializeAuth();
          if (restored && restored !== 'network-error') {
            setIsAuthenticated(true);
            setIsOffline(false);
            return;
          }
          if (restored === 'network-error') {
            setIsAuthenticated(true);
            setIsOffline(true);
            return;
          }
        } catch (restoreError) {
          logger.debug('[Navigation] Failed to rehydrate auth after login:', restoreError);
        }
      }
      
      if (isAuthenticated && hasAuthData) {
        let user = await getUserFromStorage();
        if (!user) {
          const recovered = await getCurrentUser();
          if (recovered && recovered !== 'network-error') {
            user = recovered;
          }
        }
        let profileVersion =
          typeof user?.profileOnboardingVersion === 'number' ? user.profileOnboardingVersion : 0;

        if (profileVersion < PROFILE_ONBOARDING_VERSION) {
          const fresh = await getCurrentUser();
          if (fresh && fresh !== 'network-error') {
            user = fresh;
            profileVersion =
              typeof fresh.profileOnboardingVersion === 'number' ? fresh.profileOnboardingVersion : 0;
          }
        }

        const needsProfileOnboarding = profileVersion < PROFILE_ONBOARDING_VERSION;
        const onOnboardingRoute = segments[0] === 'onboarding';

        if (needsProfileOnboarding && !onOnboardingRoute && !isOnAuthScreen) {
          logger.debug('[Navigation] Profile onboarding required', { profileVersion });
          pendingDeepLinkRef.current = null;
          startupNavDoneRef.current = true;
          router.replace('/onboarding/welcome');
          return;
        }

        // If already on a valid authenticated route, don't navigate (prevents flash during refresh)
        if (isOnValidRoute && !isOnAuthScreen) {
          logger.debug('[Navigation] Already on valid route, skipping navigation', { currentPath, segments });
          startupNavDoneRef.current = true;
          if (pendingDeepLinkRef.current) {
            const target = pendingDeepLinkRef.current;
            pendingDeepLinkRef.current = null;
            // Universal Link already landed on /s/:code — never stack another Opening screen.
            if (
              isShortLinkPath(target) &&
              (isShortLinkPath(currentPath) || segments[0] === 's')
            ) {
              logger.debug('[Navigation] Short link already open, skip pending push', {
                currentPath,
                target,
              });
            } else {
              router.push(target as any);
            }
          }
          return;
        }
        // Allow logged-in users to stay on the password-change flow
        // (Settings → Change Password routes them to /(auth)/forgot).
        if (isOnPasswordChangeScreen) {
          logger.debug('[Navigation] On password-change screen, skipping redirect to home');
          startupNavDoneRef.current = true;
          return;
        }

        // Check if onboarding is completed
        // For existing users, if flag is missing, set it automatically (they signed up before onboarding)
        const onboardingCompleted = await AsyncStorage.getItem('onboarding_completed');
        if (!onboardingCompleted) {
          // Set flag for existing users to prevent showing onboarding
          await AsyncStorage.setItem('onboarding_completed', 'true');
          logger.debug('[Navigation] Onboarding flag missing for existing user, setting flag and continuing');
        }

        // Only navigate to home if we're not already on a valid route
        if (!isOnValidRoute) {
          startupNavDoneRef.current = true;
          if (pendingDeepLinkRef.current) {
            const target = pendingDeepLinkRef.current;
            pendingDeepLinkRef.current = null;
            logger.debug('[Navigation] User authenticated, redirecting to pending deep link:', target);
            // Home goes underneath so Back from the opened screen doesn't exit the app.
            router.replace('/(tabs)/home');
            // Short links resolve on /s/:code then replace themselves — still push once.
            router.push(target as any);
          } else {
            logger.debug('[Navigation] User authenticated, navigating to home', { currentPath, segments, isOnValidRoute });
            router.replace('/(tabs)/home');
          }
        }
      } else if (isAuthenticated === false && !sessionExpired) {
        startupNavDoneRef.current = false;
        // If already on auth screen, don't navigate (prevents flash during refresh)
        if (isOnAuthScreen) {
          logger.debug('[Navigation] Already on auth screen, skipping navigation');
          return;
        }
        
        // Allow public routes without authentication
        if (isPublicRoute) {
          logger.debug('[Navigation] On public route, allowing access without authentication', { currentPath, segments });
          return;
        }
        
        // Only navigate to auth if we're definitely not authenticated and not due to session expiry
        // Double-check we have no stored auth data before navigating to signin
        // (token and userData already checked above, but check again for clarity)
        if (!hasAuthData) {
          logger.debug('[Navigation] User not authenticated, navigating to auth');
          // Use replace to prevent back navigation to authenticated routes
          // Force navigation even if on a valid route (user signed out)
          if (isOnValidRoute) {
            logger.debug('[Navigation] User signed out from authenticated route, forcing navigation to signin');
          }
          router.replace('/(auth)/signin');
        } else {
          // We have stored data but auth check failed - might be network issue
          // Don't navigate to signin, let the user stay on current screen
          logger.debug('[Navigation] Auth check failed but stored data exists, not navigating to signin');
        }
      } else if (sessionExpired) {
        startupNavDoneRef.current = false;
        // Session expired - navigate to signin
        if (!isOnAuthScreen) {
          logger.debug('[Navigation] Session expired, navigating to signin');
          router.replace('/(auth)/signin');
        }
      }
    };
    
    checkOnboardingAndNavigate();
  }, [isAuthenticated, sessionExpired, isInitializing, router, pathname, segments]);

  useEffect(() => {
    // Skip push notifications on web
    if (Platform.OS === 'web') return;

    async function registerPushToken() {
      const user = await getUserFromStorage();
      if (!user?._id) return;

      try {
        // 1. Primary Expo Push Registration (Works on both Android & iOS)
        const token = await registerForPushNotificationsAsync();
        if (token) {
          await saveExpoPushToken(token);
          if (process.env.NODE_ENV === 'development') {
            logger.debug('✅ Expo push token registered:', token.substring(0, 25) + '...');
          }
        }

        // 2. Secondary FCM Registration (Android native fallback)
        if (Platform.OS === 'android') {
          try {
            await fcmService.initialize();
            const fcmToken = await fcmService.getToken();
            if (fcmToken && fcmToken !== token) {
              await updateFCMPushToken(user._id, fcmToken);
              if (process.env.NODE_ENV === 'development') {
                logger.debug('✅ FCM token registered:', fcmToken.substring(0, 25) + '...');
              }
            }
            fcmService.setupNotificationOpenedHandler((data: any) => {
              if (process.env.NODE_ENV === 'development') {
                logger.debug('FCM Notification opened with data:', data);
              }
              const target = notificationTargetPath(data);
              if (target) openOrQueueRoute(target);
            });
          } catch (fcmErr) {
            logger.warn('FCM fallback initialization skipped:', fcmErr);
          }
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        if (process.env.NODE_ENV === 'development') {
          logger.debug('Push token registration skipped or failed:', msg);
        }
        if (typeof msg === 'string' && (msg.includes('Native module') || msg.includes('not found'))) {
          logger.warn('Push native module not available. Use a development build for full support.');
        }
      }
    }

    if (isAuthenticated) {
      registerPushToken();
    }
  }, [isAuthenticated]);

  const handleNotificationResponse = useCallback((response: Notifications.NotificationResponse) => {
    try {
      // The cold-start lookup and the live listener can both report the same tap.
      const tapId = `${response.notification.request.identifier}:${response.actionIdentifier}`;
      if (handledNotificationIdsRef.current.has(tapId)) return;
      handledNotificationIdsRef.current.add(tapId);

      const data = response.notification.request.content?.data as Record<string, unknown> | undefined;
      logger.debug('Push notification response received:', data);
      const target = notificationTargetPath(data);
      if (!target) return;
      logger.debug('Routing notification tap to:', target);
      openOrQueueRoute(target);
    } catch (err) {
      logger.error('Error handling notification response:', err);
    }
  }, [openOrQueueRoute]);

  // When user taps a push notification: navigate to screen, path, url, or post details (both iOS & Android)
  useEffect(() => {
    if (Platform.OS === 'web') return;

    const subscription = Notifications.addNotificationResponseReceivedListener(handleNotificationResponse);

    Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) {
        handleNotificationResponse(response);
      }
    }).catch(err => {
      logger.error('Error getting last notification response:', err);
    });

    return () => subscription.remove();
  }, [handleNotificationResponse]);

  // Handle app state changes to maintain authentication (mobile only)
  useEffect(() => {
    // Skip AppState listener on web - it's not needed and can cause issues
    if (Platform.OS === 'web') return;
    
    const handleAppStateChange = async (nextAppState: string) => {
      if (nextAppState === 'active' && isAuthenticated) {
        // App came to foreground, refresh auth state
        try {
          if (process.env.NODE_ENV === 'development') {
            logger.debug('[AppState] App became active, refreshing auth state');
          }
          const user = await refreshAuthState();
          if (!user) {
            if (process.env.NODE_ENV === 'development') {
              logger.debug('[AppState] No valid user found, signing out');
            }
            setIsAuthenticated(false);
            setSessionExpired(true);
          } else {
            if (process.env.NODE_ENV === 'development') {
              logger.debug('[AppState] Auth state refreshed successfully');
            }
          }
        } catch (error) {
          if (process.env.NODE_ENV === 'development') {
            logger.error('[AppState] Error refreshing auth state:', error);
          }
        }
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription?.remove();
  }, [isAuthenticated]);

  // Periodic auth state check (only for mobile, web uses cookies)
  useEffect(() => {
    if (!isAuthenticated || Platform.OS === 'web') return;

    const interval = setInterval(async () => {
      try {
        const token = await getCachedAuthToken();
        const userData = await readRawStoredUserData();
        
        if (!token || !userData) {
          if (process.env.NODE_ENV === 'development') {
            logger.debug('[PeriodicCheck] Auth data missing, signing out');
          }
          setIsAuthenticated(false);
          setSessionExpired(true);
        }
      } catch (error) {
        if (process.env.NODE_ENV === 'development') {
          logger.error('[PeriodicCheck] Error:', error);
        }
      }
    }, 30000); // Check every 30 seconds

    return () => clearInterval(interval);
  }, [isAuthenticated]);

  const { theme } = useTheme();
  
  // Debug: Log authentication state changes (only in development)
  useEffect(() => {
    if (process.env.NODE_ENV === 'development') {
      logger.debug('[AuthState] Authentication state changed:', {
        isAuthenticated,
        isOffline,
        sessionExpired
      });
    }
  }, [isAuthenticated, isOffline, sessionExpired]);

  if (isAuthenticated === null || isInitializing || (!fontsLoaded && !fontError)) {
    return <LottieSplashScreen visible={true} />;
  }

  return (
    <ResponsiveContainer maxWidth={Platform.OS === 'web' ? 600 : undefined}>
      {isOffline && (
        <View
          style={[
            styles.offlineBanner,
            { paddingTop: Math.max(10, topInset) },
          ]}
          accessibilityRole="alert"
          accessibilityLabel="You are offline. Some features may not work."
        >
          <Text style={styles.offlineBannerText} numberOfLines={2}>
            You are offline. Some features may not work.
          </Text>
          <TouchableOpacity
            onPress={async () => {
              const state = await NetInfo.refresh();
              const isConnected = !!state.isConnected;
              setIsOffline(!isConnected);
              if (isConnected) {
                showSuccess('Back Online', 'Your internet connection has been restored.');
              } else {
                showWarning('Still Offline', 'Please check your internet connection.');
              }
            }}
            style={styles.offlineRetryButton}
            accessibilityRole="button"
            accessibilityLabel="Retry connection"
          >
            <Text style={styles.offlineRetryButtonText}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}
      {sessionExpired && showSessionBanner && (
        <View style={[styles.sessionExpiredBanner, { paddingTop: Math.max(10, topInset) }]} accessibilityRole="alert" accessibilityLabel="Session expired. Please sign in again.">
          <Text style={styles.sessionExpiredText} numberOfLines={1}>Session expired. Please sign in again.</Text>
          <TouchableOpacity
            onPress={() => setShowSessionBanner(false)}
            style={styles.sessionExpiredDismiss}
            accessibilityRole="button"
            accessibilityLabel="Dismiss session expired banner"
          >
            <Text style={styles.sessionExpiredDismissText}>✕</Text>
          </TouchableOpacity>
        </View>
      )}



      <Suspense
        fallback={<LottieSplashScreen visible={true} />}
      >
        <Stack id={undefined}
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: theme.colors.background },
            gestureEnabled: true,
            gestureDirection: 'horizontal',
          }}
        >
          {/* Public routes - accessible without authentication */}
          {/* Note: support, policies, privacy, terms, copyright are handled by file-based routing */}
          {/* They have _layout.tsx files or redirect files that Expo Router handles automatically */}
          <Stack.Screen name="help" options={{ presentation: 'card' }} />
          
          {/* Auth routes - always defined, access controlled by navigation guard */}
          <Stack.Screen name="(auth)" />
          
          {/* Authenticated routes - always defined, access controlled by navigation guard */}
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="navigate" options={{ presentation: 'card' }} />
          <Stack.Screen name="tripscore" options={{ presentation: 'card' }} />
          {/* Dynamic routes - use pattern matching */}
          <Stack.Screen name="post/[id]" options={{ presentation: 'card', gestureEnabled: true, gestureDirection: 'horizontal' }} />
          <Stack.Screen name="s/[code]" options={{ presentation: 'card', headerShown: false, gestureEnabled: true }} />
          <Stack.Screen name="profile/[id]" options={{ presentation: 'card', gestureEnabled: true, gestureDirection: 'horizontal' }} />
          {/* Direct routes */}
          <Stack.Screen name="search" options={{ presentation: 'card' }} />
          <Stack.Screen name="followers" options={{ presentation: 'card' }} />
          <Stack.Screen name="notifications" options={{ presentation: 'card' }} />
          {/* Nested routes with index files */}
          <Stack.Screen name="activity/index" options={{ presentation: 'card' }} />
          <Stack.Screen name="chat" options={{ headerShown: false }} />
          <Stack.Screen name="saved-posts/index" options={{ presentation: 'card' }} />
          <Stack.Screen name="saved-shorts/index" options={{ presentation: 'card' }} />
          {/* Collections routes */}
          <Stack.Screen name="collections/index" options={{ presentation: 'card' }} />
          <Stack.Screen name="collections/[id]" options={{ presentation: 'card', gestureEnabled: true, gestureDirection: 'horizontal' }} />
          <Stack.Screen name="collections/create" options={{ presentation: 'card' }} />
          {/* Settings routes */}
          <Stack.Screen name="settings" options={{ presentation: 'card' }} />
          {/* Hashtag dynamic route */}
          <Stack.Screen name="hashtag/[hashtag]" options={{ presentation: 'card', gestureEnabled: true, gestureDirection: 'horizontal' }} />
          {/* User posts dynamic route */}
          <Stack.Screen name="user-posts/[userId]" options={{ presentation: 'card', gestureEnabled: true, gestureDirection: 'horizontal' }} />
          {/* User shorts dynamic route */}
          <Stack.Screen name="user-shorts/[userId]" options={{ presentation: 'card', gestureEnabled: true, gestureDirection: 'horizontal' }} />
          {/* Journeys list */}
          <Stack.Screen name="journeys" options={{ presentation: 'card' }} />
          {/* Connect pages */}
          <Stack.Screen name="connect" options={{ presentation: 'card' }} />
          {/* Map routes */}
          <Stack.Screen name="map/current-location" options={{ presentation: 'card', gestureEnabled: true, gestureDirection: 'horizontal' }} />
          {/* Creator long videos */}
          <Stack.Screen name="watch/[id]" options={{ presentation: 'card', gestureEnabled: true, gestureDirection: 'horizontal' }} />
          <Stack.Screen name="upload-long-video" options={{ presentation: 'modal', gestureEnabled: true }} />
          <Stack.Screen name="request-video-creator" options={{ presentation: 'modal', gestureEnabled: true }} />
          <Stack.Screen name="creator-monetization" options={{ presentation: 'card', gestureEnabled: true }} />
        </Stack>
      </Suspense>
    </ResponsiveContainer>
  );
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

export default Sentry.wrap(function RootLayout() {
  return (
    <ErrorBoundary level="global" showDetails={process.env.NODE_ENV === 'development'}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <SettingsProvider>
              <AlertProvider>
                <ScrollProvider>
                  {/* JourneyProvider must wrap RootLayoutInner so it (and
                      every other screen) reads the SAME journey instance —
                      one GPS watcher, one batch-send timer for the whole
                      app tree. */}
                  <JourneyProvider>
                    <SubscriptionProvider>
                      <View style={styles.rootContainer}>
                        <WebSeo />
                        <RootLayoutInner />
                        <BackgroundLocationDisclosureHost />
                        <BrandCampaignHost />
                        <StoreReviewHost />
                      </View>
                    </SubscriptionProvider>
                  </JourneyProvider>
                </ScrollProvider>
              </AlertProvider>
            </SettingsProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
});

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
    width: '100%',
    ...(Platform.OS === 'web' && {
      alignItems: 'center',
      backgroundColor: '#000', // Dark background for web
    }),
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    // backgroundColor is set dynamically from theme
  },
  // Offline banner: below status bar, clear alignment like real-time apps
  offlineBanner: {
    backgroundColor: '#ffb300',
    paddingHorizontal: 16,
    paddingBottom: 12,
    zIndex: 100,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  offlineBannerText: {
    color: '#222',
    fontWeight: '600',
    fontSize: 14,
    flex: 1,
    marginRight: 12,
  },
  offlineRetryButton: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    backgroundColor: '#222',
    borderRadius: 8,
    minWidth: 72,
    alignItems: 'center',
  },
  offlineRetryButtonText: {
    color: '#ffb300',
    fontWeight: '600',
    fontSize: 14,
  },
  sessionExpiredBanner: {
    backgroundColor: '#ff5252',
    paddingHorizontal: 16,
    paddingBottom: 12,
    zIndex: 101,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sessionExpiredText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 14,
    flex: 1,
    marginRight: 12,
  },
  sessionExpiredDismiss: {
    padding: 8,
  },
  sessionExpiredDismissText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 16,
  },
});
