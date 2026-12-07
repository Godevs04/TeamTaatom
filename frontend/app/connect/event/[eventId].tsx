import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Image,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../../../context/ThemeContext';
import CommunityHub from '../../../components/connect/CommunityHub';
import { getCommunityEvent, type CommunityEvent } from '../../../services/community';
import { connectPagePath } from '../../../utils/connectRoutes';
import { optimizeMediaUrl } from '../../../utils/optimizeMediaUrl';

/**
 * Standalone event screen — opened from Connect Event feed and Entries CTAs.
 * Shows that event’s entries/ops alone (not nested in the community Events list).
 */
export default function ConnectEventScreen() {
  const { theme, isDark } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    eventId?: string | string[];
    pageId?: string | string[];
    image?: string | string[];
  }>();
  const eventId = String(Array.isArray(params.eventId) ? params.eventId[0] : params.eventId || '');
  const pageIdParam = String(Array.isArray(params.pageId) ? params.pageId[0] : params.pageId || '');
  const imageParam = String(Array.isArray(params.image) ? params.image[0] : params.image || '');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [event, setEvent] = useState<CommunityEvent | null>(null);

  const load = useCallback(async () => {
    if (!eventId) {
      setError('Event not found');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await getCommunityEvent(eventId);
      setEvent(res?.event || null);
      if (!res?.event) setError('Event not found');
    } catch (e: any) {
      setError(typeof e?.message === 'string' ? e.message : 'Failed to load event');
      setEvent(null);
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    void load();
  }, [load]);

  const pageId = pageIdParam || String(event?.connectPageId || event?.page?._id || '');
  const title = event?.title || 'Event';
  const communityName = event?.page?.name || 'this community';
  const canManage = !!event?.canManage;
  const requiresMembership = !!(event?.requiresMembership && !event?.isCommunityMember);
  // Real community membership (follow/role/owner) — not just already-registered.
  const isMember = !!(
    event?.isCommunityMember ||
    event?.canManage ||
    event?.isRegistered ||
    event?.isWaitlisted ||
    event?.myTeam ||
    event?.joinRequestPending ||
    event?.visibility === 'public'
  );
  const accent = isDark ? '#38BDF8' : '#1C73B4';
  const muted = theme.colors.textSecondary;
  const ink = theme.colors.text;
  // Prefer the event's own cover; fall back to community profile (API or route hint).
  const rawProfile = String(
    event?.coverImage || event?.page?.profileImage || imageParam || ''
  ).trim();
  const profileUri = /^https?:\/\//i.test(rawProfile) ? rawProfile : '';
  const profileInitial = (title || '?').trim().charAt(0).toUpperCase();
  const isPrivateEvent = event?.visibility === 'private';
  const membersOnlyError =
    !!error &&
    /members only|join the community|permission|insufficient/i.test(error);

  const openCommunity = () => {
    if (!pageId) return;
    router.push(connectPagePath(pageId) as never);
  };

  const renderGateCard = ({
    icon,
    eyebrow,
    headline,
    body,
    primaryLabel,
    onPrimary,
    secondaryLabel,
    onSecondary,
  }: {
    icon: keyof typeof Ionicons.glyphMap;
    eyebrow: string;
    headline: string;
    body: string;
    primaryLabel: string;
    onPrimary: () => void;
    secondaryLabel?: string;
    onSecondary?: () => void;
  }) => (
    <View style={styles.gateWrap}>
      <View
        style={[
          styles.gateCard,
          {
            backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#FFFFFF',
            borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)',
          },
        ]}
      >
        <View
          style={[
            styles.gateIcon,
            {
              backgroundColor: isDark ? 'rgba(56,189,248,0.14)' : 'rgba(28,115,180,0.1)',
            },
          ]}
        >
          <Ionicons name={icon} size={28} color={accent} />
        </View>
        <Text style={[styles.gateEyebrow, { color: accent }]}>{eyebrow}</Text>
        <Text style={[styles.gateHeadline, { color: ink }]}>{headline}</Text>
        <Text style={[styles.gateBody, { color: muted }]}>{body}</Text>
        <TouchableOpacity
          activeOpacity={0.88}
          onPress={onPrimary}
          style={styles.gatePrimaryWrap}
        >
          <LinearGradient
            colors={isDark ? ['#14B8A6', '#38BDF8'] : ['#0F766E', '#1C73B4']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.gatePrimary}
          >
            <Ionicons name="people-outline" size={18} color="#fff" />
            <Text style={styles.gatePrimaryText}>{primaryLabel}</Text>
          </LinearGradient>
        </TouchableOpacity>
        {secondaryLabel && onSecondary ? (
          <TouchableOpacity onPress={onSecondary} hitSlop={10} style={{ marginTop: 14 }}>
            <Text style={{ color: accent, fontWeight: '700', fontSize: 14 }}>{secondaryLabel}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <LinearGradient
        colors={
          isDark
            ? ['rgba(56,189,248,0.14)', 'rgba(15,23,42,0)', 'transparent']
            : ['rgba(28,115,180,0.1)', 'rgba(255,255,255,0)', 'transparent']
        }
        locations={[0, 0.55, 1]}
        style={styles.heroWash}
        pointerEvents="none"
      />
      <View style={styles.topBar}>
        <TouchableOpacity
          onPress={() => router.back()}
          hitSlop={10}
          style={[
            styles.iconBtn,
            {
              backgroundColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.88)',
              borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.06)',
            },
          ]}
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={20} color={theme.colors.text} />
        </TouchableOpacity>
        <View
          style={[
            styles.headerAvatar,
            {
              backgroundColor: isDark ? 'rgba(56,189,248,0.18)' : 'rgba(28,115,180,0.12)',
              borderColor: isDark ? 'rgba(255,255,255,0.14)' : 'rgba(15,23,42,0.08)',
            },
          ]}
        >
          {profileUri ? (
            <Image
              source={{ uri: optimizeMediaUrl(profileUri, { width: 120, height: 120 }) }}
              style={styles.headerAvatarImage}
            />
          ) : (
            <Text style={{ color: accent, fontWeight: '800', fontSize: 18 }}>{profileInitial}</Text>
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0, paddingHorizontal: 2 }}>
          <Text style={[styles.eyebrow, { color: accent }]}>EVENT ENTRIES</Text>
          <Text style={[styles.title, { color: theme.colors.text }]} numberOfLines={2}>
            {title}
          </Text>
          {event?.page?.name ? (
            <Text style={[styles.communityHint, { color: theme.colors.textSecondary }]} numberOfLines={1}>
              {event.page.name}
            </Text>
          ) : null}
        </View>
        {pageId ? (
          <TouchableOpacity
            onPress={openCommunity}
            hitSlop={8}
            style={[
              styles.communityChip,
              {
                backgroundColor: isDark ? 'rgba(56,189,248,0.12)' : 'rgba(28,115,180,0.08)',
                borderColor: isDark ? 'rgba(56,189,248,0.28)' : 'rgba(28,115,180,0.18)',
              },
            ]}
          >
            <Ionicons name="people-outline" size={14} color={accent} />
            <Text style={{ color: accent, fontWeight: '700', fontSize: 12 }}>Community</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {loading ? (
        <View style={styles.centered}>
          <ActivityIndicator color={theme.colors.primary} />
        </View>
      ) : requiresMembership || membersOnlyError ? (
        renderGateCard({
          icon: isPrivateEvent ? 'lock-closed-outline' : 'shield-checkmark-outline',
          eyebrow: isPrivateEvent ? 'Invite only' : 'Members only',
          headline: isPrivateEvent
            ? 'This event is private'
            : `Join ${communityName} to continue`,
          body: isPrivateEvent
            ? `Only approved members of ${communityName} can open this event. Request to join the community, then come back to register.`
            : `Event details, registration, and entries unlock after you follow ${communityName}. It only takes a moment.`,
          primaryLabel: pageId
            ? isPrivateEvent
              ? 'Request to join community'
              : 'Open community to join'
            : 'Go back',
          onPrimary: pageId ? openCommunity : () => router.back(),
          secondaryLabel: 'Try again',
          onSecondary: () => void load(),
        })
      ) : error || !event || !pageId ? (
        renderGateCard({
          icon: 'alert-circle-outline',
          eyebrow: 'Something went wrong',
          headline: error || 'Event not found',
          body: 'We couldn’t load this event. Check your connection, then try again — or head back to Connect.',
          primaryLabel: 'Try again',
          onPrimary: () => void load(),
          secondaryLabel: pageId ? 'Open community' : 'Go back',
          onSecondary: pageId ? openCommunity : () => router.back(),
        })
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 28) + 12 }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <CommunityHub
            pageId={pageId}
            canManage={canManage}
            isMember={isMember}
            isCommunity
            communityName={communityName}
            communityProfileImage={
              event.page?.profileImage ||
              (!event.coverImage && /^https?:\/\//i.test(imageParam) ? imageParam : '') ||
              ''
            }
            initialTab="events"
            initialEventId={eventId}
            entriesScreen
          />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  heroWash: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 180,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 14,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  headerAvatar: {
    width: 44,
    height: 44,
    borderRadius: 14,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 2,
  },
  headerAvatarImage: { width: '100%', height: '100%' },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginBottom: 2,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
    lineHeight: 26,
  },
  communityHint: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  communityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
    marginTop: 2,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  gateWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  gateCard: {
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 22,
    paddingVertical: 28,
    alignItems: 'center',
  },
  gateIcon: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  gateEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  gateHeadline: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
    textAlign: 'center',
    marginBottom: 10,
  },
  gateBody: {
    fontSize: 14,
    lineHeight: 21,
    textAlign: 'center',
    marginBottom: 22,
  },
  gatePrimaryWrap: {
    alignSelf: 'stretch',
    borderRadius: 16,
    overflow: 'hidden',
  },
  gatePrimary: {
    minHeight: 48,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
  },
  gatePrimaryText: {
    color: '#fff',
    fontWeight: '800',
    fontSize: 15,
  },
});
