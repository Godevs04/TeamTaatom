import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { optimizeMediaUrl } from '../../../utils/optimizeMediaUrl';
import { formatDurationMs } from './eventUi';

/** Ten decorative looks for winners without a photo — picked by rank (1 → first, 2 → second…). */
export const SHOWCASE_DECOR: Array<{
  colors: [string, string];
  icon: keyof typeof Ionicons.glyphMap;
  orb: string;
}> = [
  { colors: ['#F59E0B', '#B45309'], icon: 'trophy', orb: 'rgba(255,255,255,0.22)' },
  { colors: ['#64748B', '#334155'], icon: 'medal', orb: 'rgba(255,255,255,0.18)' },
  { colors: ['#C2410C', '#7C2D12'], icon: 'ribbon', orb: 'rgba(255,255,255,0.18)' },
  { colors: ['#0F766E', '#115E59'], icon: 'star', orb: 'rgba(255,255,255,0.18)' },
  { colors: ['#7C3AED', '#4C1D95'], icon: 'rocket', orb: 'rgba(255,255,255,0.18)' },
  { colors: ['#2563EB', '#1E3A8A'], icon: 'flash', orb: 'rgba(255,255,255,0.18)' },
  { colors: ['#DB2777', '#831843'], icon: 'sparkles', orb: 'rgba(255,255,255,0.18)' },
  { colors: ['#16A34A', '#14532D'], icon: 'leaf', orb: 'rgba(255,255,255,0.18)' },
  { colors: ['#0891B2', '#164E63'], icon: 'planet', orb: 'rgba(255,255,255,0.18)' },
  { colors: ['#DC2626', '#7F1D1D'], icon: 'flame', orb: 'rgba(255,255,255,0.18)' },
];

export function showcaseDecorFor(rank?: number, index = 0) {
  const n = Number.isFinite(Number(rank)) && Number(rank) > 0 ? Number(rank) : index + 1;
  return SHOWCASE_DECOR[(n - 1) % SHOWCASE_DECOR.length];
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '★';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

type Entry = {
  rank?: number;
  metric?: number;
  totalPoints?: number;
  correctCount?: number;
  totalQuestions?: number;
  durationMs?: number | null;
  post?: { type?: string; caption?: string } | null;
  user?: { fullName?: string; username?: string; profilePic?: string } | null;
};

type Props = {
  entry: Entry;
  index: number;
  /** Thumbnail of the winning post/video, when the entry has one. */
  mediaThumb?: string;
  /** The event is a quiz — label winners "Quiz" with score/time even if the payload lacks them. */
  quiz?: boolean;
  cardStyle?: object;
  cardBg: string;
  muted: string;
};

/**
 * One winner card. Picture priority: the winning entry's media → the winner's profile photo →
 * a decorative design (chosen by rank) with their initials. The full name always sits on top.
 */
export default function WinnerShowcaseCard({ entry, index, mediaThumb, quiz, cardStyle, cardBg, muted }: Props) {
  const rank = entry.rank ?? index + 1;
  const name = entry.user?.fullName || entry.user?.username || 'Winner';
  const handle = String(entry.user?.username || '').replace(/^@/, '').trim();
  const rawPic = String(entry.user?.profilePic || '').trim();
  const profileUri = /^https?:\/\//i.test(rawPic) ? rawPic : '';
  const heroUri = mediaThumb || profileUri;
  const decor = showcaseDecorFor(rank, index);

  const isQuiz = !entry.post && (!!quiz || entry.correctCount != null);
  const kind = isQuiz
    ? 'Quiz'
    : entry.post?.type === 'short'
      ? 'Short'
      : entry.post?.type === 'long_video'
        ? 'Video'
        : entry.post?.type === 'photo'
          ? 'Photo'
          : 'Post';
  let score = '';
  if (isQuiz) {
    const total = Number(entry.totalQuestions) || 0;
    score = total ? ` · ${Number(entry.correctCount) || 0}/${total}` : '';
    if (entry.durationMs != null) score += ` · ${formatDurationMs(entry.durationMs)}`;
  } else if (entry.totalPoints != null || entry.metric != null) {
    score = ` · ${Math.round(Number(entry.totalPoints ?? entry.metric))} pts`;
  }

  return (
    <View style={[styles.card, { backgroundColor: cardBg }, cardStyle]}>
      <View style={styles.media}>
        {heroUri ? (
          <Image
            source={{ uri: optimizeMediaUrl(heroUri, { width: 480 }) }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
          />
        ) : (
          <LinearGradient
            colors={decor.colors}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          >
            <View style={[styles.orb, styles.orbA, { backgroundColor: decor.orb }]} />
            <View style={[styles.orb, styles.orbB, { backgroundColor: decor.orb }]} />
            <Ionicons name={decor.icon} size={96} color="rgba(255,255,255,0.10)" style={styles.watermark} />
            <View style={styles.monogramWrap}>
              <View style={styles.monogram}>
                <Text style={styles.monogramText}>{initialsOf(name)}</Text>
              </View>
            </View>
          </LinearGradient>
        )}

        <View style={styles.rankBadge}>
          <Text style={styles.rankText}>{rank}</Text>
        </View>

        <LinearGradient colors={['transparent', 'rgba(15,23,42,0.82)']} style={styles.overlay}>
          <Text style={styles.meta} numberOfLines={1}>
            #{rank} · {kind}
            {score}
          </Text>
          <Text style={styles.name} numberOfLines={2}>
            {name}
          </Text>
          {handle ? (
            <Text style={styles.handle} numberOfLines={1}>
              @{handle}
            </Text>
          ) : null}
        </LinearGradient>
      </View>
      {entry.post?.caption ? (
        <Text style={[styles.caption, { color: muted }]} numberOfLines={2}>
          {entry.post.caption}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: 148,
    borderRadius: 18,
    overflow: 'hidden',
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  media: { height: 168, backgroundColor: '#1e293b', overflow: 'hidden' },
  orb: { position: 'absolute', borderRadius: 999 },
  orbA: { width: 120, height: 120, top: -34, right: -30 },
  orbB: { width: 84, height: 84, bottom: 20, left: -26 },
  watermark: { position: 'absolute', right: -14, bottom: 26 },
  monogramWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', paddingBottom: 26 },
  monogram: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.18)',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.55)',
  },
  monogramText: { color: '#fff', fontSize: 22, fontWeight: '800', letterSpacing: 0.5 },
  rankBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    zIndex: 2,
    minWidth: 26,
    height: 26,
    paddingHorizontal: 8,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F59E0B',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.85)',
  },
  rankText: { color: '#fff', fontWeight: '800', fontSize: 12 },
  overlay: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 10, paddingBottom: 10, paddingTop: 30 },
  meta: { color: '#FDE68A', fontWeight: '800', fontSize: 11 },
  name: { color: '#fff', fontSize: 14, fontWeight: '800', marginTop: 1 },
  handle: { color: 'rgba(255,255,255,0.78)', fontSize: 11, fontWeight: '600', marginTop: 1 },
  caption: { fontSize: 11, paddingHorizontal: 10, paddingVertical: 8 },
});
