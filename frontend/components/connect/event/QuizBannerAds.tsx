import React, { memo, useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { ADMOB, isAdsEnabled } from '../../../constants/admob';
import { isAdsModuleLinked } from '../../../utils/adsModule';
import { QUIZ_BANNERS, QUIZ_BANNER_ROTATE_MS, type QuizBanner } from './eventUi';

type Props = {
  banners?: QuizBanner[];
  intervalMs?: number;
};

/**
 * Real AdMob banner on iOS and Android builds that include the ads module. Web,
 * Expo Go and ads-disabled builds keep the placeholder below. The AdMob component
 * is required lazily: importing the library without the native module linked
 * throws at load time.
 */
const QUIZ_BANNER_UNIT_ID: string =
  Platform.OS === 'ios' ? ADMOB.ios.quizBanner : Platform.OS === 'android' ? ADMOB.android.quizBanner : '';

const USE_ADMOB_BANNER =
  (Platform.OS === 'ios' || Platform.OS === 'android') &&
  isAdsEnabled() &&
  isAdsModuleLinked() &&
  !!QUIZ_BANNER_UNIT_ID;

/**
 * Placeholder banner ad slot. Owns its own timer + state so rotating creatives
 * never re-render (or remount) the quiz above it.
 */
function PlaceholderQuizBanner({ banners = QUIZ_BANNERS, intervalMs = QUIZ_BANNER_ROTATE_MS }: Props) {
  const [index, setIndex] = useState(0);
  const fade = useRef(new Animated.Value(1)).current;
  const count = banners.length;

  useEffect(() => {
    if (count < 2) return undefined;
    const id = setInterval(() => {
      Animated.timing(fade, { toValue: 0, duration: 220, useNativeDriver: true }).start(() => {
        setIndex((i) => (i + 1) % count);
        Animated.timing(fade, { toValue: 1, duration: 260, useNativeDriver: true }).start();
      });
    }, intervalMs);
    return () => clearInterval(id);
  }, [count, fade, intervalMs]);

  const banner = banners[index % Math.max(1, count)];
  if (!banner) return null;

  return (
    <View style={styles.frame} accessibilityLabel="Advertisement">
      <View style={styles.badge}>
        <Text style={styles.badgeText}>Advertisement</Text>
      </View>
      <Animated.View style={{ opacity: fade }}>
        <LinearGradient
          colors={banner.colors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.body}
        >
          <View style={styles.iconWrap}>
            <Ionicons name={banner.icon as keyof typeof Ionicons.glyphMap} size={26} color="#fff" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.title} numberOfLines={1}>
              {banner.title}
            </Text>
            <Text style={styles.sub} numberOfLines={1}>
              {banner.subtitle}
            </Text>
          </View>
          <TouchableOpacity activeOpacity={0.85} style={styles.cta} accessibilityRole="button">
            <Text style={styles.ctaText}>{banner.cta}</Text>
          </TouchableOpacity>
        </LinearGradient>
      </Animated.View>
      <View style={styles.dots}>
        {banners.map((b, i) => (
          <View
            key={b.id}
            style={[styles.dot, i === index % count ? styles.dotActive : null]}
          />
        ))}
      </View>
    </View>
  );
}

function QuizBannerAds(props: Props) {
  if (USE_ADMOB_BANNER) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const QuizAdMobBanner = require('./QuizAdMobBanner').default as React.ComponentType<{
      unitId?: string;
      refreshMs?: number;
    }>;
    return <QuizAdMobBanner unitId={QUIZ_BANNER_UNIT_ID} refreshMs={props.intervalMs} />;
  }
  return <PlaceholderQuizBanner {...props} />;
}

export default memo(QuizBannerAds);

const styles = StyleSheet.create({
  frame: {
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(34,226,122,0.55)',
    padding: 6,
    paddingTop: 12,
    backgroundColor: 'rgba(4,32,31,0.9)',
  },
  badge: {
    position: 'absolute',
    top: -9,
    alignSelf: 'center',
    backgroundColor: '#16A34A',
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 999,
    zIndex: 2,
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  body: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: '#fff', fontWeight: '800', fontSize: 14 },
  sub: { color: 'rgba(255,255,255,0.85)', fontSize: 11, marginTop: 1 },
  cta: {
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  ctaText: { color: '#0F172A', fontWeight: '800', fontSize: 12 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 4, marginTop: 6 },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
  dotActive: { backgroundColor: '#50C878', width: 12 },
});
