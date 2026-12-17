import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';

type AuthOtpSlotsProps = {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  success?: boolean;
  disabled?: boolean;
};

const OTP_LENGTH = 6;
const SCREEN_WIDTH = Dimensions.get('window').width;
const SLOT_WIDTH = Math.max(40, Math.min(48, Math.floor((SCREEN_WIDTH - 112) / OTP_LENGTH)));
const SLOT_HEIGHT = SLOT_WIDTH + 10;

export default function AuthOtpSlots({
  value,
  onChange,
  error,
  success,
  disabled,
}: AuthOtpSlotsProps) {
  const { theme, isDark } = useTheme();
  const inputRefs = useRef<Array<{ focus: () => void } | null>>([]);
  const shake = useRef(new Animated.Value(0)).current;
  const [focusedIndex, setFocusedIndex] = useState(0);

  const digits = value.replace(/\D/g, '').slice(0, OTP_LENGTH).split('');
  while (digits.length < OTP_LENGTH) digits.push('');

  useEffect(() => {
    if (!error) return;
    shake.setValue(0);
    Animated.sequence([
      Animated.timing(shake, { toValue: 1, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -1, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 1, duration: 50, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 50, useNativeDriver: true }),
    ]).start();
  }, [error, shake]);

  const applyDigits = (next: string) => {
    onChange(next.replace(/\D/g, '').slice(0, OTP_LENGTH));
  };

  const handleChange = (text: string, index: number) => {
    const cleaned = text.replace(/\D/g, '');
    if (cleaned.length > 1) {
      applyDigits(cleaned);
      const focusAt = Math.min(cleaned.length, OTP_LENGTH - 1);
      inputRefs.current[focusAt]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = cleaned.slice(-1);
    applyDigits(next.join(''));
    if (cleaned && index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyPress = (key: string, index: number) => {
    if (key === 'Backspace' && !digits[index] && index > 0) {
      const next = [...digits];
      next[index - 1] = '';
      applyDigits(next.join(''));
      inputRefs.current[index - 1]?.focus();
    }
  };

  const translateX = shake.interpolate({
    inputRange: [-1, 1],
    outputRange: [-8, 8],
  });

  return (
    <View style={styles.wrap}>
      <Animated.View style={[styles.row, { transform: [{ translateX }] }]}>
        {digits.map((digit, index) => {
          const filled = Boolean(digit);
          const focused = focusedIndex === index;
          return (
            <TextInput
              key={index}
              ref={(ref) => {
                inputRefs.current[index] = ref as unknown as { focus: () => void } | null;
              }}
              value={digit}
              editable={!disabled}
              onChangeText={(text) => handleChange(text, index)}
              onKeyPress={({ nativeEvent }) => handleKeyPress(nativeEvent.key, index)}
              onFocus={() => setFocusedIndex(index)}
              keyboardType="number-pad"
              textContentType={index === 0 ? 'oneTimeCode' : 'none'}
              autoComplete={index === 0 ? 'sms-otp' : 'off'}
              maxLength={index === 0 ? OTP_LENGTH : 1}
              selectTextOnFocus
              autoFocus={index === 0}
              accessibilityLabel={`Digit ${index + 1} of ${OTP_LENGTH}`}
              style={[
                styles.slot,
                {
                  color: theme.colors.text,
                  backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : '#F4F7FA',
                  borderColor: error
                    ? theme.colors.error
                    : success
                      ? theme.colors.success
                      : focused
                        ? theme.colors.secondary
                        : filled
                          ? isDark
                            ? 'rgba(56, 189, 248, 0.45)'
                            : 'rgba(28, 115, 180, 0.35)'
                          : theme.colors.border,
                },
                success && { backgroundColor: isDark ? 'rgba(80, 200, 120, 0.12)' : 'rgba(80, 200, 120, 0.10)' },
              ]}
            />
          );
        })}
      </Animated.View>
      {error ? <Text style={[styles.error, { color: theme.colors.error }]}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    alignItems: 'center',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
  },
  slot: {
    width: SLOT_WIDTH,
    height: SLOT_HEIGHT,
    borderWidth: 1.5,
    borderRadius: 14,
    textAlign: 'center',
    fontSize: SLOT_WIDTH >= 46 ? 22 : 20,
    fontWeight: '600',
  },
  error: {
    marginTop: 12,
    fontSize: 13,
    textAlign: 'center',
  },
});
