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

  const pageId = pageIdParam || String(event?.connectPageId || '');
  const title = event?.title || 'Event';
  const communityName = event?.page?.name || title;
  const canManage = !!event?.canManage;
  const isMember = !!(
    event?.isRegistered ||
    event?.isWaitlisted ||
    event?.myTeam ||
    event?.canManage ||
    event?.joinRequestPending
  );
  const accent = isDark ? '#38BDF8' : '#1C73B4';
  // Prefer the event's own cover; fall back to community profile (API or route hint).
  const rawProfile = String(
    event?.coverImage || event?.page?.profileImage || imageParam || ''
  ).trim();
  const profileUri = /^https?:\/\//i.test(rawProfile) ? rawProfile : '';
  const profileInitial = (title || '?').trim().charAt(0).toUpperCase();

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
            onPress={() => router.push(connectPagePath(pageId) as never)}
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
      ) : error || !event || !pageId ? (
        <View style={styles.centered}>
          <Text style={{ color: theme.colors.text, fontWeight: '700', marginBottom: 8 }}>
            {error || 'Event not found'}
          </Text>
          <TouchableOpacity onPress={() => void load()}>
            <Text style={{ color: theme.colors.primary, fontWeight: '600' }}>Retry</Text>
          </TouchableOpacity>
        </View>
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
});
