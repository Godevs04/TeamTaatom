import React, { useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  Pressable,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../context/ThemeContext';
import { GlassButton } from './ui/GlassButton';
import { getStoreLabel } from '../services/storeReviewService';

type StoreReviewModalProps = {
  visible: boolean;
  onRate: () => void;
  onTryLater: () => void;
  onCancel: () => void;
  rating?: boolean;
};

/**
 * Soft-ask before the system App Store / Play Store review sheet.
 * Rate → native review · Try later → 24h · Cancel → 7 days.
 */
export default function StoreReviewModal({
  visible,
  onRate,
  onTryLater,
  onCancel,
  rating = false,
}: StoreReviewModalProps) {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const progress = useSharedValue(0);
  const storeLabel = getStoreLabel();
  const isIos = Platform.OS === 'ios';

  useEffect(() => {
    if (!visible) {
      progress.value = 0;
      return;
    }
    progress.value = 0;
    progress.value = withTiming(1, { duration: 420, easing: Easing.out(Easing.cubic) });
  }, [visible, progress]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 1], [0, 1]),
  }));

  const cardStyle = useAnimatedStyle(() => {
    const translateY = interpolate(progress.value, [0, 1], [28, 0]);
    const scale = interpolate(progress.value, [0, 1], [0.94, 1]);
    return {
      opacity: interpolate(progress.value, [0, 0.4, 1], [0, 0.9, 1]),
      transform: [{ translateY }, { scale }] as [
        { translateY: number },
        { scale: number },
      ],
    };
  });

  const accent = theme.colors.primary;
  const starColor = isDark ? '#FBBF24' : '#F59E0B';

  return (
    <Modal
      visible={visible}
      animationType="none"
      transparent
      statusBarTranslucent
      onRequestClose={onCancel}
    >
      <View style={[styles.root, { paddingBottom: Math.max(insets.bottom, 20) }]}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onTryLater} accessibilityLabel="Dismiss" />
        </Animated.View>

        <Animated.View
          style={[
            styles.card,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
              shadowColor: isDark ? '#000' : accent,
            },
            cardStyle,
          ]}
        >
          <LinearGradient
            colors={
              isDark
                ? ['rgba(56,189,248,0.16)', 'transparent']
                : ['rgba(28,115,180,0.12)', 'transparent']
            }
            start={{ x: 0.1, y: 0 }}
            end={{ x: 0.9, y: 1 }}
            style={styles.glow}
          />

          <View style={[styles.iconRing, { borderColor: accent + '33', backgroundColor: accent + '14' }]}>
            <Ionicons
              name={isIos ? 'logo-apple' : 'logo-google'}
              size={28}
              color={accent}
            />
          </View>

          <View style={styles.starsRow} accessibilityElementsHidden>
            {[0, 1, 2, 3, 4].map((i) => (
              <Ionicons
                key={i}
                name="star"
                size={18}
                color={starColor}
                style={{ marginHorizontal: 2, opacity: 0.95 - i * 0.04 }}
              />
            ))}
          </View>

          <Text style={[styles.title, { color: theme.colors.text }]}>Enjoying Taatom?</Text>
          <Text style={[styles.body, { color: theme.colors.textSecondary }]}>
            A quick {storeLabel} review helps fellow travelers find us — it only takes a moment.
          </Text>

          <GlassButton
            variant="primary"
            title={rating ? 'Opening…' : `Rate on the ${storeLabel}`}
            onPress={onRate}
            loading={rating}
            disabled={rating}
            style={{ width: '100%', marginTop: 8 }}
          />

          <GlassButton
            variant="secondary"
            title="Try later"
            onPress={onTryLater}
            disabled={rating}
            style={{ width: '100%', marginTop: 10 }}
          />

          <Pressable
            onPress={onCancel}
            disabled={rating}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            style={styles.cancelHit}
          >
            <Text style={[styles.cancelText, { color: theme.colors.textSecondary }]}>Cancel</Text>
          </Pressable>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 22,
  },
  backdrop: {
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  card: {
    borderRadius: 24,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 22,
    paddingTop: 28,
    paddingBottom: 18,
    overflow: 'hidden',
    shadowOpacity: 0.18,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 10,
  },
  glow: {
    ...StyleSheet.absoluteFill,
  },
  iconRing: {
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 14,
  },
  starsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginBottom: 14,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
    letterSpacing: -0.3,
    marginBottom: 8,
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
    marginBottom: 18,
    paddingHorizontal: 4,
  },
  cancelHit: {
    alignSelf: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  cancelText: {
    fontSize: 14,
    fontWeight: '500',
  },
});
