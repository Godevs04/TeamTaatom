import React, { useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  Image,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Linking,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import type { BrandCampaignPayload } from '../services/brandCampaignService';

type Theme = {
  label: string;
  layout: string;
  accent: string;
  ink: string;
  paper: string;
  muted: string;
  rule: string;
  ctaBg: string;
  ctaText: string;
  serif: boolean;
  glow: [string, string];
};

const THEMES: Record<string, Theme> = {
  birthday: {
    label: 'Birthday',
    layout: 'letter',
    accent: '#8B5A2B',
    ink: '#1C1410',
    paper: '#F7F1E8',
    muted: '#6B5E54',
    rule: '#C4A574',
    ctaBg: '#1C1410',
    ctaText: '#F7F1E8',
    serif: true,
    glow: ['rgba(196,165,116,0.45)', 'rgba(42,33,28,0.85)'],
  },
  celebration: {
    label: 'Celebration',
    layout: 'editorial',
    accent: '#9A3412',
    ink: '#1C1917',
    paper: '#FFFAF5',
    muted: '#78716C',
    rule: '#EA580C',
    ctaBg: '#9A3412',
    ctaText: '#FFFFFF',
    serif: true,
    glow: ['rgba(234,88,12,0.35)', 'rgba(28,25,23,0.75)'],
  },
  brand: {
    label: 'Product update',
    layout: 'product',
    accent: '#00684A',
    ink: '#001E2B',
    paper: '#FFFFFF',
    muted: '#5C6C75',
    rule: '#00684A',
    ctaBg: '#00684A',
    ctaText: '#FFFFFF',
    serif: false,
    glow: ['rgba(0,104,74,0.4)', 'rgba(0,30,43,0.8)'],
  },
  new_year: {
    label: 'New Year',
    layout: 'noir',
    accent: '#D4AF37',
    ink: '#F5F5F4',
    paper: '#141210',
    muted: '#A8A29E',
    rule: '#D4AF37',
    ctaBg: '#D4AF37',
    ctaText: '#141210',
    serif: true,
    glow: ['rgba(212,175,55,0.35)', 'rgba(10,9,8,0.9)'],
  },
  milestone: {
    label: 'Milestone',
    layout: 'signal',
    accent: '#0F766E',
    ink: '#0F172A',
    paper: '#FFFFFF',
    muted: '#64748B',
    rule: '#14B8A6',
    ctaBg: '#0F172A',
    ctaText: '#FFFFFF',
    serif: false,
    glow: ['rgba(20,184,166,0.35)', 'rgba(15,23,42,0.75)'],
  },
  custom: {
    label: 'Note',
    layout: 'minimal',
    accent: '#475569',
    ink: '#0F172A',
    paper: '#FFFFFF',
    muted: '#64748B',
    rule: '#94A3B8',
    ctaBg: '#0F172A',
    ctaText: '#FFFFFF',
    serif: false,
    glow: ['rgba(148,163,184,0.35)', 'rgba(15,23,42,0.75)'],
  },
};

type Props = {
  campaign: BrandCampaignPayload;
  visible: boolean;
  onDismiss: () => void;
};

export default function BrandCampaignModal({ campaign, visible, onDismiss }: Props) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const progress = useSharedValue(0);
  const theme = THEMES[campaign.category] || THEMES.custom;
  const isNoir = theme.layout === 'noir';
  const isEditorial = theme.layout === 'editorial';
  const isProduct = theme.layout === 'product';
  const insetHero = theme.layout === 'letter' || theme.layout === 'signal';

  useEffect(() => {
    if (!visible) {
      progress.value = 0;
      return;
    }
    progress.value = 0;
    progress.value = withTiming(1, { duration: 520, easing: Easing.out(Easing.cubic) });
  }, [visible, progress, campaign._id]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 1], [0, 1]),
  }));

  const sheetStyle = useAnimatedStyle(() => {
    const translateY = interpolate(progress.value, [0, 1], [36, 0]);
    const scale = interpolate(progress.value, [0, 1], [0.92, 1]);
    return {
      opacity: interpolate(progress.value, [0, 0.35, 1], [0, 0.85, 1]),
      // Explicit tuple avoids RN transform MaximumOneOf widening (scale?: undefined).
      transform: [{ translateY }, { scale }] as [
        { translateY: number },
        { scale: number },
      ],
    };
  });

  const glowStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 1], [0, 0.9]),
    transform: [{ scale: interpolate(progress.value, [0, 1], [0.7, 1.05]) }],
  }));

  const openCta = async () => {
    const url = campaign.ctaUrl?.trim();
    if (!url) return;
    try {
      const can = await Linking.canOpenURL(url);
      if (can) await Linking.openURL(url);
    } catch {
      /* ignore */
    }
  };

  return (
    <Modal visible={visible} animationType="none" transparent onRequestClose={onDismiss}>
      <View style={[styles.root, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }]}>
        <Animated.View style={[StyleSheet.absoluteFill, backdropStyle]}>
          <LinearGradient colors={theme.glow} style={StyleSheet.absoluteFill} />
          <Pressable style={StyleSheet.absoluteFill} onPress={onDismiss} accessibilityLabel="Dismiss" />
        </Animated.View>

        <Animated.View style={[styles.glowOrb, glowStyle, { backgroundColor: theme.accent }]} />

        <Animated.View
          style={[
            styles.sheet,
            {
              backgroundColor: theme.paper,
              maxHeight: height * 0.88,
              borderColor: isNoir ? '#2A2622' : 'rgba(255,255,255,0.35)',
              borderLeftWidth: isEditorial ? 4 : StyleSheet.hairlineWidth,
              borderLeftColor: isEditorial ? theme.rule : undefined,
            },
            sheetStyle,
          ]}
        >
          {isProduct ? (
            <Animated.View entering={FadeIn.duration(400)} style={{ backgroundColor: theme.ink }}>
              <Text style={styles.productLogo}>Taatom</Text>
              <LinearGradient
                colors={[theme.accent, `${theme.accent}00`]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.productStripe}
              />
            </Animated.View>
          ) : null}

          {campaign.heroImageUrl ? (
            <Animated.View entering={FadeIn.delay(80).duration(500)}>
              <Image
                source={{ uri: campaign.heroImageUrl }}
                style={[styles.hero, insetHero ? styles.heroInset : null]}
                resizeMode="cover"
              />
            </Animated.View>
          ) : !isProduct ? (
            <Animated.View
              entering={FadeInUp.delay(60).duration(400)}
              style={[
                styles.decorativeRule,
                {
                  backgroundColor: theme.rule,
                  alignSelf: isNoir ? 'center' : 'flex-start',
                  marginLeft: isNoir ? 0 : 22,
                },
              ]}
            />
          ) : (
            <View
              style={[
                styles.softWash,
                { backgroundColor: `${theme.accent}18` },
              ]}
            />
          )}

          <ScrollView contentContainerStyle={styles.body} bounces={false} showsVerticalScrollIndicator={false}>
            {campaign.avatarImageUrl ? (
              <Animated.Image
                entering={FadeInDown.delay(120).springify().damping(14)}
                source={{ uri: campaign.avatarImageUrl }}
                style={[
                  styles.avatar,
                  campaign.heroImageUrl && !insetHero ? styles.avatarOverlap : null,
                  { borderColor: theme.paper, alignSelf: isNoir ? 'center' : 'flex-start' },
                ]}
              />
            ) : null}

            <Animated.Text
              entering={FadeInUp.delay(140).duration(420)}
              style={[styles.eyebrow, { color: theme.accent, textAlign: isNoir ? 'center' : 'left' }]}
            >
              {theme.label}
            </Animated.Text>
            <Animated.Text
              entering={FadeInUp.delay(200).duration(450)}
              style={[
                styles.headline,
                theme.serif ? styles.headlineSerif : styles.headlineSans,
                { color: theme.ink, textAlign: isNoir ? 'center' : 'left' },
              ]}
            >
              {campaign.headline}
            </Animated.Text>
            <Animated.Text
              entering={FadeInUp.delay(260).duration(450)}
              style={[styles.copy, { color: theme.muted, textAlign: isNoir ? 'center' : 'left' }]}
            >
              {campaign.body}
            </Animated.Text>

            <Animated.View entering={FadeInUp.delay(320).duration(450)} style={styles.actions}>
              {campaign.ctaLabel && campaign.ctaUrl ? (
                <TouchableOpacity
                  style={[styles.primary, { backgroundColor: theme.ctaBg }]}
                  onPress={openCta}
                  activeOpacity={0.88}
                >
                  <Text style={[styles.primaryText, { color: theme.ctaText }]}>{campaign.ctaLabel}</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity
                style={[
                  styles.secondary,
                  {
                    borderColor: isNoir ? '#3F3A36' : 'rgba(15,23,42,0.12)',
                    backgroundColor: isNoir ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.7)',
                  },
                ]}
                onPress={onDismiss}
                activeOpacity={0.85}
              >
                <Text style={[styles.secondaryText, { color: theme.ink }]}>Dismiss</Text>
              </TouchableOpacity>
            </Animated.View>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 18,
  },
  glowOrb: {
    position: 'absolute',
    alignSelf: 'center',
    top: '28%',
    width: 220,
    height: 220,
    borderRadius: 110,
    opacity: 0.35,
  },
  sheet: {
    borderRadius: 22,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    zIndex: 2,
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 18 },
    elevation: 16,
  },
  productLogo: {
    color: '#fff',
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.4,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
  },
  productStripe: {
    height: 3,
  },
  hero: {
    width: '100%',
    height: 176,
  },
  heroInset: {
    marginTop: 18,
    marginHorizontal: 18,
    width: undefined,
    alignSelf: 'stretch',
    height: 152,
    borderRadius: 12,
  },
  decorativeRule: {
    height: 2,
    width: 52,
    marginTop: 22,
    borderRadius: 2,
  },
  softWash: {
    height: 72,
    width: '100%',
  },
  body: {
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 28,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 3,
    marginBottom: 14,
  },
  avatarOverlap: {
    marginTop: -38,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1.6,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
  headline: {
    fontSize: 28,
    lineHeight: 34,
    marginBottom: 12,
  },
  headlineSerif: {
    fontWeight: '400',
  },
  headlineSans: {
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  copy: {
    fontSize: 15,
    lineHeight: 24,
    marginBottom: 24,
  },
  actions: {
    gap: 10,
  },
  primary: {
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
  },
  primaryText: {
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  secondary: {
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  secondaryText: {
    fontSize: 14,
    fontWeight: '600',
  },
});
