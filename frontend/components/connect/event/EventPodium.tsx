import React, { memo, useMemo } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { LeaderboardRow } from '../../../services/community';
import { optimizeMediaUrl } from '../../../utils/optimizeMediaUrl';
import { EVENT_ACCENT as C, formatDurationMs, formatMoney } from './eventUi';

type Props = {
  rows: LeaderboardRow[];
  isQuiz?: boolean;
  /** Optional prize labels per place (display-only). */
  prizeByPlace?: Record<number, number | undefined>;
  currency?: string;
  /** Highlight the signed-in competitor. */
  myUserId?: string | null;
  /**
   * How many prize places the host configured (1–10).
   * When omitted, derived from prizeByPlace keys or defaults to 3.
   */
  placeCount?: number;
  /** Theme-aware text/surface (app theme). */
  ink?: string;
  muted?: string;
  surface?: string;
};

/** Stable crest when no profilePic / team logo is set. */
export const COMPETITOR_CRESTS: Array<{
  icon: keyof typeof Ionicons.glyphMap;
  bg: string;
  fg: string;
}> = [
  { icon: 'football-outline', bg: '#9A3412', fg: '#FFF7ED' },
  { icon: 'basketball-outline', bg: '#C2410C', fg: '#FFF7ED' },
  { icon: 'trophy-outline', bg: '#A16207', fg: '#FEFCE8' },
  { icon: 'flash-outline', bg: '#1D4ED8', fg: '#EFF6FF' },
  { icon: 'flame-outline', bg: '#B91C1C', fg: '#FEF2F2' },
  { icon: 'rocket-outline', bg: '#6D28D9', fg: '#F5F3FF' },
  { icon: 'diamond-outline', bg: '#0F766E', fg: '#F0FDFA' },
  { icon: 'star-outline', bg: '#BE185D', fg: '#FDF2F8' },
  { icon: 'shield-outline', bg: '#1E3A8A', fg: '#EFF6FF' },
  { icon: 'planet-outline', bg: '#365314', fg: '#F7FEE7' },
  { icon: 'leaf-outline', bg: '#166534', fg: '#F0FDF4' },
  { icon: 'musical-notes-outline', bg: '#7C2D12', fg: '#FFF7ED' },
];

function hashIdToIndex(id: string, mod: number): number {
  let h = 0;
  const s = String(id || 'x');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return mod ? h % mod : 0;
}

export function competitorCrestFor(row: {
  mode?: string;
  team?: { _id?: string; name?: string } | null;
  user?: { _id?: string } | null;
  userId?: string | null;
  submissionId?: string;
}) {
  if (row.mode === 'team') {
    const id = String(row.team?._id || row.team?.name || 'team');
    const crest = COMPETITOR_CRESTS[hashIdToIndex(id, COMPETITOR_CRESTS.length)];
    return { ...crest, icon: 'shield-outline' as keyof typeof Ionicons.glyphMap };
  }
  const id = String(row.user?._id || row.userId || row.submissionId || 'user');
  return COMPETITOR_CRESTS[hashIdToIndex(id, COMPETITOR_CRESTS.length)];
}

/** `@username` for individual competitors (teams have none). */
export function rowHandle(row: LeaderboardRow): string {
  if (row.mode === 'team') return '';
  const u = String(row.user?.username || '').replace(/^@/, '').trim();
  return u ? `@${u}` : '';
}

export function rowDisplayName(row: LeaderboardRow): string {
  if (row.mode === 'team') return row.team?.name || 'Team';
  return row.user?.fullName || row.user?.username || 'Entrant';
}

/**
 * Prefer the competitor’s real profile / team logo.
 * Returns '' when missing so callers fall back to a random crest.
 */
export function rowAvatarUri(row: LeaderboardRow): string {
  const raw = String(
    row.mode === 'team'
      ? row.team?.logo || row.team?.profilePic || row.team?.image || ''
      : row.user?.profilePic || row.user?.avatar || ''
  ).trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.length > 4 && !raw.includes(' ')) return raw;
  return '';
}

/** True once the competitor has finished a quiz attempt (not just roster-stubbed). */
export function isQuizAttemptComplete(row?: LeaderboardRow | null): boolean {
  if (!row) return false;
  if (row.awaitingEntry) return false;
  return row.durationMs != null || (row.correctCount != null && Number(row.totalQuestions) > 0);
}

/** Competitive finisher (quiz complete or media entry present). */
export function isStandingsFinisher(row?: LeaderboardRow | null, isQuiz?: boolean): boolean {
  if (!row) return false;
  if (row.awaitingEntry) return false;
  if (row.rank == null) return false;
  if (isQuiz) return isQuizAttemptComplete(row);
  return !!(row.submissionId || (row.entries && row.entries.length));
}

export function rowScoreLabel(row: LeaderboardRow, isQuiz?: boolean): string {
  if (isQuiz) {
    if (!isQuizAttemptComplete(row)) return '—';
    const correct = Number(row.correctCount) || 0;
    const total = Number(row.totalQuestions) || 0;
    return total ? `${correct}/${total}` : `${correct}`;
  }
  if (row.awaitingEntry || row.rank == null) return '—';
  const n = Number(row.totalPoints ?? row.judgeScore ?? row.metric);
  return Number.isFinite(n) ? String(Math.round(n * 10) / 10) : '0';
}

export function rowDurationLabel(row: LeaderboardRow): string | null {
  if (row.quizDurationLabel) return row.quizDurationLabel;
  if (row.durationMs != null) return formatDurationMs(row.durationMs);
  return null;
}

function placeRing(place: number): string {
  if (place === 1) return C.gold;
  if (place === 2) return C.silver;
  if (place === 3) return C.bronze;
  return C.green;
}

function resolvePlaceCount(
  placeCount: number | undefined,
  prizeByPlace?: Record<number, number | undefined>
): number {
  if (Number.isFinite(Number(placeCount)) && Number(placeCount) > 0) {
    return Math.min(10, Math.max(1, Math.round(Number(placeCount))));
  }
  const keys = Object.keys(prizeByPlace || {})
    .map((k) => Number(k))
    .filter((n) => Number.isFinite(n) && n > 0);
  if (keys.length) return Math.min(10, Math.max(...keys));
  return 3;
}

function Avatar({
  row,
  size,
  ring,
}: {
  row: LeaderboardRow;
  size: number;
  ring: string;
}) {
  const uri = rowAvatarUri(row);
  const crest = competitorCrestFor(row);
  const optimized = uri ? optimizeMediaUrl(uri, { width: size * 2, height: size * 2 }) : '';
  return (
    <View
      style={[
        styles.avatar,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderColor: ring,
          backgroundColor: optimized ? '#0F3D2E' : crest.bg,
        },
      ]}
    >
      {optimized ? (
        <Image source={{ uri: optimized }} style={{ width: '100%', height: '100%' }} />
      ) : (
        <Ionicons name={crest.icon} size={size * 0.42} color={crest.fg} />
      )}
    </View>
  );
}

function PodiumSlot({
  row,
  place,
  isQuiz,
  prize,
  currency,
  mine,
  ink,
  muted,
  compact,
}: {
  row?: LeaderboardRow;
  place: number;
  isQuiz?: boolean;
  prize?: number;
  currency?: string;
  mine?: boolean;
  ink: string;
  muted: string;
  compact?: boolean;
}) {
  const size = place === 1 ? (compact ? 64 : 84) : compact ? 48 : 62;
  const ring = placeRing(place);
  if (!row) {
    return (
      <View style={[styles.slot, { marginTop: place === 1 ? 0 : compact ? 14 : 26 }]}>
        <View style={[styles.emptySlot, { width: size, height: size, borderRadius: size / 2 }]}>
          <Text style={{ color: muted, fontWeight: '800', fontSize: 12 }}>{place}</Text>
        </View>
      </View>
    );
  }
  const duration = isQuiz ? rowDurationLabel(row) : null;
  return (
    <View style={[styles.slot, { marginTop: place === 1 ? 0 : compact ? 14 : 26 }]}>
      <View style={[styles.rankBadge, { backgroundColor: ring }]}>
        <Text style={styles.rankBadgeText}>{place}</Text>
      </View>
      <Avatar row={row} size={size} ring={mine ? C.green : ring} />
      <Text style={[styles.slotName, { color: ink }]} numberOfLines={1}>
        {rowDisplayName(row)}
        {mine ? ' (Me)' : ''}
      </Text>
      {rowHandle(row) ? (
        <Text style={{ color: muted, fontSize: 10, fontWeight: '600' }} numberOfLines={1}>
          {rowHandle(row)}
        </Text>
      ) : null}
      <Text style={[styles.slotScore, { color: ink }]}>{rowScoreLabel(row, isQuiz)}</Text>
      {duration ? (
        <View style={styles.slotTime}>
          <Ionicons name="time-outline" size={10} color={muted} />
          <Text style={[styles.slotTimeText, { color: muted }]}>{duration}</Text>
        </View>
      ) : null}
      {prize != null ? (
        <Text style={styles.slotPrize}>{formatMoney(prize, currency)}</Text>
      ) : null}
    </View>
  );
}

function EventPodium({
  rows,
  isQuiz,
  prizeByPlace,
  currency,
  myUserId,
  placeCount,
  ink = '#F1F5F9',
  muted = '#8E9AA8',
}: Props) {
  const n = resolvePlaceCount(placeCount, prizeByPlace);
  const finishers = useMemo(
    () => rows.filter((r) => isStandingsFinisher(r, isQuiz)),
    [rows, isQuiz]
  );
  const top = finishers.slice(0, n);

  if (!finishers.length) {
    return (
      <View style={styles.emptyWrap}>
        <Ionicons name="podium-outline" size={22} color={muted} />
        <Text style={[styles.emptyText, { color: muted }]}>
          Standings unlock as competitors finish
        </Text>
      </View>
    );
  }

  const isMine = (row?: LeaderboardRow) =>
    !!row && !!myUserId && String(row.userId || row.user?._id || '') === String(myUserId);

  // Classic 3-up podium layout when showing ≤3 places.
  if (n <= 3) {
    const slots = [top[1], top[0], top[2]];
    const places = [2, 1, 3];
    return (
      <View style={styles.wrap}>
        {places.map((place, i) => (
          <PodiumSlot
            key={place}
            row={slots[i]}
            place={place}
            isQuiz={isQuiz}
            prize={prizeByPlace?.[place]}
            currency={currency}
            mine={isMine(slots[i])}
            ink={ink}
            muted={muted}
          />
        ))}
      </View>
    );
  }

  // 4–10 places: scrollable ranked strip sized to host prize places.
  return (
    <View style={styles.multiWrap}>
      <Text style={[styles.multiCaption, { color: muted }]}>Top {n} prize places</Text>
      <View style={styles.multiGrid}>
        {Array.from({ length: n }, (_, i) => i + 1).map((place) => (
          <PodiumSlot
            key={place}
            row={top[place - 1]}
            place={place}
            isQuiz={isQuiz}
            prize={prizeByPlace?.[place]}
            currency={currency}
            mine={isMine(top[place - 1])}
            ink={ink}
            muted={muted}
            compact
          />
        ))}
      </View>
    </View>
  );
}

export default memo(EventPodium);

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'center',
    gap: 10,
    paddingTop: 10,
    paddingBottom: 16,
  },
  multiWrap: { paddingTop: 8, paddingBottom: 14, gap: 8 },
  multiCaption: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  multiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  slot: { flexGrow: 1, alignItems: 'center', maxWidth: 116, minWidth: 72 },
  emptySlot: {
    borderWidth: 2,
    borderColor: 'rgba(80,200,120,0.25)',
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(80,200,120,0.06)',
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 20,
    paddingHorizontal: 16,
  },
  emptyText: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
  rankBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: -8,
    zIndex: 2,
    borderWidth: 2,
    borderColor: 'rgba(0,0,0,0.35)',
  },
  rankBadgeText: { color: '#04201F', fontWeight: '900', fontSize: 11 },
  avatar: {
    overflow: 'hidden',
    borderWidth: 3,
    backgroundColor: '#0F766E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  slotName: {
    fontWeight: '700',
    fontSize: 12,
    marginTop: 8,
    maxWidth: '100%',
    backgroundColor: 'rgba(127,127,127,0.12)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    overflow: 'hidden',
  },
  slotScore: { fontWeight: '800', fontSize: 14, marginTop: 6 },
  slotTime: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 },
  slotTimeText: { fontSize: 10, fontWeight: '600' },
  slotPrize: { color: C.green, fontSize: 11, fontWeight: '800', marginTop: 2 },
});
