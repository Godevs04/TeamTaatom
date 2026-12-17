import React, { useState, useEffect, useRef } from "react";
import { View, Text, StyleSheet, KeyboardAvoidingView, Platform, ScrollView, TouchableOpacity, ColorValue, Image, Dimensions, Animated, Easing } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import axios from "../../services/api";
import { useTheme } from '../../context/ThemeContext';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from "@expo/vector-icons";
import { Formik } from "formik";
import AuthInput from "../../components/AuthInput";
import { resetPasswordSchema } from '../../utils/validation';
import Constants from 'expo-constants';
import { LOGO_IMAGE } from '../../utils/config';
import { getUserFromStorage } from '../../services/auth';
import { getCachedAuthToken } from '../../utils/authTokenCache';
import AuthAtmosphere from '../../components/auth/AuthAtmosphere';

// Responsive dimensions
const { width: screenWidth, height: screenHeight } = Dimensions.get('window');
const isTablet = screenWidth >= 768;
const isWeb = Platform.OS === 'web';
const isIOS = Platform.OS === 'ios';
const isAndroid = Platform.OS === 'android';

// Professional and elegant font families for each platform
const getFontFamily = (weight: '400' | '500' | '600' | '700' | '800' = '400') => {
  if (isWeb) {
    // Use Poppins for elegant, modern look on web
    return '"Poppins", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
  }
  if (isIOS) {
    // Use SF Pro Display for headings, SF Pro Text for body (System handles this)
    return 'System';
  }
  // Android: Use Roboto (default) or custom elegant font
  return 'Roboto';
};

export default function ResetPassword() {
  const params = useLocalSearchParams();
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [initialEmail, setInitialEmail] = useState(
    typeof params.email === 'string' ? params.email : Array.isArray(params.email) ? params.email[0] : ''
  );
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const { theme, isDark } = useTheme();
  const styles = getStyles(theme, isDark);

  // Check if user is logged in (coming from settings)
  useEffect(() => {
    const checkAuth = async () => {
      try {
        const fromSettings = params.fromSettings === 'true';
        if (fromSettings) {
          const token = await getCachedAuthToken();
          const user = await getUserFromStorage();
          setIsLoggedIn(!!(token && user));
        }
      } catch (error) {
        setIsLoggedIn(false);
      }
    };
    checkAuth();
  }, [params.fromSettings]);

  // Form entrance animation
  const formFadeAnim = useRef(new Animated.Value(0)).current;
  const formSlideAnim = useRef(new Animated.Value(30)).current;

  useEffect(() => {
    // Start form entrance animation immediately (only once on mount)
    Animated.parallel([
      Animated.timing(formFadeAnim, {
        toValue: 1,
        duration: 600,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(formSlideAnim, {
        toValue: 0,
        duration: 600,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, []); // Empty dependency array - only run once on mount

  useEffect(() => {
    if (params.email) {
      setInitialEmail(
        typeof params.email === 'string' ? params.email : Array.isArray(params.email) ? params.email[0] : ''
      );
    }
  }, [params.email]);

  const handleForgotPassword = async (values: any) => {
    setIsLoading(true);
    setMessage("");
    try {
      const res = await axios.post("/auth/reset-password", {
        token: values.token,
        newPassword: values.newPassword,
        confirmPassword: values.confirmPassword,
        email: values.email,
      });
      setMessage(res.data.message || "Password reset successful!");
      setTimeout(() => {
        if (isLoggedIn) {
          // If logged in (from settings), go back to settings
          router.push('/settings/account');
        } else {
          // If not logged in, go to signin
          router.push('/(auth)/signin');
        }
      }, 1200);
    } catch (err: any) {
      setMessage(err.response?.data?.message || "Error resetting password");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <LinearGradient
      colors={theme.colors.gradient.dark as [string, string, ...string[]]}
      style={styles.container}
    >
      <AuthAtmosphere />
      
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : isWeb ? undefined : 'height'}
        style={styles.keyboardView}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
      >
          <ScrollView
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            bounces={!isWeb}
            keyboardShouldPersistTaps="handled"
            style={{ backgroundColor: 'transparent' }}
          >
          <View style={[styles.header, { backgroundColor: 'transparent' }]}>
            <View style={styles.logoContainer}>
              <Image
                source={LOGO_IMAGE}
                style={styles.logo}
                accessibilityLabel="Taatom Logo"
              />
            </View>
            <Text style={styles.title}>Create a new password</Text>
            <Text style={styles.subtitle}>
              Enter the code from your email, then choose a new password.
            </Text>
          </View>

          <Animated.View
            style={[
              styles.formContainer,
              {
                opacity: formFadeAnim,
                transform: [{ translateY: formSlideAnim }],
              },
            ]}
          >
            <Formik
              initialValues={{
                token: '',
                email: initialEmail,
                newPassword: '',
                confirmPassword: '',
              }}
              validationSchema={resetPasswordSchema}
              onSubmit={handleForgotPassword}
              enableReinitialize
            >
              {({ handleChange, handleBlur, handleSubmit, values, errors, touched }) => (
                <View style={styles.formFields}>
                  <AuthInput
                    label="Token"
                    placeholder="Enter token from email address"
                    value={values.token}
                    onChangeText={handleChange('token')}
                    onBlur={handleBlur('token')}
                    error={typeof errors.token === 'string' ? errors.token : undefined}
                    touched={!!touched.token}
                    autoCapitalize="none"
                    autoFocus
                  />
                  <AuthInput
                    label="Email"
                    placeholder="Enter your email address"
                    value={values.email}
                    onChangeText={handleChange('email')}
                    onBlur={handleBlur('email')}
                    error={typeof errors.email === 'string' ? errors.email : undefined}
                    touched={!!touched.email}
                    keyboardType="email-address"
                    autoCapitalize="none"
                  />
                  <AuthInput
                    label="New Password"
                    placeholder="Enter your new password"
                    value={values.newPassword}
                    onChangeText={handleChange('newPassword')}
                    onBlur={handleBlur('newPassword')}
                    error={typeof errors.newPassword === 'string' ? errors.newPassword : undefined}
                    touched={!!touched.newPassword}
                    autoCapitalize="none"
                    secureTextEntry={!showPassword}
                    rightIcon={
                      <TouchableOpacity onPress={() => setShowPassword((prev) => !prev)}>
                        <Ionicons
                          name={showPassword ? 'eye-off' : 'eye'}
                          size={22}
                          color={theme.colors.textSecondary}
                        />
                      </TouchableOpacity>
                    }
                  />
                  <AuthInput
                    label="Confirm Password"
                    placeholder="Enter your confirm password"
                    value={values.confirmPassword}
                    onChangeText={handleChange('confirmPassword')}
                    onBlur={handleBlur('confirmPassword')}
                    error={typeof errors.confirmPassword === 'string' ? errors.confirmPassword : undefined}
                    touched={!!touched.confirmPassword}
                    autoCapitalize="none"
                    secureTextEntry={!showConfirmPassword}
                    rightIcon={
                      <TouchableOpacity onPress={() => setShowConfirmPassword((prev) => !prev)}>
                        <Ionicons
                          name={showConfirmPassword ? 'eye-off' : 'eye'}
                          size={22}
                          color={theme.colors.textSecondary}
                        />
                      </TouchableOpacity>
                    }
                  />
                  {message ? (
                    <Text style={message.includes("success") ? styles.success : styles.error}>
                      {message}
                    </Text>
                  ) : null}
                  <TouchableOpacity
                    style={[styles.resetButton, isLoading && styles.resetButtonDisabled, { overflow: 'hidden' }]}
                    onPress={() => handleSubmit()}
                    disabled={isLoading}
                    accessibilityLabel="Reset password"
                  >
                    <LinearGradient
                      colors={['#1C73B4', '#38BDF8']}
                      style={StyleSheet.absoluteFill}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                    />
                    <Text style={[styles.resetButtonText, { color: '#FFFFFF' }]}>
                      {isLoading ? 'Resetting...' : 'Reset Password'}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}
            </Formik>
            {!isLoggedIn && (
              <View style={styles.footer}>
                <Text style={styles.footerText}>Remember your password? </Text>
                <TouchableOpacity onPress={() => router.push('/(auth)/signin')}>
                  <Text style={styles.linkText}>Sign In</Text>
                </TouchableOpacity>
              </View>
            )}
            {isLoggedIn && (
              <View style={styles.footer}>
                <TouchableOpacity onPress={() => router.back()}>
                  <Text style={styles.linkText}>Back to Settings</Text>
                </TouchableOpacity>
              </View>
            )}
          </Animated.View>
        </ScrollView>
      </KeyboardAvoidingView>
    </LinearGradient>
  );
}

const getStyles = (theme: any, isDark: boolean) => StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
    zIndex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: isTablet ? theme.spacing.xl : theme.spacing.lg,
    paddingVertical: isTablet ? theme.spacing.xxl + 8 : theme.spacing.xl + 4,
    minHeight: isWeb ? screenHeight : undefined,
    backgroundColor: 'transparent',
    ...(isWeb && {
      maxWidth: 1200,
      alignSelf: 'center',
      width: '100%',
      backgroundColor: 'transparent',
    } as any),
  },
  header: {
    alignItems: 'center',
    marginBottom: isTablet ? 36 : 28,
    width: '100%',
    zIndex: 2,
  },
  logoContainer: {
    width: isTablet ? 84 : 72,
    height: isTablet ? 84 : 72,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: theme.spacing.xs,
  },
  logo: {
    width: isTablet ? 84 : 72,
    height: isTablet ? 84 : 72,
    resizeMode: 'contain' as const,
    borderRadius: isTablet ? 24 : 20,
  },
  logoText: {
    fontSize: 36,
    fontWeight: '600',
    color: theme.colors.text,
    fontFamily: Platform.select({
      ios: 'Snell Roundhand',
      android: 'cursive',
      web: '"Dancing Script", "Satisfy", "Brush Script MT", "Lucida Handwriting", cursive',
      default: 'cursive',
    }),
    marginTop: theme.spacing.xs,
    marginBottom: theme.spacing.sm,
    textAlign: 'center',
  },
  title: {
    fontSize: isTablet ? 34 : 30,
    fontFamily: getFontFamily('600'),
    fontWeight: '600',
    color: theme.colors.text,
    marginTop: theme.spacing.sm,
    textAlign: 'center',
    letterSpacing: -0.6,
    lineHeight: isTablet ? 42 : 38,
    ...(isWeb && {
      fontFamily: '"Poppins", -apple-system, BlinkMacSystemFont, sans-serif',
      fontWeight: '600',
    }),
  },
  subtitle: {
    fontSize: isTablet ? 16 : 15,
    fontFamily: getFontFamily('400'),
    color: theme.colors.textSecondary,
    marginTop: theme.spacing.sm,
    textAlign: 'center',
    letterSpacing: 0.4,
    ...(isWeb && {
      fontFamily: '"Poppins", -apple-system, BlinkMacSystemFont, sans-serif',
      fontWeight: '400',
    }),
  },
  formContainer: {
    backgroundColor: isDark ? 'rgba(10, 18, 32, 0.82)' : 'rgba(255, 255, 255, 0.92)',
    borderRadius: 28,
    padding: isTablet ? 32 : 22,
    width: '100%',
    maxWidth: isWeb ? 440 : isTablet ? 520 : 440,
    alignSelf: 'center',
    borderWidth: 1,
    borderColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.06)',
    zIndex: 2,
    ...(isWeb && {
      backdropFilter: 'blur(28px) saturate(160%)',
      backgroundColor: isDark ? 'rgba(10, 18, 32, 0.86)' : 'rgba(255, 255, 255, 0.94)',
      boxShadow: isDark 
        ? '0 20px 60px 0 rgba(0, 0, 0, 0.5), inset 0 1px 0 0 rgba(255, 255, 255, 0.15), 0 0 0 1px rgba(255, 255, 255, 0.05)'
        : '0 20px 60px 0 rgba(0, 0, 0, 0.15), inset 0 1px 0 0 rgba(255, 255, 255, 0.6), 0 0 0 1px rgba(0, 0, 0, 0.05)',
    } as any),
  },
  formFields: {
    width: '100%',
  },
  resetButton: {
    backgroundColor: theme.colors.primary,
    borderRadius: isTablet ? 18 : 16,
    paddingVertical: isTablet ? theme.spacing.lg + 4 : theme.spacing.md + 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: theme.spacing.xl + 4,
    minHeight: isTablet ? 60 : 56,
    overflow: 'hidden',
    ...(isWeb && {
      cursor: 'pointer',
      ['transition']: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
      background: 'linear-gradient(90deg, #1C73B4 0%, #38BDF8 100%)',
      boxShadow: isDark
        ? '0 8px 24px 0 rgba(0, 0, 0, 0.3), 0 2px 8px 0 rgba(0, 0, 0, 0.2), inset 0 1px 0 0 rgba(255, 255, 255, 0.2)'
        : '0 8px 24px 0 rgba(0, 0, 0, 0.15), 0 2px 8px 0 rgba(0, 0, 0, 0.1), inset 0 1px 0 0 rgba(255, 255, 255, 0.2)',
    } as any),
  },
  resetButtonDisabled: {
    opacity: 0.6,
    ...(isWeb && {
      cursor: 'not-allowed',
    } as any),
  },
  resetButtonText: {
    color: theme.colors.background,
    fontSize: isTablet ? theme.typography.body.fontSize + 3 : theme.typography.body.fontSize + 1,
    fontFamily: getFontFamily('600'),
    fontWeight: '600',
    letterSpacing: 0.5,
    textShadowColor: isDark ? 'rgba(0, 0, 0, 0.2)' : 'rgba(255, 255, 255, 0.2)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
    ...(isWeb && {
      fontFamily: '"Poppins", -apple-system, BlinkMacSystemFont, sans-serif',
    }),
  },
  error: {
    color: theme.colors.error,
    marginTop: theme.spacing.sm,
    textAlign: 'center',
    fontSize: theme.typography.small.fontSize,
    fontFamily: getFontFamily('400'),
    ...(isWeb && {
      fontFamily: '"Poppins", -apple-system, BlinkMacSystemFont, sans-serif',
    }),
  },
  success: {
    color: theme.colors.success,
    marginTop: theme.spacing.sm,
    textAlign: 'center',
    fontSize: theme.typography.small.fontSize,
    fontFamily: getFontFamily('400'),
    ...(isWeb && {
      fontFamily: '"Poppins", -apple-system, BlinkMacSystemFont, sans-serif',
    }),
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: theme.spacing.xl,
    paddingTop: theme.spacing.lg,
    borderTopWidth: 1,
    borderTopColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(0, 0, 0, 0.08)',
    flexWrap: 'wrap',
  },
  footerText: {
    color: theme.colors.textSecondary,
    fontSize: theme.typography.body.fontSize,
    fontFamily: getFontFamily('400'),
    ...(isWeb && {
      fontFamily: '"Poppins", -apple-system, BlinkMacSystemFont, sans-serif',
    }),
  },
  linkText: {
    color: theme.colors.link,
    fontSize: theme.typography.body.fontSize,
    fontFamily: getFontFamily('600'),
    fontWeight: '600',
    ...(isWeb && {
      fontFamily: '"Poppins", -apple-system, BlinkMacSystemFont, sans-serif',
      cursor: 'pointer',
    } as any),
  },
  animatedBackground: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 0,
  },
  travelIcon: {
    position: 'absolute',
    zIndex: 0,
  },
  airplane1: {
    top: '15%',
    left: 0,
  },
  airplane2: {
    top: '45%',
    left: 0,
  },
  locationPin: {
    top: '25%',
    right: '10%',
  },
  compass: {
    bottom: '30%',
    left: '8%',
  },
  map: {
    top: '60%',
    right: '15%',
  },
  camera: {
    bottom: '20%',
    right: '8%',
  },
  bed: {
    top: '75%',
    left: '12%',
  },
  decorativeCircle: {
    position: 'absolute',
    borderRadius: 9999,
    backgroundColor: isDark ? 'rgba(100, 200, 255, 0.08)' : 'rgba(28, 115, 180, 0.04)',
    ...(isWeb && {
      backdropFilter: 'blur(20px)',
    } as any),
  },
  circle1: {
    width: 200,
    height: 200,
    top: '10%',
    right: '-10%',
  },
  circle2: {
    width: 150,
    height: 150,
    bottom: '15%',
    left: '-8%',
  },
  circle3: {
    width: 120,
    height: 120,
    top: '50%',
    right: '-5%',
  },
});