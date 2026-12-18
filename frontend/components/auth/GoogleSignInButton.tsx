import React, { useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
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

/**
 * "Continue with Google" for the sign-in and sign-up screens (native Google
 * Sign-In + Better Auth). Uses the host screen's styles so it matches each
 * screen. Renders nothing where native Google Sign-In is not available
 * (web, Expo Go).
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
          <Ionicons name="logo-google" size={20} color="#4285F4" style={styles.googleIcon} />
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
