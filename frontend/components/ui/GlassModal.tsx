import React from 'react';
import {
  View,
  StyleSheet,
  Modal,
  Pressable,
  ViewProps,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../context/ThemeContext';
import Animated, { SlideInDown, SlideOutDown } from 'react-native-reanimated';

export interface GlassModalProps extends ViewProps {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  /** Minimum sheet height as a fraction of the window (0–1). Default 0.42 */
  minHeightRatio?: number;
}

/**
 * Bottom sheet modal used for Likes, Shorts actions, etc.
 * Opaque sheet + dimmed backdrop so content stays readable and isn't washed out.
 */
export const GlassModal = ({
  visible,
  onClose,
  children,
  style,
  minHeightRatio = 0.42,
  ...props
}: GlassModalProps) => {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const minSheetHeight = Math.round(windowHeight * Math.min(0.85, Math.max(0.28, minHeightRatio)));
  const sheetBg = isDark ? theme.colors.surface : '#FFFFFF';
  const hairline = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.08)';

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.root}
      >
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityLabel="Dismiss"
          accessibilityRole="button"
        />
        <Animated.View
          entering={SlideInDown.duration(280)}
          exiting={SlideOutDown.duration(200)}
          style={[
            styles.sheet,
            {
              backgroundColor: sheetBg,
              borderColor: hairline,
              minHeight: minSheetHeight,
              maxHeight: Math.round(windowHeight * 0.88),
              paddingBottom: Math.max(insets.bottom, 16),
            },
            style,
          ]}
          {...props}
        >
          <View
            style={[
              styles.handle,
              { backgroundColor: isDark ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.18)' },
            ]}
          />
          <View style={styles.innerContent}>{children}</View>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  sheet: {
    width: '100%',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 4,
  },
  innerContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
    flexGrow: 1,
  },
});
