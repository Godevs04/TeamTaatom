import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Modal,
  Animated,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../context/ThemeContext';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';

interface CustomAlertProps {
  visible: boolean;
  title: string;
  message: string;
  type?: 'success' | 'error' | 'warning' | 'info';
  showCancel?: boolean;
  confirmText?: string;
  cancelText?: string;
  onConfirm?: () => void;
  onCancel?: () => void;
  onClose?: () => void;
}

export default function CustomAlert({
  visible,
  title,
  message,
  type = 'info',
  showCancel = true,
  confirmText = 'OK',
  cancelText = 'Cancel',
  onConfirm,
  onCancel,
  onClose,
}: CustomAlertProps) {
  const { theme, isDark } = useTheme();
  const [scaleValue] = React.useState(new Animated.Value(0.96));
  const [fadeValue] = React.useState(new Animated.Value(0));

  React.useEffect(() => {
    if (visible) {
      scaleValue.setValue(0.96);
      fadeValue.setValue(0);
      Animated.parallel([
        Animated.spring(scaleValue, {
          toValue: 1,
          useNativeDriver: true,
          tension: 78,
          friction: 11,
        }),
        Animated.timing(fadeValue, {
          toValue: 1,
          duration: 180,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      scaleValue.setValue(0.96);
      fadeValue.setValue(0);
    }
  }, [visible, scaleValue, fadeValue]);

  const tone = (() => {
    switch (type) {
      case 'success':
        return {
          icon: 'checkmark' as const,
          iconColor: '#0F6E8C',
          badge: isDark ? 'rgba(56, 189, 248, 0.14)' : 'rgba(28, 115, 180, 0.10)',
          ring: isDark ? 'rgba(56, 189, 248, 0.28)' : 'rgba(28, 115, 180, 0.16)',
        };
      case 'error':
        return {
          icon: 'close' as const,
          iconColor: '#C2413A',
          badge: isDark ? 'rgba(248, 113, 113, 0.14)' : 'rgba(194, 65, 58, 0.10)',
          ring: isDark ? 'rgba(248, 113, 113, 0.28)' : 'rgba(194, 65, 58, 0.16)',
        };
      case 'warning':
        return {
          icon: 'alert' as const,
          iconColor: '#B45309',
          badge: isDark ? 'rgba(251, 191, 36, 0.14)' : 'rgba(180, 83, 9, 0.10)',
          ring: isDark ? 'rgba(251, 191, 36, 0.28)' : 'rgba(180, 83, 9, 0.16)',
        };
      default:
        return {
          icon: 'information' as const,
          iconColor: '#1C73B4',
          badge: isDark ? 'rgba(56, 189, 248, 0.14)' : 'rgba(28, 115, 180, 0.10)',
          ring: isDark ? 'rgba(56, 189, 248, 0.28)' : 'rgba(28, 115, 180, 0.16)',
        };
    }
  })();

  const messageParts = message
    .split(/\n\n+/)
    .map((part) => part.replace(/^📧\s*/, '').trim())
    .filter(Boolean);

  const handleConfirm = () => {
    if (onConfirm) {
      onConfirm();
    }
    if (onClose) {
      onClose();
    }
  };

  const handleCancel = () => {
    if (onCancel) {
      onCancel();
    }
    if (onClose) {
      onClose();
    }
  };

  const confirmIsDanger = type === 'error' && showCancel;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <BlurView
          intensity={isDark ? 42 : 28}
          tint={isDark ? 'dark' : 'light'}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            StyleSheet.absoluteFill,
            { backgroundColor: isDark ? 'rgba(6, 12, 22, 0.46)' : 'rgba(15, 23, 42, 0.22)' },
          ]}
        />

        <Animated.View
          style={[
            styles.alertContainer,
            {
              backgroundColor: isDark ? 'rgba(10, 18, 32, 0.96)' : 'rgba(255, 255, 255, 0.96)',
              borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.06)',
              opacity: fadeValue,
              transform: [{ scale: scaleValue }],
            },
          ]}
        >
          <View style={styles.contentWrapper}>
            <View style={styles.iconContainer}>
              <View
                style={[
                  styles.iconBadge,
                  {
                    backgroundColor: tone.badge,
                    borderColor: tone.ring,
                  },
                ]}
              >
                <Ionicons name={tone.icon} size={22} color={tone.iconColor} />
              </View>
            </View>

            {title ? (
              <Text style={[styles.title, { color: theme.colors.text }]}>
                {title}
              </Text>
            ) : null}

            {messageParts.map((part, index) => (
              <Text
                key={`${part}-${index}`}
                style={[
                  index === 0 ? styles.message : styles.hint,
                  { color: theme.colors.textSecondary },
                ]}
              >
                {part}
              </Text>
            ))}

            <View style={styles.buttonContainer}>
              {showCancel && (
                <TouchableOpacity
                  style={[
                    styles.cancelButton,
                    {
                      borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(15, 23, 42, 0.08)',
                      backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 23, 42, 0.03)',
                    },
                  ]}
                  onPress={handleCancel}
                  activeOpacity={0.75}
                  accessibilityRole="button"
                  accessibilityLabel={cancelText}
                >
                  <Text style={[styles.buttonText, { color: theme.colors.text }]}>
                    {cancelText}
                  </Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                style={styles.confirmButtonWrapper}
                onPress={handleConfirm}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityLabel={confirmText}
              >
                {confirmIsDanger ? (
                  <View style={[styles.confirmButtonGradient, styles.dangerButton]}>
                    <Text style={styles.confirmButtonText}>{confirmText}</Text>
                  </View>
                ) : (
                  <LinearGradient
                    colors={['#1C73B4', '#38BDF8']}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.confirmButtonGradient}
                  >
                    <Text style={styles.confirmButtonText}>{confirmText}</Text>
                  </LinearGradient>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 28,
  },
  alertContainer: {
    width: '100%',
    maxWidth: 332,
    borderRadius: 28,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 18 },
    shadowOpacity: 0.12,
    shadowRadius: 28,
    elevation: 8,
  },
  contentWrapper: {
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 20,
  },
  iconContainer: {
    alignItems: 'center',
    marginBottom: 16,
  },
  iconBadge: {
    width: 48,
    height: 48,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },
  title: {
    fontSize: 20,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 8,
    letterSpacing: -0.4,
  },
  message: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 21,
    marginBottom: 8,
  },
  hint: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 8,
  },
  buttonContainer: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  confirmButtonWrapper: {
    flex: 1,
    height: 50,
    borderRadius: 16,
    overflow: 'hidden',
  },
  confirmButtonGradient: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dangerButton: {
    backgroundColor: '#C2413A',
  },
  confirmButtonText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '600',
    letterSpacing: -0.1,
  },
  cancelButton: {
    flex: 1,
    borderWidth: 1,
    height: 50,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '600',
  },
});
