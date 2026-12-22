/**
 * Visual replacements for the wall-of-text scoring / entry-window copy.
 * - QuizScoringCard: +1 / 0 / fastest-time tiles and a "how ranking works" path.
 * - EntryWindowChips: when members can upload, as three tiny icon chips.
 */

import React, { memo, useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EVENT_ACCENT } from './eventUi';
import { eventSheetPalette } from './EventSheetHeader';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Fade + rise on mount, staggered by `index`. */
const Rise = memo(function Rise({
  index,
  children,
  style,
}: {
  index: number;
  children: React.ReactNode;
  style?: object;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, {
      toValue: 1,
      duration: 420,
      delay: 80 + index * 110,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [v, index]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: v,
          transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
});

/** Arrow that nudges forward to suggest "then". */
const NudgeArrow = memo(function NudgeArrow({ color }: { color: string }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 700, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return (
    <Animated.View style={{ transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, 4] }) }] }}>
      <Ionicons name="chevron-forward" size={16} color={color} />
    </Animated.View>
  );
});

type Props = {
  isDark: boolean;
  ink: string;
  muted: string;
  /** One short line under the card (optional). */
  note?: string;
};

function QuizScoringCard({ isDark, ink, muted, note }: Props) {
  const p = eventSheetPalette(isDark);
  const gold = EVENT_ACCENT.gold;

  const tiles: { icon: IconName; value?: string; label: string; color: string; bg: string }[] = [
    { icon: 'checkmark-circle', value: '+1', label: 'Correct', color: p.accent, bg: p.tint },
    {
      icon: 'close-circle',
      value: '0',
      label: 'Wrong',
      color: isDark ? '#94A3B8' : '#64748B',
      bg: isDark ? 'rgba(148,163,184,0.12)' : 'rgba(100,116,139,0.09)',
    },
    {
      icon: 'timer',
      label: 'Tie-break',
      color: isDark ? gold : '#B45309',
      bg: isDark ? 'rgba(251,191,36,0.14)' : 'rgba(245,158,11,0.12)',
    },
  ];

  const path: { icon: IconName; label: string }[] = [
    { icon: 'ribbon', label: 'Most correct' },
    { icon: 'stopwatch', label: 'Fastest time' },
    { icon: 'trophy', label: 'Rank' },
  ];

  return (
    <View style={[styles.card, { borderColor: p.hairline, backgroundColor: p.sectionBg }]}>
      <Rise index={0} style={styles.headRow}>
        <View style={[styles.headIcon, { backgroundColor: p.tintStrong }]}>
          <Ionicons name="school" size={16} color={p.accent} />
        </View>
        <Text style={[styles.head, { color: ink }]}>Quiz scoring</Text>
      </Rise>

      <View style={styles.tiles}>
        {tiles.map((t, i) => (
          <Rise key={t.label} index={i + 1} style={styles.tileWrap}>
            <View style={[styles.tile, { backgroundColor: t.bg }]}>
              {t.value ? (
                <Text style={[styles.tileValue, { color: t.color }]}>{t.value}</Text>
              ) : (
                <Ionicons name={t.icon} size={26} color={t.color} />
              )}
              <View style={styles.tileLabelRow}>
                {t.value ? <Ionicons name={t.icon} size={12} color={t.color} /> : null}
                <Text style={[styles.tileLabel, { color: t.color }]}>{t.label}</Text>
              </View>
            </View>
          </Rise>
        ))}
      </View>

      <Rise index={4} style={styles.path}>
        {path.map((s, i) => (
          <React.Fragment key={s.label}>
            {i > 0 ? (
              <View style={styles.arrowWrap}>
                <NudgeArrow color={p.accent} />
              </View>
            ) : null}
            <View style={styles.step}>
              <View style={[styles.stepIcon, { backgroundColor: p.tint, borderColor: p.hairline }]}>
                <Ionicons name={s.icon} size={17} color={p.accent} />
              </View>
              <Text style={[styles.pathText, { color: ink }]} numberOfLines={2}>
                {s.label}
              </Text>
            </View>
          </React.Fragment>
        ))}
      </Rise>

      {note ? (
        <Rise index={5} style={styles.noteRow}>
          <Ionicons name="information-circle" size={15} color={p.accent} />
          <Text style={[styles.note, { color: muted }]}>{note}</Text>
        </Rise>
      ) : null}
    </View>
  );
}

export default memo(QuizScoringCard);

/** "Opens at start · Closes at end · Host can close early" as tiny chips. */
export const EntryWindowChips = memo(function EntryWindowChips({
  isDark,
  muted,
}: {
  isDark: boolean;
  muted: string;
}) {
  const p = eventSheetPalette(isDark);
  const chips: { icon: IconName; label: string }[] = [
    { icon: 'play-circle', label: 'Opens at start' },
    { icon: 'stop-circle', label: 'Closes at end' },
    { icon: 'lock-closed', label: 'Host can close early' },
  ];
  return (
    <View style={styles.chipsRow} accessibilityLabel="Members can upload between the event start and end. The host can close entries early from Manage event.">
      {chips.map((c, i) => (
        <Rise key={c.label} index={i}>
          <View style={[styles.windowChip, { borderColor: p.hairline, backgroundColor: p.tint }]}>
            <Ionicons name={c.icon} size={13} color={p.accent} />
            <Text style={[styles.windowChipText, { color: muted }]}>{c.label}</Text>
          </View>
        </Rise>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 20, padding: 14, gap: 12 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headIcon: { width: 28, height: 28, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  head: { fontSize: 15, fontWeight: '800', letterSpacing: -0.2 },
  tiles: { flexDirection: 'row', gap: 8 },
  tileWrap: { flex: 1 },
  tile: { borderRadius: 16, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 82 },
  tileValue: { fontSize: 28, fontWeight: '900', letterSpacing: -0.8, lineHeight: 32 },
  tileLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  tileLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  path: { flexDirection: 'row', alignItems: 'flex-start' },
  step: { flex: 1, alignItems: 'center', gap: 6 },
  stepIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowWrap: { height: 38, width: 18, alignItems: 'center', justifyContent: 'center' },
  pathText: { fontSize: 11.5, fontWeight: '700', textAlign: 'center', lineHeight: 14 },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  note: { flex: 1, fontSize: 11.5, lineHeight: 16 },
  chipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  windowChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  windowChipText: { fontSize: 11, fontWeight: '700' },
});
