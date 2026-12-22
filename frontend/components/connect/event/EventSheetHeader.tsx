/**
 * Shared chrome for event sheets (create / manage / register).
 * Mirrors the event page: emerald header band, uppercase green eyebrow, rounded
 * translucent chips — now with motion: floating icons, a pulsing hero badge, and an
 * icon stepper whose progress line animates between steps.
 */

import React, { memo, useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Matches CommunityHub `modalCard` padding so the header bleeds to the sheet edges. */
const SHEET_PADDING = 18;

export function eventSheetPalette(isDark: boolean) {
  return isDark
    ? {
        header: ['#0F3D2E', '#071A14'] as [string, string],
        eyebrow: '#50C878',
        iconTileBg: 'rgba(255,255,255,0.1)',
        iconTileBorder: 'rgba(255,255,255,0.14)',
        icon: '#CFE9DD',
        subtitle: '#9FC9B6',
        closeBg: 'rgba(255,255,255,0.1)',
        closeIcon: '#CFE9DD',
        accent: '#50C878',
        accentText: '#50C878',
        tint: 'rgba(80,200,120,0.14)',
        tintStrong: 'rgba(80,200,120,0.22)',
        hairline: 'rgba(80,200,120,0.22)',
        sectionBg: 'rgba(80,200,120,0.05)',
        stepIdleBg: 'rgba(255,255,255,0.08)',
        stepLine: 'rgba(255,255,255,0.12)',
        floatIcon: 'rgba(80,200,120,0.35)',
        glow: 'rgba(80,200,120,0.18)',
        cta: ['#50C878', '#0F766E'] as [string, string],
      }
    : {
        header: ['#E8F8EF', '#CBEFD9'] as [string, string],
        eyebrow: '#16A34A',
        iconTileBg: 'rgba(255,255,255,0.78)',
        iconTileBorder: 'rgba(80,200,120,0.3)',
        icon: '#0F766E',
        subtitle: '#3D6B58',
        closeBg: 'rgba(255,255,255,0.78)',
        closeIcon: '#3D6B58',
        accent: '#16A34A',
        accentText: '#0F7A3E',
        tint: 'rgba(80,200,120,0.10)',
        tintStrong: 'rgba(80,200,120,0.18)',
        hairline: 'rgba(80,200,120,0.28)',
        sectionBg: 'rgba(80,200,120,0.045)',
        stepIdleBg: 'rgba(15,23,42,0.06)',
        stepLine: 'rgba(15,23,42,0.1)',
        floatIcon: 'rgba(22,163,74,0.30)',
        glow: 'rgba(80,200,120,0.22)',
        cta: ['#50C878', '#0F766E'] as [string, string],
      };
}

/* ------------------------------------------------------------------ */
/* Motion pieces                                                       */
/* ------------------------------------------------------------------ */

/** A decorative icon that bobs and tilts gently. */
const FloatingIcon = memo(function FloatingIcon({
  name,
  color,
  size,
  style,
  delay,
  duration,
}: {
  name: IconName;
  color: string;
  size: number;
  style: object;
  delay: number;
  duration: number;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.sequence([
      Animated.delay(delay),
      Animated.loop(
        Animated.sequence([
          Animated.timing(v, { toValue: 1, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(v, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ])
      ),
    ]);
    loop.start();
    return () => loop.stop();
  }, [v, delay, duration]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.floating,
        style,
        {
          opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] }),
          transform: [
            { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -9] }) },
            { rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['-10deg', '10deg'] }) },
          ],
        },
      ]}
    >
      <Ionicons name={name} size={size} color={color} />
    </Animated.View>
  );
});

/** Soft ring that expands and fades behind the hero badge. */
const Ripple = memo(function Ripple({ color, size, delay = 0 }: { color: string; size: number; delay?: number }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.sequence([
      Animated.delay(delay),
      Animated.loop(
        Animated.timing(v, { toValue: 1, duration: 2200, easing: Easing.out(Easing.quad), useNativeDriver: true })
      ),
    ]);
    loop.start();
    return () => loop.stop();
  }, [v, delay]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 2,
        borderColor: color,
        opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.55, 0] }),
        transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.9] }) }],
      }}
    />
  );
});

/** Glowing icon badge; springs in whenever `iconKey` changes. */
const HeroBadge = memo(function HeroBadge({
  isDark,
  icon,
  size = 58,
}: {
  isDark: boolean;
  icon: IconName;
  size?: number;
}) {
  const p = eventSheetPalette(isDark);
  const pop = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    pop.setValue(0.4);
    Animated.spring(pop, { toValue: 1, friction: 4.5, tension: 120, useNativeDriver: true }).start();
  }, [icon, pop]);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Ripple color={p.floatIcon} size={size} />
      <Ripple color={p.floatIcon} size={size} delay={1100} />
      <Animated.View
        style={{
          width: size,
          height: size,
          borderRadius: size * 0.34,
          overflow: 'hidden',
          transform: [
            { scale: pop },
            { rotate: pop.interpolate({ inputRange: [0.4, 1], outputRange: ['-25deg', '0deg'] }) },
          ],
          shadowColor: '#16A34A',
          shadowOpacity: 0.35,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 5 },
          elevation: 6,
        }}
      >
        <LinearGradient
          colors={['#50C878', '#0F766E']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.badgeFill}
        >
          <Ionicons name={icon} size={size * 0.5} color="#FFFFFF" />
        </LinearGradient>
      </Animated.View>
    </View>
  );
});

function CloseButton({
  isDark,
  onPress,
  disabled,
}: {
  isDark: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  const p = eventSheetPalette(isDark);
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      hitSlop={10}
      style={[styles.close, { backgroundColor: p.closeBg, borderColor: p.iconTileBorder }]}
      accessibilityRole="button"
      accessibilityLabel="Close"
    >
      <Ionicons name="close" size={18} color={p.closeIcon} />
    </TouchableOpacity>
  );
}

/** Decorative bobbing icons scattered across the band. */
function HeaderDecor({ isDark, icons }: { isDark: boolean; icons: IconName[] }) {
  const p = eventSheetPalette(isDark);
  const slots = [
    { style: { right: 70, top: 10 }, size: 18, delay: 0, duration: 1900 },
    { style: { right: 22, top: 56 }, size: 15, delay: 400, duration: 2300 },
    { style: { right: 100, bottom: 8 }, size: 14, delay: 800, duration: 2100 },
    { style: { right: 150, top: 14 }, size: 12, delay: 1200, duration: 2500 },
  ];
  return (
    <>
      <View pointerEvents="none" style={[styles.glow, { backgroundColor: p.glow }]} />
      {slots.map((s, i) => (
        <FloatingIcon
          key={`${icons[i % icons.length]}-${i}`}
          name={icons[i % icons.length]}
          color={p.floatIcon}
          size={s.size}
          style={s.style}
          delay={s.delay}
          duration={s.duration}
        />
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Create-event hero                                                   */
/* ------------------------------------------------------------------ */

const CREATE_STEPS: { icon: IconName; title: string }[] = [
  { icon: 'calendar', title: 'Set the stage' },
  { icon: 'people', title: 'Open the doors' },
  { icon: 'trophy', title: 'Game on' },
];

type HeroProps = {
  isDark: boolean;
  ink: string;
  editing: boolean;
  step: number;
  onClose: () => void;
  closeDisabled?: boolean;
};

/** Icon-led header for the create / edit event wizard. */
export const EventCreateHero = memo(function EventCreateHero({
  isDark,
  ink,
  editing,
  step,
  onClose,
  closeDisabled,
}: HeroProps) {
  const p = eventSheetPalette(isDark);
  const cfg = CREATE_STEPS[Math.min(Math.max(step, 0), CREATE_STEPS.length - 1)];
  const fade = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [step, fade]);

  return (
    <LinearGradient colors={p.header} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.band, styles.heroBand]}>
      <HeaderDecor isDark={isDark} icons={['sparkles', 'star', 'ribbon', 'ticket']} />
      <View style={styles.row}>
        <HeroBadge isDark={isDark} icon={cfg.icon} />
        <Animated.View
          style={[
            styles.titleCol,
            {
              opacity: fade,
              transform: [{ translateX: fade.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
            },
          ]}
        >
          <View style={[styles.eyebrowChip, { backgroundColor: p.iconTileBg, borderColor: p.iconTileBorder }]}>
            <Ionicons name={editing ? 'create' : 'add-circle'} size={12} color={p.eyebrow} />
            <Text style={[styles.eyebrowChipText, { color: p.eyebrow }]}>{editing ? 'Edit' : 'New'}</Text>
          </View>
          <Text style={[styles.heroTitle, { color: isDark ? '#FFFFFF' : ink }]} numberOfLines={1}>
            {cfg.title}
          </Text>
        </Animated.View>
        <CloseButton isDark={isDark} onPress={onClose} disabled={closeDisabled} />
      </View>
    </LinearGradient>
  );
});

/* ------------------------------------------------------------------ */
/* Generic sheet header (manage / register / team)                     */
/* ------------------------------------------------------------------ */

type HeaderProps = {
  isDark: boolean;
  icon: IconName;
  eyebrow: string;
  title: string;
  subtitle?: string;
  ink: string;
  onClose: () => void;
  closeDisabled?: boolean;
  decor?: IconName[];
};

function EventSheetHeader({
  isDark,
  icon,
  eyebrow,
  title,
  subtitle,
  ink,
  onClose,
  closeDisabled,
  decor = ['sparkles', 'star', 'trophy', 'ribbon'],
}: HeaderProps) {
  const p = eventSheetPalette(isDark);
  return (
    <LinearGradient colors={p.header} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.band}>
      <HeaderDecor isDark={isDark} icons={decor} />
      <View style={styles.row}>
        <HeroBadge isDark={isDark} icon={icon} size={50} />
        <View style={styles.titleCol}>
          <Text style={[styles.eyebrow, { color: p.eyebrow }]} numberOfLines={1}>
            {eyebrow}
          </Text>
          <Text style={[styles.title, { color: isDark ? '#FFFFFF' : ink }]} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={[styles.subtitle, { color: p.subtitle }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
        <CloseButton isDark={isDark} onPress={onClose} disabled={closeDisabled} />
      </View>
    </LinearGradient>
  );
}

/* ------------------------------------------------------------------ */
/* Stepper                                                             */
/* ------------------------------------------------------------------ */

const STEP_ICONS: IconName[] = ['calendar-outline', 'people-outline', 'trophy-outline'];

function StepDot({
  isDark,
  icon,
  active,
  done,
  muted,
}: {
  isDark: boolean;
  icon: IconName;
  active: boolean;
  done: boolean;
  muted: string;
}) {
  const p = eventSheetPalette(isDark);
  const scale = useRef(new Animated.Value(active ? 1.12 : 1)).current;
  useEffect(() => {
    Animated.spring(scale, { toValue: active ? 1.12 : 1, friction: 5, tension: 140, useNativeDriver: true }).start();
  }, [active, scale]);
  const filled = active || done;
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      {active ? <Ripple color={p.floatIcon} size={38} /> : null}
      <View
        style={[
          styles.stepDot,
          filled ? { backgroundColor: p.accent } : { backgroundColor: p.stepIdleBg },
          active ? { borderWidth: 3, borderColor: p.tintStrong } : null,
        ]}
      >
        <Ionicons name={done ? 'checkmark' : icon} size={done ? 18 : 17} color={filled ? '#fff' : muted} />
      </View>
    </Animated.View>
  );
}

type StepsProps = {
  isDark: boolean;
  steps: readonly string[];
  current: number;
  muted: string;
  onPressStep: (index: number) => void;
};

/** Icon stepper; the connecting line fills as you advance. */
export function EventWizardSteps({ isDark, steps, current, muted, onPressStep }: StepsProps) {
  const p = eventSheetPalette(isDark);
  const progress = useRef(new Animated.Value(0)).current;
  const [width, setWidth] = useState(0);
  const last = Math.max(steps.length - 1, 1);

  useEffect(() => {
    Animated.timing(progress, {
      toValue: current / last,
      duration: 380,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [current, last, progress]);

  const inset = width ? width / (steps.length * 2) : 0;
  const trackWidth = Math.max(width - inset * 2, 0);

  return (
    <View style={styles.steps} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {trackWidth > 0 ? (
        <>
          <View style={[styles.track, { left: inset, width: trackWidth, backgroundColor: p.stepLine }]} />
          <Animated.View
            style={[
              styles.track,
              {
                left: inset,
                backgroundColor: p.accent,
                width: progress.interpolate({ inputRange: [0, 1], outputRange: [0, trackWidth] }),
              },
            ]}
          />
        </>
      ) : null}
      {steps.map((label, idx) => {
        const active = current === idx;
        const done = current > idx;
        return (
          <TouchableOpacity
            key={label}
            style={styles.stepItem}
            activeOpacity={0.8}
            onPress={() => onPressStep(idx)}
            accessibilityRole="button"
            accessibilityLabel={`Step ${idx + 1}: ${label}`}
            accessibilityState={{ selected: active }}
          >
            <StepDot
              isDark={isDark}
              icon={STEP_ICONS[idx % STEP_ICONS.length]}
              active={active}
              done={done}
              muted={muted}
            />
            <Text
              style={[
                styles.stepLabel,
                { color: active || done ? p.accentText : muted, fontWeight: active ? '800' : '600' },
              ]}
            >
              {label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export default memo(EventSheetHeader);

const styles = StyleSheet.create({
  band: {
    marginHorizontal: -SHEET_PADDING,
    marginTop: -SHEET_PADDING,
    paddingHorizontal: SHEET_PADDING,
    paddingTop: SHEET_PADDING,
    paddingBottom: 14,
    marginBottom: 12,
    overflow: 'hidden',
  },
  heroBand: { paddingTop: SHEET_PADDING + 2, paddingBottom: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  floating: { position: 'absolute' },
  glow: {
    position: 'absolute',
    width: 170,
    height: 170,
    borderRadius: 85,
    right: -40,
    top: -60,
  },
  badgeFill: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  titleCol: { flex: 1, minWidth: 0 },
  eyebrow: { fontSize: 10.5, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  eyebrowChip: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: StyleSheet.hairlineWidth,
  },
  eyebrowChipText: { fontSize: 10.5, fontWeight: '800', letterSpacing: 1.1, textTransform: 'uppercase' },
  heroTitle: { fontSize: 24, fontWeight: '900', letterSpacing: -0.7, marginTop: 6 },
  title: { fontSize: 21, fontWeight: '800', letterSpacing: -0.5, marginTop: 1 },
  subtitle: { fontSize: 12, marginTop: 2 },
  close: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  steps: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 16,
    paddingTop: 2,
  },
  track: { position: 'absolute', top: 20, height: 3, borderRadius: 2 },
  stepItem: { flex: 1, alignItems: 'center' },
  stepDot: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepLabel: { fontSize: 11, marginTop: 6, letterSpacing: 0.2 },
});
