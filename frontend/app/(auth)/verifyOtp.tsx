import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Dimensions,
} from 'react-native';
import LoadingGlobe from '../../components/LoadingGlobe';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { verifyOTP, resendOTP } from '../../services/auth';
import AuthAtmosphere from '../../components/auth/AuthAtmosphere';
import AuthOtpSlots from '../../components/auth/AuthOtpSlots';

const { width: screenWidth } = Dimensions.get('window');
const isTablet = screenWidth >= 768;
const isWeb = Platform.OS === 'web';
const isIOS = Platform.OS === 'ios';

const getFontFamily = (weight: '400' | '500' | '600' | '700' | '800' = '400') => {
  if (isWeb) {
    return '"Poppins", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  }
  if (isIOS) {
    return 'System';
  }
  return 'Roboto';
};

type VerifyStatus = 'idle' | 'checking' | 'success' | 'error';

export default function VerifyOTPScreen() {
  const { theme, isDark } = useTheme();
  const styles = getStyles(theme, isDark);
  const router = useRouter();
  const params = useLocalSearchParams<{ email: string | string[] }>();
  const rawEmail = Array.isArray(params.email) ? params.email[0] : params.email;
  const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : rawEmail;
  const [otp, setOtp] = useState('');
  const [status, setStatus] = useState<VerifyStatus>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [resendLoading, setResendLoading] = useState(false);
  const [resendNote, setResendNote] = useState('');
  const [countdown, setCountdown] = useState(0);
  const submitLock = useRef(false);
  const lastSubmitted = useRef('');

  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [countdown]);

  const handleVerifyOTP = async (code: string) => {
    if (!email) {
      setStatus('error');
      setErrorMessage('Email not found. Please go back and try again.');
      return;
    }
    if (code.length !== 6 || submitLock.current || lastSubmitted.current === code) {
      return;
    }

    submitLock.current = true;
    lastSubmitted.current = code;
    setStatus('checking');
    setErrorMessage('');
    setResendNote('');

    try {
      await verifyOTP({ email, otp: code });
      setStatus('success');
      setTimeout(() => {
        router.push('/(auth)/signin');
      }, 1100);
    } catch (error: any) {
      submitLock.current = false;
      lastSubmitted.current = '';
      setStatus('error');
      setErrorMessage(error?.message || 'That code did not match. Please try again.');
    }
  };

  const handleOtpChange = (value: string) => {
    if (status === 'checking' || status === 'success') return;
    setOtp(value);
    if (status === 'error') {
      setStatus('idle');
      setErrorMessage('');
    }
    if (value.length === 6) {
      void handleVerifyOTP(value);
    }
  };

  const handleResendOTP = async () => {
    if (!email) {
      setStatus('error');
      setErrorMessage('Email not found. Please go back and try again.');
      return;
    }

    setResendLoading(true);
    try {
      await resendOTP(email);
      setCountdown(60);
      setOtp('');
      setStatus('idle');
      setErrorMessage('');
      submitLock.current = false;
      lastSubmitted.current = '';
      setResendNote('A new code is on its way. Please check your inbox and spam folder.');
    } catch (error: any) {
      setStatus('error');
      setErrorMessage(error?.message || 'Could not resend the code. Please try again.');
    } finally {
      setResendLoading(false);
    }
  };

  const statusCopy =
    status === 'checking'
      ? 'Checking your code securely…'
      : status === 'success'
        ? 'Verified. Taking you to sign in.'
        : resendNote;

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <AuthAtmosphere />
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.navBar}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={22} color={theme.colors.text} />
          </TouchableOpacity>
          <Text style={styles.navTitle}>Verify account</Text>
          <View style={styles.backButton} />
        </View>

        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : isWeb ? undefined : 'height'}
          style={styles.keyboardAvoid}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 20}
        >
          <ScrollView
            contentContainerStyle={styles.scrollContainer}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            bounces={!isWeb}
          >
            <View style={styles.contentContainer}>
              <View style={styles.iconWrap}>
                <LinearGradient
                  colors={
                    status === 'success'
                      ? ['#50C878', '#1C73B4']
                      : ['rgba(56,189,248,0.22)', 'rgba(28,115,180,0.28)']
                  }
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.iconCircle}
                >
                  <Ionicons
                    name={status === 'success' ? 'checkmark' : 'shield-checkmark-outline'}
                    size={28}
                    color="#FFFFFF"
                  />
                </LinearGradient>
              </View>

              <Text style={styles.title}>
                {status === 'success' ? 'You are verified' : 'Enter your code'}
              </Text>
              <Text style={styles.subtitle}>
                We sent a 6-digit code to
              </Text>
              <Text style={styles.email}>{email || 'your email'}</Text>
              <Text style={styles.hint}>
                If it is not in your inbox, take a look in spam. The code expires in 10 minutes.
              </Text>

              <AuthOtpSlots
                value={otp}
                onChange={handleOtpChange}
                error={status === 'error' ? errorMessage : undefined}
                success={status === 'success'}
                disabled={status === 'checking' || status === 'success'}
              />

              {statusCopy ? (
                <Text
                  style={[
                    styles.statusText,
                    status === 'success' && { color: theme.colors.success },
                    status === 'checking' && { color: theme.colors.secondary },
                  ]}
                >
                  {statusCopy}
                </Text>
              ) : null}

              <TouchableOpacity
                style={[
                  styles.verifyButton,
                  (otp.length !== 6 || status === 'checking' || status === 'success') &&
                    styles.verifyButtonDisabled,
                ]}
                onPress={() => {
                  lastSubmitted.current = '';
                  submitLock.current = false;
                  void handleVerifyOTP(otp);
                }}
                disabled={otp.length !== 6 || status === 'checking' || status === 'success'}
                accessibilityRole="button"
                accessibilityLabel="Verify account"
              >
                <LinearGradient
                  colors={status === 'success' ? ['#50C878', '#3EAA64'] : ['#1C73B4', '#38BDF8']}
                  style={StyleSheet.absoluteFill}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                />
                {status === 'checking' ? (
                  <LoadingGlobe color="#FFFFFF" />
                ) : (
                  <Text style={styles.verifyButtonText}>
                    {status === 'success' ? 'Verified' : 'Verify account'}
                  </Text>
                )}
              </TouchableOpacity>

              <View style={styles.resendContainer}>
                <Text style={styles.resendText}>Didn’t receive the code?</Text>
                <TouchableOpacity
                  onPress={handleResendOTP}
                  disabled={resendLoading || countdown > 0 || status === 'success'}
                  style={styles.resendButton}
                >
                  {resendLoading ? (
                    <LoadingGlobe size="small" color={theme.colors.secondary} />
                  ) : (
                    <Text
                      style={[
                        styles.resendButtonText,
                        countdown > 0 && styles.resendButtonTextDisabled,
                      ]}
                    >
                      {countdown > 0 ? `Resend in ${countdown}s` : 'Resend code'}
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </View>
  );
}

const getStyles = (theme: any, isDark: boolean) =>
  StyleSheet.create({
    container: {
      flex: 1,
    },
    safeArea: {
      flex: 1,
      zIndex: 1,
    },
    navBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingTop: Platform.OS === 'ios' ? 4 : 10,
      paddingBottom: 8,
    },
    backButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.05)',
    },
    navTitle: {
      flex: 1,
      fontSize: 16,
      fontFamily: getFontFamily('600'),
      fontWeight: '600',
      color: theme.colors.text,
      textAlign: 'center',
      letterSpacing: 0.2,
    },
    keyboardAvoid: {
      flex: 1,
    },
    scrollContainer: {
      flexGrow: 1,
      justifyContent: 'center',
      paddingHorizontal: isTablet ? 32 : 20,
      paddingVertical: 20,
      paddingBottom: 36,
    },
    contentContainer: {
      backgroundColor: isDark ? 'rgba(10, 18, 32, 0.82)' : 'rgba(255, 255, 255, 0.92)',
      borderRadius: 28,
      padding: isTablet ? 32 : 22,
      width: '100%',
      maxWidth: isWeb ? 440 : isTablet ? 520 : 440,
      alignSelf: 'center',
      borderWidth: 1,
      borderColor: isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.06)',
      ...(isWeb && {
        backdropFilter: 'blur(28px) saturate(160%)',
        boxShadow: isDark
          ? '0 24px 60px rgba(0,0,0,0.45)'
          : '0 24px 50px rgba(15,23,42,0.08)',
      } as any),
    },
    iconWrap: {
      alignItems: 'center',
      marginBottom: 18,
    },
    iconCircle: {
      width: 64,
      height: 64,
      borderRadius: 32,
      alignItems: 'center',
      justifyContent: 'center',
    },
    title: {
      fontSize: isTablet ? 30 : 26,
      fontFamily: getFontFamily('600'),
      fontWeight: '600',
      color: theme.colors.text,
      textAlign: 'center',
      letterSpacing: -0.4,
    },
    subtitle: {
      marginTop: 10,
      fontSize: 15,
      fontFamily: getFontFamily('400'),
      color: theme.colors.textSecondary,
      textAlign: 'center',
    },
    email: {
      marginTop: 4,
      fontSize: 15,
      fontFamily: getFontFamily('600'),
      fontWeight: '600',
      color: theme.colors.secondary,
      textAlign: 'center',
    },
    hint: {
      marginTop: 12,
      marginBottom: 24,
      fontSize: 13,
      lineHeight: 19,
      fontFamily: getFontFamily('400'),
      color: theme.colors.textSecondary,
      textAlign: 'center',
    },
    statusText: {
      marginTop: 14,
      fontSize: 13,
      lineHeight: 18,
      textAlign: 'center',
      color: theme.colors.textSecondary,
      fontFamily: getFontFamily('500'),
    },
    verifyButton: {
      marginTop: 22,
      borderRadius: 16,
      minHeight: 52,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
    },
    verifyButtonDisabled: {
      opacity: 0.55,
    },
    verifyButtonText: {
      color: '#FFFFFF',
      fontSize: 16,
      fontFamily: getFontFamily('600'),
      fontWeight: '600',
      letterSpacing: 0.2,
    },
    resendContainer: {
      alignItems: 'center',
      marginTop: 18,
    },
    resendText: {
      fontSize: 14,
      fontFamily: getFontFamily('400'),
      color: theme.colors.textSecondary,
      marginBottom: 4,
    },
    resendButton: {
      paddingVertical: 8,
      paddingHorizontal: 12,
    },
    resendButtonText: {
      fontSize: 14,
      fontFamily: getFontFamily('600'),
      color: theme.colors.secondary,
      fontWeight: '600',
    },
    resendButtonTextDisabled: {
      color: theme.colors.textSecondary,
    },
  });
