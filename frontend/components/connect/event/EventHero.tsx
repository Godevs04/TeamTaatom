import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import type { CommunityEvent } from '../../../services/community';
import { useTheme } from '../../../context/ThemeContext';
import {
  EVENT_ACCENT,
  computeCountdown,
  formatMoney,
  isQuizEventLike,
  ordinal,
  prizeTotalOf,
  resolvePrizePlaces,
  splitHms,
} from './eventUi';

type Props = {
  event: CommunityEvent;
  communityName?: string;
  scheduleLabel?: string | null;
  tzLabel?: string | null;
  allowedLabel?: string | null;
  rankingLabel?: string | null;
  ctaLabel: string;
  ctaIcon?: keyof typeof Ionicons.glyphMap;
  ctaDisabled?: boolean;
  ctaBusy?: boolean;
  onCta?: () => void;
  /** Small caption under the button (e.g. "Registration closes at start"). */
  ctaHint?: string | null;
};

const RING = 168;
const STROKE = 12;

type HeroPalette = {
  cardBg: string;
  cardBorder: string;
  header: [string, string];
  title: string;
  subtitle: string;
  date: string;
  iconOnHeader: string;
  statBg: string;
  statBorder: string;
  statDivider: string;
  bodyBg: string;
  ringTrack: string;
  ringInner: string;
  ink: string;
  muted: string;
  chipBg: string;
  chipBorder: string;
  tabsBg: string;
  tabOnBg: string;
  tabOnText: string;
  bubbleBg: string;
  placeRowBg: string;
  placeRowBorder: string;
  podiumOther: [string, string];
  rulesBg: string;
  ctaBg: string;
  ctaText: string;
};

function useHeroPalette(isDark: boolean): HeroPalette {
  if (isDark) {
    return {
      cardBg: '#020605',
      cardBorder: EVENT_ACCENT.hairline,
      header: ['#0F3D2E', '#071A14'],
      title: '#FFFFFF',
      subtitle: '#CFE9DD',
      date: '#E6F5EE',
      iconOnHeader: '#CFE9DD',
      statBg: 'rgba(0,0,0,0.22)',
      statBorder: 'rgba(255,255,255,0.12)',
      statDivider: 'rgba(255,255,255,0.18)',
      bodyBg: '#020605',
      ringTrack: 'rgba(255,255,255,0.1)',
      ringInner: 'rgba(255,255,255,0.05)',
      ink: '#F1F5F9',
      muted: '#B4C7C2',
      chipBg: 'rgba(255,255,255,0.05)',
      chipBorder: EVENT_ACCENT.hairline,
      tabsBg: 'rgba(255,255,255,0.06)',
      tabOnBg: '#0F3D2E',
      tabOnText: '#FFFFFF',
      bubbleBg: 'rgba(255,255,255,0.12)',
      placeRowBg: 'rgba(255,255,255,0.06)',
      placeRowBorder: EVENT_ACCENT.hairline,
      podiumOther: ['#1F3B3A', '#102523'],
      rulesBg: 'rgba(255,255,255,0.05)',
      ctaBg: EVENT_ACCENT.green,
      ctaText: '#042F2E',
    };
  }
  return {
    cardBg: '#FFFFFF',
    cardBorder: 'rgba(80,200,120,0.22)',
    header: ['#E8F8EF', '#D4F0E0'],
    title: '#0F172A',
    subtitle: '#2F5A48',
    date: '#1E4D3A',
    iconOnHeader: '#0F766E',
    statBg: 'rgba(255,255,255,0.72)',
    statBorder: 'rgba(80,200,120,0.28)',
    statDivider: 'rgba(15,118,110,0.2)',
    bodyBg: '#FFFFFF',
    ringTrack: 'rgba(15,23,42,0.1)',
    ringInner: 'rgba(80,200,120,0.08)',
    ink: '#0F172A',
    muted: '#475569',
    chipBg: 'rgba(80,200,120,0.08)',
    chipBorder: 'rgba(80,200,120,0.22)',
    tabsBg: 'rgba(15,23,42,0.05)',
    tabOnBg: EVENT_ACCENT.green,
    tabOnText: '#042F2E',
    bubbleBg: 'rgba(15,23,42,0.06)',
    placeRowBg: 'rgba(80,200,120,0.08)',
    placeRowBorder: 'rgba(80,200,120,0.22)',
    podiumOther: ['#94A3B8', '#64748B'],
    rulesBg: 'rgba(15,23,42,0.04)',
    ctaBg: EVENT_ACCENT.green,
    ctaText: '#042F2E',
  };
}

const FINAL_SECONDS_MS = 10_000;
const URGENCY_RING = '#F97316';
const URGENCY_INK = '#EA580C';

function CountdownRing({
  startsAt,
  endsAt,
  createdAt,
  palette,
}: {
  startsAt?: string | null;
  endsAt?: string | null;
  createdAt?: string | null;
  palette: HeroPalette;
}) {
  const [now, setNow] = useState(() => Date.now());
  const pulse = useRef(new Animated.Value(1)).current;
  const tick = useRef(new Animated.Value(1)).current;
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  const cd = computeCountdown(startsAt, endsAt, now, createdAt);
  const { h, m, s } = splitHms(cd.remainingMs);
  const ended = cd.phase === 'ended';
  const urgent = !ended && cd.remainingMs > 0 && cd.remainingMs <= FINAL_SECONDS_MS;
  // Same source as HH:MM:SS (floor) so "Ns left" never disagrees with the digits.
  const secLeft = Math.max(0, Math.floor(cd.remainingMs / 1000));

  useEffect(() => {
    pulse.stopAnimation();
    pulse.setValue(1);
    if (ended) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: urgent ? 1.1 : 1.04,
          duration: urgent ? 420 : 1100,
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: urgent ? 420 : 1100,
          useNativeDriver: true,
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, ended, urgent]);

  useEffect(() => {
    if (!urgent) {
      tick.setValue(1);
      glow.setValue(0);
      return;
    }
    tick.setValue(1.18);
    glow.setValue(1);
    const anim = Animated.parallel([
      Animated.spring(tick, {
        toValue: 1,
        friction: 4,
        tension: 160,
        useNativeDriver: true,
      }),
      Animated.timing(glow, {
        toValue: 0,
        duration: 700,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [urgent, secLeft, tick, glow]);

  const radius = (RING - STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  const dash = circumference * cd.progress;
  const ringColor = urgent ? URGENCY_RING : EVENT_ACCENT.green;
  const timeColor = urgent ? URGENCY_INK : palette.ink;
  const captionColor = urgent ? URGENCY_INK : palette.muted;

  return (
    <Animated.View
      style={[styles.ringWrap, { transform: [{ scale: ended ? 1 : pulse }] }]}
      accessibilityLabel={`${cd.label} ${h}:${m}:${s}`}
    >
      {urgent ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.urgencyHalo,
            {
              opacity: glow.interpolate({ inputRange: [0, 1], outputRange: [0.15, 0.55] }),
              transform: [
                {
                  scale: glow.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }),
                },
              ],
            },
          ]}
        />
      ) : null}
      <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
        <Circle
          cx={RING / 2}
          cy={RING / 2}
          r={radius}
          stroke={palette.ringTrack}
          strokeWidth={STROKE}
          fill="none"
        />
        <Circle
          cx={RING / 2}
          cy={RING / 2}
          r={radius}
          stroke={ringColor}
          strokeWidth={urgent ? STROKE + 2 : STROKE}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${dash} ${circumference}`}
          transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
        />
      </Svg>
      <View
        style={[
          styles.ringInner,
          {
            backgroundColor: urgent ? 'rgba(249,115,22,0.12)' : palette.ringInner,
          },
        ]}
      >
        <Text style={[styles.ringCaption, { color: captionColor }]}>
          {urgent ? `${secLeft}s left` : cd.label}
        </Text>
        {ended ? (
          <Text style={[styles.ringEnded, { color: palette.ink }]}>—</Text>
        ) : (
          <>
            <Animated.Text
              style={[
                styles.ringTime,
                { color: timeColor, transform: [{ scale: urgent ? tick : 1 }] },
              ]}
            >
              {h} : {m} : {s}
            </Animated.Text>
            <View style={styles.ringUnits}>
              <Text style={[styles.ringUnit, { color: palette.muted }]}>hours</Text>
              <Text style={[styles.ringUnit, { color: palette.muted }]}>min</Text>
              <Text style={[styles.ringUnit, { color: urgent ? URGENCY_INK : palette.muted }]}>
                sec
              </Text>
            </View>
          </>
        )}
      </View>
    </Animated.View>
  );
}

function PodiumStep({
  place,
  amount,
  currency,
  height,
  tone,
  palette,
}: {
  place: number;
  amount?: number;
  currency: string;
  height: number;
  tone: string;
  palette: HeroPalette;
}) {
  return (
    <View style={styles.podiumCol}>
      {amount != null ? (
        <View
          style={[
            styles.podiumBubble,
            { backgroundColor: palette.bubbleBg },
            place === 1 ? styles.podiumBubbleTop : null,
          ]}
        >
          <Text
            style={[
              styles.podiumBubbleAmt,
              { color: palette.ink },
              place === 1 ? { fontSize: 15 } : null,
            ]}
          >
            {formatMoney(amount, currency)}
          </Text>
          <Text style={[styles.podiumBubblePlace, { color: palette.muted }]}>
            {ordinal(place)}
          </Text>
        </View>
      ) : null}
      <LinearGradient
        colors={place === 1 ? ['#50C878', '#0F766E'] : palette.podiumOther}
        style={[styles.podiumBlock, { height }]}
      >
        <Text style={[styles.podiumNumber, { color: place === 1 ? '#fff' : tone }]}>{place}</Text>
      </LinearGradient>
    </View>
  );
}

function EventHero({
  event,
  communityName,
  scheduleLabel,
  tzLabel,
  allowedLabel,
  rankingLabel,
  ctaLabel,
  ctaIcon = 'enter-outline',
  ctaDisabled,
  ctaBusy,
  onCta,
  ctaHint,
}: Props) {
  const { isDark } = useTheme();
  const palette = useHeroPalette(isDark);
  const [tab, setTab] = useState<'prizes' | 'rules'>('prizes');
  const [selectedPlace, setSelectedPlace] = useState(1);
  const prizes = useMemo(() => resolvePrizePlaces(event), [event]);
  const prizeTotal = prizeTotalOf(event);
  const currency = event.prizeCurrency || event.competition?.prizeCurrency || 'INR';
  const rulesEnabled = event.rulesEnabled ?? event.competition?.rulesEnabled;
  const rulesText = String(event.rulesText || event.competition?.rulesText || '').trim();
  const isQuiz = isQuizEventLike(event);
  const participants = Number(event.participantCount) || 0;
  const max = event.maxParticipants ? Number(event.maxParticipants) : null;
  const byPlace = (place: number) => prizes.find((p) => Number(p.place) === place)?.amount;
  const selectedAmount = byPlace(selectedPlace);

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: palette.cardBg, borderColor: palette.cardBorder },
      ]}
    >
      <LinearGradient colors={palette.header} style={styles.header}>
        <View style={styles.titleRow}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.title, { color: palette.title }]} numberOfLines={2}>
              {event.title}
            </Text>
            <Text style={[styles.subtitle, { color: palette.subtitle }]} numberOfLines={2}>
              {[isQuiz ? 'Quiz' : null, communityName || event.page?.name].filter(Boolean).join(' · ') ||
                'Community event'}
            </Text>
          </View>
          {isQuiz ? (
            <View style={styles.quizPill}>
              <Ionicons name="help-circle" size={13} color="#042F2E" />
              <Text style={styles.quizPillText}>QUIZ</Text>
            </View>
          ) : null}
        </View>
        {scheduleLabel ? (
          <View style={styles.dateRow}>
            <Ionicons name="calendar-outline" size={14} color={palette.iconOnHeader} />
            <Text style={[styles.dateText, { color: palette.date }]} numberOfLines={1}>
              {scheduleLabel}
              {tzLabel ? ` · ${tzLabel}` : ''}
            </Text>
          </View>
        ) : null}
        <View
          style={[
            styles.statRow,
            { backgroundColor: palette.statBg, borderColor: palette.statBorder },
          ]}
        >
          <View style={styles.statCell}>
            <Ionicons name="people-outline" size={15} color={palette.iconOnHeader} />
            <Text style={[styles.statStrong, { color: palette.title }]}>
              {participants.toLocaleString()}
            </Text>
            {max ? (
              <Text style={[styles.statDim, { color: palette.subtitle }]}>
                / {max.toLocaleString()}
              </Text>
            ) : null}
          </View>
          <View style={[styles.statDivider, { backgroundColor: palette.statDivider }]} />
          <View style={styles.statCell}>
            <Ionicons name="trophy-outline" size={15} color={palette.iconOnHeader} />
            <Text style={[styles.statDim, { color: palette.subtitle }]}>Prize:</Text>
            <Text style={[styles.statStrong, { color: palette.title }]}>
              {event.prizesEnabled && prizeTotal > 0 ? formatMoney(prizeTotal, currency) : '—'}
            </Text>
          </View>
        </View>
      </LinearGradient>

      <View style={[styles.body, { backgroundColor: palette.bodyBg }]}>
        <CountdownRing
          startsAt={event.startsAt}
          endsAt={event.endsAt}
          createdAt={event.createdAt}
          palette={palette}
        />

        {allowedLabel || rankingLabel ? (
          <View style={styles.metaChips}>
            {allowedLabel ? (
              <View
                style={[
                  styles.metaChip,
                  { backgroundColor: palette.chipBg, borderColor: palette.chipBorder },
                ]}
              >
                <Ionicons name="albums-outline" size={12} color={palette.muted} />
                <Text style={[styles.metaChipText, { color: palette.muted }]}>{allowedLabel}</Text>
              </View>
            ) : null}
            {rankingLabel ? (
              <View
                style={[
                  styles.metaChip,
                  { backgroundColor: palette.chipBg, borderColor: palette.chipBorder },
                ]}
              >
                <Ionicons name="podium-outline" size={12} color={palette.muted} />
                <Text style={[styles.metaChipText, { color: palette.muted }]}>{rankingLabel}</Text>
              </View>
            ) : null}
          </View>
        ) : null}

        <View style={[styles.tabs, { backgroundColor: palette.tabsBg }]}>
          {(
            [
              { key: 'prizes' as const, label: 'Prizes', icon: 'trophy-outline' as const },
              { key: 'rules' as const, label: 'Rules', icon: 'book-outline' as const },
            ] as const
          ).map((t) => {
            const on = tab === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                onPress={() => setTab(t.key)}
                activeOpacity={0.85}
                style={[styles.tab, on ? { backgroundColor: palette.tabOnBg } : null]}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
              >
                <Ionicons
                  name={t.icon}
                  size={14}
                  color={on ? palette.tabOnText : palette.muted}
                />
                <Text
                  style={[
                    styles.tabText,
                    { color: on ? palette.tabOnText : palette.muted },
                  ]}
                >
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {tab === 'prizes' ? (
          prizes.length ? (
            <View style={{ width: '100%' }}>
              <View style={styles.podiumRow}>
                <TouchableOpacity activeOpacity={0.8} onPress={() => setSelectedPlace(2)}>
                  <PodiumStep
                    place={2}
                    amount={byPlace(2)}
                    currency={currency}
                    height={58}
                    tone={EVENT_ACCENT.silver}
                    palette={palette}
                  />
                </TouchableOpacity>
                <TouchableOpacity activeOpacity={0.8} onPress={() => setSelectedPlace(1)}>
                  <PodiumStep
                    place={1}
                    amount={byPlace(1)}
                    currency={currency}
                    height={84}
                    tone={EVENT_ACCENT.gold}
                    palette={palette}
                  />
                </TouchableOpacity>
                <TouchableOpacity activeOpacity={0.8} onPress={() => setSelectedPlace(3)}>
                  <PodiumStep
                    place={3}
                    amount={byPlace(3)}
                    currency={currency}
                    height={44}
                    tone={EVENT_ACCENT.bronze}
                    palette={palette}
                  />
                </TouchableOpacity>
              </View>
              <View
                style={[
                  styles.placeRow,
                  {
                    backgroundColor: palette.placeRowBg,
                    borderColor: palette.placeRowBorder,
                  },
                ]}
              >
                <Text style={[styles.placeOrd, { color: palette.ink }]}>
                  {ordinal(selectedPlace)}
                </Text>
                <Text style={[styles.placeLabel, { color: palette.muted }]}>place</Text>
                <Text style={[styles.placeAmt, { color: palette.ink }]}>
                  {selectedAmount != null ? formatMoney(selectedAmount, currency) : '—'}
                </Text>
              </View>
              {prizes.filter((p) => Number(p.place) > 3).length ? (
                <View style={styles.morePrizes}>
                  {prizes
                    .filter((p) => Number(p.place) > 3)
                    .map((p) => (
                      <View
                        key={p.place}
                        style={[styles.morePrizeRow, { backgroundColor: palette.chipBg }]}
                      >
                        <Text style={[styles.morePrizePlace, { color: palette.muted }]}>
                          {ordinal(Number(p.place))} place
                        </Text>
                        <Text style={[styles.morePrizeAmt, { color: palette.ink }]}>
                          {formatMoney(p.amount, currency)}
                        </Text>
                      </View>
                    ))}
                </View>
              ) : null}
              <Text style={[styles.displayOnly, { color: palette.muted }]}>
                Prizes are display-only — no in-app payouts.
              </Text>
            </View>
          ) : (
            <Text style={[styles.emptyTab, { color: palette.muted }]}>
              No prizes announced for this event.
            </Text>
          )
        ) : rulesEnabled && rulesText ? (
          <View
            style={[
              styles.rulesBox,
              { backgroundColor: palette.rulesBg, borderColor: palette.chipBorder },
            ]}
          >
            <Text style={[styles.rulesText, { color: palette.ink }]}>{rulesText}</Text>
          </View>
        ) : (
          <Text style={[styles.emptyTab, { color: palette.muted }]}>
            The host hasn’t added rules for this event.
          </Text>
        )}

        <TouchableOpacity
          activeOpacity={0.88}
          onPress={onCta}
          disabled={ctaDisabled || ctaBusy}
          style={[
            styles.cta,
            { backgroundColor: palette.ctaBg },
            // Disabled = clearly readable status pill (never a washed-out opacity fade).
            ctaDisabled && !ctaBusy
              ? {
                  backgroundColor: isDark ? 'rgba(255,255,255,0.1)' : '#D1FAE5',
                  borderWidth: 1,
                  borderColor: isDark ? 'rgba(255,255,255,0.15)' : 'rgba(5,150,105,0.3)',
                }
              : null,
          ]}
          accessibilityRole="button"
          accessibilityLabel={ctaLabel}
        >
          {ctaBusy ? (
            <ActivityIndicator color={palette.ctaText} />
          ) : (
            <Ionicons
              name={ctaIcon}
              size={18}
              color={ctaDisabled ? (isDark ? '#FFFFFF' : '#064E3B') : palette.ctaText}
            />
          )}
          <Text
            style={[
              styles.ctaText,
              { color: ctaDisabled && !ctaBusy ? (isDark ? '#FFFFFF' : '#064E3B') : palette.ctaText },
            ]}
          >
            {ctaLabel}
          </Text>
        </TouchableOpacity>
        {ctaHint ? (
          <Text style={[styles.ctaHint, { color: palette.muted }]}>{ctaHint}</Text>
        ) : null}
      </View>
    </View>
  );
}

export default memo(EventHero);

const styles = StyleSheet.create({
  card: {
    borderRadius: 30,
    overflow: 'hidden',
    borderWidth: 1,
    marginBottom: 14,
  },
  header: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 14, gap: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  title: { fontSize: 24, fontWeight: '800', letterSpacing: -0.4 },
  subtitle: { fontSize: 13, marginTop: 3 },
  quizPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: EVENT_ACCENT.green,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 999,
  },
  quizPillText: { color: '#042F2E', fontWeight: '900', fontSize: 12, letterSpacing: 0.6 },
  dateRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dateText: { fontSize: 13, fontWeight: '500', flexShrink: 1 },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 2,
  },
  statCell: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, justifyContent: 'center' },
  statDivider: { width: 1, height: 20 },
  statStrong: { fontWeight: '800', fontSize: 14 },
  statDim: { fontSize: 13 },
  body: { alignItems: 'center', paddingHorizontal: 18, paddingTop: 22, paddingBottom: 18, gap: 16 },
  ringWrap: {
    width: RING,
    height: RING,
    alignItems: 'center',
    justifyContent: 'center',
  },
  urgencyHalo: {
    position: 'absolute',
    width: RING + 18,
    height: RING + 18,
    borderRadius: 999,
    backgroundColor: 'rgba(249,115,22,0.35)',
  },
  ringInner: {
    width: RING - STROKE * 2 - 14,
    height: RING - STROKE * 2 - 14,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCaption: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  ringTime: { fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
  ringEnded: { fontSize: 26, fontWeight: '700' },
  ringUnits: { flexDirection: 'row', gap: 18, marginTop: 2 },
  ringUnit: { fontSize: 12 },
  metaChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
  },
  metaChipText: { fontSize: 12, fontWeight: '600' },
  tabs: {
    flexDirection: 'row',
    alignSelf: 'stretch',
    padding: 4,
    borderRadius: 999,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 999,
  },
  tabText: { fontWeight: '700', fontSize: 13 },
  podiumRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'flex-end',
    gap: 8,
    marginTop: 6,
  },
  podiumCol: { alignItems: 'center', width: 92 },
  podiumBubble: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 54,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 6,
  },
  podiumBubbleTop: { paddingVertical: 9, minWidth: 64 },
  podiumBubbleAmt: { fontWeight: '800', fontSize: 12 },
  podiumBubblePlace: { fontSize: 12 },
  podiumBlock: {
    width: '100%',
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  podiumNumber: { fontSize: 30, fontWeight: '800' },
  placeRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginTop: 10,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderWidth: 1,
  },
  placeOrd: { fontSize: 18, fontWeight: '800' },
  placeLabel: { fontSize: 13, flex: 1 },
  placeAmt: { fontSize: 20, fontWeight: '800' },
  morePrizes: { marginTop: 8, gap: 6 },
  morePrizeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
  },
  morePrizePlace: { fontSize: 12, fontWeight: '600' },
  morePrizeAmt: { fontSize: 13, fontWeight: '700' },
  displayOnly: { fontSize: 12, textAlign: 'center', marginTop: 10 },
  emptyTab: { fontSize: 13, textAlign: 'center', paddingVertical: 18 },
  rulesBox: {
    alignSelf: 'stretch',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
  },
  rulesText: { fontSize: 13, lineHeight: 20 },
  cta: {
    alignSelf: 'stretch',
    minHeight: 52,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  ctaText: { fontWeight: '800', fontSize: 16 },
  ctaHint: { fontSize: 12, textAlign: 'center', lineHeight: 16 },
});
