import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Image,
  Dimensions,
  Animated,
  Easing,
} from 'react-native';
import { Formik } from 'formik';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme } from '../../context/ThemeContext';
import { useAlert } from '../../context/AlertContext';
import AuthInput from '../../components/AuthInput';
import { signUpSchema } from '../../utils/validation';
import { signUp, checkUsernameAvailability } from '../../services/auth';
// import { signInWithGoogle } from '../../services/googleAuth'; // Hidden for now, will use later
import AsyncStorage from '@react-native-async-storage/async-storage';
import { track } from '../../services/analytics';
import Constants from 'expo-constants';
import { LOGO_IMAGE } from '../../utils/config';
import logger from '../../utils/logger';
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

// Lightweight watcher for debounced username availability checks
function UsernameAvailabilityWatcher({
  username,
  onUnavailable,
  onAvailable,
  onChecking,
}: {
  username: string;
  onUnavailable: () => void;
  onAvailable: () => void;
  onChecking: (checking: boolean) => void;
}) {
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    if (!username || username.length < 3) {
      onChecking(false);
      return;
    }

    onChecking(true); // Start checking
    timerRef.current = setTimeout(async () => {
      try {
        const result = await checkUsernameAvailability(username);
        
        // Only update UI if we have a definitive availability result
        if (result.error && result.available === undefined) {
          // Network/validation error - don't show availability status
          // Just stop checking and don't call callbacks
          onChecking(false);
          return;
        }
        
        // Only call callbacks if we have a clear availability result
        if (typeof result.available === 'boolean') {
          // Stop checking first, then call the appropriate callback
          onChecking(false);
          if (result.available) {
            onAvailable();
          } else {
            onUnavailable();
          }
        } else {
          // No clear result - just stop checking
          onChecking(false);
        }
      } catch (error) {
        onChecking(false);
      }
    }, 600); // debounce 600ms

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [username]);

  return null;
}

interface SignUpFormValues {
  fullName: string;
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
  termsAccepted: boolean;
}

export default function SignUpScreen() {
  const { theme, isDark } = useTheme();
  const styles = getStyles(theme, isDark);
  const [isLoading, setIsLoading] = useState(false);
  // const [isGoogleLoading, setIsGoogleLoading] = useState(false); // Hidden for now
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [usernameAvailable, setUsernameAvailable] = useState<boolean | undefined>(undefined);
  const [isCheckingUsername, setIsCheckingUsername] = useState(false);
  const router = useRouter();
  const { showError, showSuccess } = useAlert();
  
  // Form entrance animation
  const formFadeAnim = useRef(new Animated.Value(0)).current;
  const formSlideAnim = useRef(new Animated.Value(30)).current;
  const verifyNavTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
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
  }, []);

  useEffect(() => {
    return () => {
      if (verifyNavTimerRef.current) {
        clearTimeout(verifyNavTimerRef.current);
      }
    };
  }, []);

  const handleSignUp = async (values: SignUpFormValues) => {
    if (!values.termsAccepted) {
      showError('You must accept the Terms & Conditions to create an account');
      return;
    }
    setIsLoading(true);
    try {
      const response = await signUp({
        fullName: values.fullName,
        username: values.username,
        email: values.email,
        password: values.password,
        termsAccepted: true,
      });

      // Ensure onboarding flag is not set for new users
      await AsyncStorage.removeItem('onboarding_completed');

      track('signup_success', {});
      const verifyEmail =
        (typeof (response as any)?.email === 'string' && (response as any).email) ||
        (typeof (response as any)?.data?.email === 'string' && (response as any).data.email) ||
        values.email.trim().toLowerCase();
      const openVerify = () => {
        if (verifyNavTimerRef.current) {
          clearTimeout(verifyNavTimerRef.current);
          verifyNavTimerRef.current = null;
        }
        router.push({
          pathname: '/(auth)/verifyOtp',
          params: { email: verifyEmail },
        });
      };
      showSuccess(
        'We sent a 6-digit code to your email.\n\nIf it is not in your inbox, check the spam folder.',
        'Check your email',
        openVerify,
        'Continue'
      );
      verifyNavTimerRef.current = setTimeout(openVerify, 4000);
    } catch (error: any) {
      // Extract detailed error information for Sentry reporting
      const parsedError = error?.parsedError || (error?.originalError ? require('../../utils/errorCodes').parseError(error.originalError) : null);
      const originalError = error?.originalError || error;
      
      // Check if this is an expected validation error (user input error)
      // These shouldn't be reported to Sentry as errors since they're user input errors
      const isValidationError = parsedError?.code?.startsWith('VAL_') || 
                                parsedError?.code?.startsWith('AUTH_1004') ||
                                originalError?.response?.status === 400 ||
                                error?.message?.includes('validation') ||
                                error?.message?.includes('already exists') ||
                                error?.message?.includes('already taken');
      
      if (isValidationError) {
        // Log validation errors as debug - these are expected user input errors
        logger.debug('Sign-up validation error:', {
          code: parsedError?.code,
          message: error.message,
          field: originalError?.response?.data?.field,
        });
      } else {
        // Log unexpected errors with full context for Sentry
        logger.error('Sign-up error:', {
          code: parsedError?.code || 'UNKNOWN',
          message: error.message,
          userMessage: parsedError?.userMessage,
          responseStatus: originalError?.response?.status,
          responseData: originalError?.response?.data,
          errorStack: originalError?.stack,
          signupData: {
            email: values.email,
            username: values.username,
            hasFullName: !!values.fullName,
            // Don't log password for security
          },
        });
      }
      
      // Show user-friendly error message
      showError(error.message);
    } finally {
      setIsLoading(false);
    }
  };

  // Hidden for now, will use later
  // const handleGoogleSignIn = async () => {
  //   setIsGoogleLoading(true);
  //   try {
  //     const response = await signInWithGoogle();
  //     logger.debug('Google sign-in successful:', response.user);
  //     
  //     // Check onboarding status immediately after Google signin
  //     const onboardingCompleted = await AsyncStorage.getItem('onboarding_completed');
  //     if (!onboardingCompleted) {
  //       // New user - navigate to onboarding immediately
  //       logger.debug('[SignUp] New user detected (Google), navigating to onboarding');
  //       router.replace('/onboarding/welcome');
  //     } else {
  //       // Existing user - navigate to tabs
  //       router.replace('/(tabs)/home');
  //     }
  //   } catch (error: any) {
  //     logger.error('Google sign-in error:', error);
  //     showError(error.message);
  //   } finally {
  //     setIsGoogleLoading(false);
  //   }
  // };

  return (
    <LinearGradient
      colors={[theme.colors.gradient.dark[0], theme.colors.gradient.dark[1]]}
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
        >
          <View style={styles.header}>
            <View style={styles.logoContainer}>
              <Image
                source={LOGO_IMAGE}
                style={styles.logo}
                accessibilityLabel="Taatom Logo"
              />
            </View>
            <Text style={styles.eyebrow}>Taatom</Text>
            <Text style={styles.title}>Create your account</Text>
            <Text style={styles.subtitle}>A quiet place for the journeys you share</Text>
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
                fullName: '',
                username: '',
                email: '',
                password: '',
                confirmPassword: '',
                termsAccepted: false,
              }}
              validationSchema={signUpSchema}
              onSubmit={handleSignUp}
            >
              {({ handleChange, handleBlur, handleSubmit, values, errors, touched, setFieldError, setFieldValue, setFieldTouched }) => (
                <View style={styles.formFields}>
                  <AuthInput
                    label="Full Name"
                    placeholder="Enter your full name"
                    value={values.fullName}
                    onChangeText={handleChange('fullName')}
                    onBlur={handleBlur('fullName')}
                    error={errors.fullName}
                    touched={touched.fullName}
                    autoCapitalize="words"
                  />

                  <AuthInput
                    label="Username"
                    placeholder="Choose a username"
                    value={values.username}
                    onChangeText={(text) => {
                      const sanitized = text.toLowerCase();
                      setFieldValue('username', sanitized);
                      // reset availability state while typing
                      setUsernameAvailable(undefined);
                    }}
                    onBlur={handleBlur('username')}
                    error={errors.username}
                    touched={touched.username}
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    alwaysShowError
                    success={usernameAvailable ? 'Username is available!' : undefined}
                  />

                  {/* Live username availability check */}
                  {values.username?.length >= 3 && (
                    <>
                      <UsernameAvailabilityWatcher
                        username={values.username}
                        onUnavailable={() => {
                          setFieldError('username', 'Username already exists');
                          setFieldTouched('username', true, false);
                          // Don't show error alert - the field error is enough
                          setUsernameAvailable(false);
                          setIsCheckingUsername(false);
                        }}
                        onAvailable={() => {
                          // Clear any previous errors
                          if (errors.username === 'Username already exists') {
                            setFieldError('username', '');
                          }
                          // Set available state - this will show the success message
                          setUsernameAvailable(true);
                          setIsCheckingUsername(false);
                        }}
                        onChecking={(checking) => {
                          setIsCheckingUsername(checking);
                          // Don't reset availability state here - let callbacks handle it
                        }}
                      />
                      {isCheckingUsername && (
                        <Text style={{ color: theme.colors.textSecondary, fontSize: 12, marginTop: -8, marginBottom: 8 }}>
                          Checking availability...
                        </Text>
                      )}
                    </>
                  )}

                  <AuthInput
                    label="Email"
                    placeholder="Enter your email"
                    value={values.email}
                    onChangeText={handleChange('email')}
                    onBlur={handleBlur('email')}
                    error={errors.email}
                    touched={touched.email}
                    keyboardType="email-address"
                    autoCapitalize="none"
                  />

                  <AuthInput
                    label="Password"
                    placeholder="Enter your password"
                    value={values.password}
                    onChangeText={handleChange('password')}
                    onBlur={handleBlur('password')}
                    error={errors.password}
                    touched={touched.password}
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
                    placeholder="Confirm your password"
                    value={values.confirmPassword}
                    onChangeText={handleChange('confirmPassword')}
                    onBlur={handleBlur('confirmPassword')}
                    error={errors.confirmPassword}
                    touched={touched.confirmPassword}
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

                  {/* Apple Guideline 1.2 - Mandatory T&C acceptance */}
                  <View
                    style={[
                      styles.termsCard,
                      {
                        backgroundColor: isDark ? 'rgba(255, 255, 255, 0.04)' : 'rgba(15, 23, 42, 0.03)',
                        borderColor: values.termsAccepted
                          ? isDark
                            ? 'rgba(56, 189, 248, 0.34)'
                            : 'rgba(28, 115, 180, 0.22)'
                          : isDark
                            ? 'rgba(255, 255, 255, 0.08)'
                            : 'rgba(15, 23, 42, 0.08)',
                      },
                    ]}
                  >
                    <View style={styles.termsRow}>
                      <TouchableOpacity
                        onPress={() => setFieldValue('termsAccepted', !values.termsAccepted)}
                        activeOpacity={0.75}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: values.termsAccepted }}
                        accessibilityLabel="Accept Terms and Conditions"
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <View
                          style={[
                            styles.checkbox,
                            values.termsAccepted && { borderColor: '#1C73B4', overflow: 'hidden' },
                            !values.termsAccepted && {
                              borderColor: isDark ? 'rgba(148, 163, 184, 0.7)' : 'rgba(28, 115, 180, 0.45)',
                            },
                          ]}
                        >
                          {values.termsAccepted && (
                            <LinearGradient
                              colors={['#1C73B4', '#50C878']}
                              style={StyleSheet.absoluteFill}
                              start={{ x: 0, y: 0 }}
                              end={{ x: 1, y: 1 }}
                            />
                          )}
                          {values.termsAccepted && <Ionicons name="checkmark" size={14} color="#fff" />}
                        </View>
                      </TouchableOpacity>
                      <View style={styles.termsCopy}>
                        <TouchableOpacity
                          onPress={() => setFieldValue('termsAccepted', !values.termsAccepted)}
                          activeOpacity={0.75}
                        >
                          <Text style={[styles.termsTitle, { color: theme.colors.text }]}>
                            I accept the{' '}
                            <Text
                              style={[styles.termsLink, { color: theme.colors.link }]}
                              onPress={() => router.push('/terms')}
                            >
                              Terms & Conditions
                            </Text>
                          </Text>
                        </TouchableOpacity>
                        <Text style={[styles.termsHint, { color: theme.colors.textSecondary }]}>
                          No objectionable, abusive, sexual, violent, hateful, or illegal content is allowed. Violations will result in suspension.
                        </Text>
                        <TouchableOpacity
                          onPress={() => router.push('/terms')}
                          activeOpacity={0.7}
                          hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
                        >
                          <Text style={[styles.termsViewLink, { color: theme.colors.link }]}>View full terms</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                  {touched.termsAccepted && errors.termsAccepted && (
                    <Text style={[styles.termsError, { color: theme.colors.error }]}>{errors.termsAccepted}</Text>
                  )}

                  <TouchableOpacity
                    style={[styles.signUpButton, (isLoading || !values.termsAccepted) && styles.signUpButtonDisabled, { overflow: 'hidden' }]}
                    onPress={() => handleSubmit()}
                    disabled={isLoading || !values.termsAccepted}
                  >
                    <LinearGradient
                      colors={['#1C73B4', '#38BDF8']}
                      style={StyleSheet.absoluteFill}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                    />
                    <Text style={[styles.signUpButtonText, { color: '#FFFFFF' }]}>
                      {isLoading ? 'Creating Account...' : !values.termsAccepted ? 'Accept Terms to Continue' : 'Create Account'}
                    </Text>
                  </TouchableOpacity>

                  {/* Google Auth Hidden - Will use later */}
                  {/* 
                  <View style={styles.divider}>
                    <View style={styles.dividerLine} />
                    <Text style={styles.dividerText}>OR</Text>
                    <View style={styles.dividerLine} />
                  </View>

                  <TouchableOpacity
                    style={[styles.googleButton]}
                    onPress={() => {}}
                    disabled={false}
                  >
                    <Ionicons name="logo-google" size={20} color="#4285F4" style={styles.googleIcon} />
                    <Text style={styles.googleButtonText}>
                      Continue with Google
                    </Text>
                  </TouchableOpacity>
                  */}
                </View>
              )}
            </Formik>

            <View style={styles.footer}>
              <Text style={styles.footerText}>Already have an account? </Text>
              <TouchableOpacity onPress={() => router.push('/(auth)/signin')}>
                <Text style={styles.linkText}>Sign In</Text>
              </TouchableOpacity>
            </View>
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
    ...(isWeb && {
      maxWidth: 1200,
      alignSelf: 'center',
      width: '100%',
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
    marginBottom: 10,
  },
  logo: {
    width: isTablet ? 84 : 72,
    height: isTablet ? 84 : 72,
    resizeMode: 'contain' as const,
    tintColor: undefined,
    borderRadius: isTablet ? 24 : 20,
  },
  eyebrow: {
    fontSize: 11,
    letterSpacing: 2.4,
    textTransform: 'uppercase' as const,
    color: theme.colors.textSecondary,
    fontFamily: getFontFamily('600'),
    fontWeight: '600',
    marginBottom: 8,
  },
  title: {
    fontSize: isTablet ? 34 : 30,
    fontWeight: '600',
    fontFamily: getFontFamily('600'),
    color: theme.colors.text,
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
    marginTop: 8,
    textAlign: 'center',
    letterSpacing: 0.2,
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
      boxShadow: isDark ? '0 24px 60px rgba(0, 0, 0, 0.45)' : '0 24px 50px rgba(15, 23, 42, 0.08)',
    } as any),
  },
  formFields: {
    width: '100%',
  },
  termsCard: {
    marginTop: theme.spacing.lg,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  termsRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 7,
    borderWidth: 1.5,
    marginRight: 12,
    marginTop: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  termsCopy: {
    flex: 1,
    paddingTop: 1,
  },
  termsTitle: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    letterSpacing: -0.1,
  },
  termsHint: {
    marginTop: 6,
    fontSize: 12,
    lineHeight: 18,
  },
  termsLink: {
    fontWeight: '600',
  },
  termsViewLink: {
    marginTop: 8,
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  termsError: {
    fontSize: 12,
    marginTop: 8,
    marginLeft: 2,
  },
  signUpButton: {
    backgroundColor: theme.colors.primary,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 22,
    minHeight: 52,
    overflow: 'hidden',
    // Enhanced elegant gradient with better shadows
    ...(isWeb && {
      cursor: 'pointer',
      ['transition']: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
      background: 'linear-gradient(90deg, #1C73B4 0%, #38BDF8 100%)',
      boxShadow: '0 8px 24px 0 rgba(0, 0, 0, 0.3), 0 2px 8px 0 rgba(0, 0, 0, 0.2), inset 0 1px 0 0 rgba(255, 255, 255, 0.2)',
    } as any),
  },
  signUpButtonDisabled: {
    opacity: 0.6,
    ...(isWeb && {
      cursor: 'not-allowed',
    } as any),
  },
  signUpButtonText: {
    color: '#000000',
    fontSize: isTablet ? theme.typography.body.fontSize + 3 : theme.typography.body.fontSize + 1,
    fontFamily: getFontFamily('600'),
    fontWeight: '600',
    letterSpacing: 0.5,
    textShadowColor: 'rgba(0, 0, 0, 0.2)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 2,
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
    borderTopColor: isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(15, 23, 42, 0.08)',
    flexWrap: 'wrap',
  },
  footerText: {
    color: theme.colors.textSecondary,
    fontSize: theme.typography.body.fontSize,
    fontFamily: getFontFamily('400'),
    ...(isWeb && {
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    }),
  },
  linkText: {
    color: theme.colors.link,
    fontSize: theme.typography.body.fontSize,
    fontFamily: getFontFamily('600'),
    fontWeight: '600',
    ...(isWeb && {
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
      cursor: 'pointer',
    } as any),
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: theme.spacing.lg,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: theme.colors.border,
  },
  dividerText: {
    color: theme.colors.textSecondary,
    fontSize: theme.typography.small.fontSize,
    fontFamily: getFontFamily('500'),
    marginHorizontal: theme.spacing.md,
    fontWeight: '500',
    ...(isWeb && {
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    }),
  },
  googleButton: {
    flexDirection: 'row',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.md,
    paddingVertical: isTablet ? theme.spacing.lg : theme.spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
    minHeight: isTablet ? 56 : 50,
    ...(isWeb && {
      cursor: 'pointer',
      ['transition']: 'all 0.2s ease',
    } as any),
  },
  googleIcon: {
    marginRight: theme.spacing.sm,
  },
  googleButtonText: {
    color: theme.colors.text,
    fontSize: isTablet ? theme.typography.body.fontSize + 2 : theme.typography.body.fontSize,
    fontFamily: getFontFamily('600'),
    fontWeight: '600',
    letterSpacing: 0.2,
    ...(isWeb && {
      fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
    }),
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
  suitcase: {
    bottom: '25%',
    right: '12%',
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
    backgroundColor: 'rgba(100, 200, 255, 0.08)',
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
