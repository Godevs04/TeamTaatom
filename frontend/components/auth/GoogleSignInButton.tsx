import React, { useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useRouter } from 'expo-router';
import { useAlert } from '../../context/AlertContext';
import { useTheme } from '../../context/ThemeContext';
import { GoogleSignInCancelled, isGoogleSignInAvailable, signInWithGoogle } from '../../services/googleAuth';
import { track } from '../../services/analytics';
import logger from '../../utils/logger';
import { PROFILE_ONBOARDING_VERSION } from '../../constants/profileOnboarding';

type ScreenStyles = {
  divider: any;
  dividerLine: any;
  dividerText: any;
  googleButton: any;
  googleIcon: any;
  googleButtonText: any;
};

/** Official multicolor Google "G" mark (same paths as web). */
function GoogleMark({ size = 20, style }: { size?: number; style?: object }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" style={style}>
      <Path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <Path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <Path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <Path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </Svg>
  );
}

/**
 * "Continue with Google" for sign-in / sign-up (native Google Sign-In + Better Auth).
 * Requires an iOS/Android development or store build — not Expo Go.
 * Hidden on web (web has its own Google button) when GOOGLE_CLIENT_ID is missing.
 */
export default function GoogleSignInButton({ styles, source }: { styles: ScreenStyles; source: 'signin' | 'signup' }) {
  const router = useRouter();
  const { theme } = useTheme();
  const { showError } = useAlert();
  const [loading, setLoading] = useState(false);

  if (!isGoogleSignInAvailable()) return null;

  const onPress = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const response = await signInWithGoogle();
      track(response.created ? 'signup_success' : 'user_login', {
        method: 'google',
        source,
        linked: response.linked,
        user_id: response.user?._id,
      });
      const version =
        typeof response.user?.profileOnboardingVersion === 'number' ? response.user.profileOnboardingVersion : 0;
      router.replace(version < PROFILE_ONBOARDING_VERSION ? '/onboarding/welcome' : '/(tabs)/home');
    } catch (error: any) {
      if (error instanceof GoogleSignInCancelled) return; // user closed the picker
      logger.error('Google sign-in failed:', error?.message);
      showError(error?.message || 'Google sign-in didn’t work. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View>
      <View style={styles.divider}>
        <View style={styles.dividerLine} />
        <Text style={styles.dividerText}>OR</Text>
        <View style={styles.dividerLine} />
      </View>

      <TouchableOpacity
        style={[styles.googleButton, loading && { opacity: 0.7 }]}
        onPress={onPress}
        disabled={loading}
        accessibilityRole="button"
        accessibilityLabel="Continue with Google"
        accessibilityState={{ disabled: loading, busy: loading }}
      >
        {loading ? (
          <ActivityIndicator size="small" color="#4285F4" style={styles.googleIcon} />
        ) : (
          <GoogleMark size={20} style={styles.googleIcon} />
        )}
        <Text style={styles.googleButtonText}>{loading ? 'Connecting to Google…' : 'Continue with Google'}</Text>
      </TouchableOpacity>

      <Text
        style={{
          marginTop: 10,
          fontSize: 12,
          lineHeight: 17,
          textAlign: 'center',
          color: theme.colors.textSecondary,
        }}
      >
        New to Taatom? Continuing with Google creates your account and means you agree to our Terms and Privacy Policy.
      </Text>
    </View>
  );
}
