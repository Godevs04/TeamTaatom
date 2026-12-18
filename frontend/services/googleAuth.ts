/**
 * Google sign-in for the iOS / Android apps (Better Auth, native flow).
 *
 * 1. Native Google Sign-In SDK returns a Google ID token (in-app account picker).
 * 2. POST /api/v1/auth/session/google-native { idToken } — Better Auth verifies
 *    the token and returns the normal Taatom { token, user }.
 *
 * Requires a development or production build with
 * `@react-native-google-signin/google-signin` linked. Expo Go cannot load that
 * native module — use `eas build --profile development --platform ios`.
 *
 * Web has its own Google sign-in (Better Auth browser redirect).
 */
import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';
import Constants from 'expo-constants';
import api from './api';
import { UserType } from '../types/user';
import { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_ID_IOS } from '../utils/config';
import logger from '../utils/logger';
import { setCachedAuthToken } from '../utils/authTokenCache';
import { saveUserToStorage } from './auth';

interface GoogleAuthResponse {
  message: string;
  token: string;
  user: UserType;
  created: boolean;
  linked: boolean;
}

/** Thrown when the user closes the Google account picker; callers should stay silent. */
export class GoogleSignInCancelled extends Error {
  constructor() {
    super('Google sign-in was cancelled');
    this.name = 'GoogleSignInCancelled';
  }
}

type GoogleSigninModule = typeof import('@react-native-google-signin/google-signin');
let googleModule: GoogleSigninModule | null = null;
let googleModuleUnavailable = false;
let configured = false;

/**
 * Soft-check that RNGoogleSignin is in this binary BEFORE requiring the JS package.
 * Requiring `@react-native-google-signin/google-signin` calls getEnforcing and crashes
 * in Expo Go / binaries that were not rebuilt with the native module.
 */
function isNativeGoogleSigninLinked(): boolean {
  if (Platform.OS === 'web' || Constants.appOwnership === 'expo') return false;
  try {
    if (TurboModuleRegistry.get?.('RNGoogleSignin')) return true;
  } catch {
    return false;
  }
  return !!NativeModules.RNGoogleSignin;
}

/** Loads the native module lazily so Expo Go / web do not crash on import. */
function getGoogleModule(): GoogleSigninModule | null {
  if (Platform.OS === 'web' || googleModuleUnavailable) return null;
  if (googleModule) return googleModule;
  if (!isNativeGoogleSigninLinked()) {
    googleModuleUnavailable = true;
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    googleModule = require('@react-native-google-signin/google-signin');
    return googleModule;
  } catch (error) {
    googleModuleUnavailable = true;
    logger.warn('Google Sign-In native module unavailable (Expo Go or missing build):', error);
    return null;
  }
}

/**
 * Show the Google button when client IDs are configured.
 * On Expo Go the button still appears; tapping explains that an iOS/Android
 * development build is required for the native account picker.
 */
export const isGoogleSignInAvailable = (): boolean => Platform.OS !== 'web' && !!GOOGLE_CLIENT_ID;

export const isNativeGoogleSignInReady = (): boolean =>
  Platform.OS !== 'web' && !!GOOGLE_CLIENT_ID && isNativeGoogleSigninLinked() && !!getGoogleModule();

function ensureConfigured(mod: GoogleSigninModule) {
  if (configured) return;
  mod.GoogleSignin.configure({
    // Web client ID → ID token audience for our backend.
    webClientId: GOOGLE_CLIENT_ID,
    // iOS OAuth client must match the iosUrlScheme in app.json / app.base.json.
    ...(Platform.OS === 'ios' && GOOGLE_CLIENT_ID_IOS ? { iosClientId: GOOGLE_CLIENT_ID_IOS } : {}),
    offlineAccess: false,
    scopes: ['openid', 'email', 'profile'],
  });
  configured = true;
}

const BACKEND_MESSAGES: Record<string, string> = {
  ACCOUNT_NOT_VERIFIED:
    'An account with this email is waiting for email verification. Verify it with the code we emailed you, then continue with Google.',
  ACCOUNT_CONFLICT: 'This email is already linked to a different Google account.',
  GOOGLE_EMAIL_UNVERIFIED: 'Your Google account email is not verified.',
  INVALID_GOOGLE_TOKEN: 'Google sign-in could not be verified. Please try again.',
  PROFILE_INVALID: 'We could not create a Taatom profile from this Google account.',
  BETTER_AUTH_NOT_CONFIGURED: 'Google sign-in is not available right now.',
  AUTH_UNAVAILABLE: 'Sign-in is temporarily unavailable. Please try again.',
};

function friendlyBackendError(error: any): string {
  const data = error?.response?.data ?? error?.originalError?.response?.data;
  const status = error?.response?.status ?? error?.originalError?.response?.status;
  if (status === 429) return 'Too many sign-in attempts. Please wait a minute and try again.';
  const code: string | undefined = data?.code ?? data?.error?.code;
  if (code && BACKEND_MESSAGES[code]) return BACKEND_MESSAGES[code];
  if (!error?.response && !error?.originalError?.response) {
    return 'No connection. Check your internet and try again.';
  }
  return 'Google sign-in didn’t work. Please try again.';
}

const NATIVE_BUILD_REQUIRED =
  'Google Sign-In on iOS needs the Taatom development build (native Google module). Expo Go cannot run it. From frontend/: eas build --profile development --platform ios';

export const signInWithGoogle = async (): Promise<GoogleAuthResponse> => {
  if (!GOOGLE_CLIENT_ID) {
    throw new Error('Google sign-in is not available in this version of the app.');
  }

  const mod = getGoogleModule();
  if (!mod) {
    throw new Error(NATIVE_BUILD_REQUIRED);
  }

  ensureConfigured(mod);
  const { GoogleSignin, isSuccessResponse, isCancelledResponse, isErrorWithCode, statusCodes } = mod;

  let idToken: string | null = null;
  try {
    if (Platform.OS === 'android') {
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    }
    const result = await GoogleSignin.signIn();
    if (isCancelledResponse(result)) throw new GoogleSignInCancelled();
    if (isSuccessResponse(result)) idToken = result.data.idToken;
  } catch (error: any) {
    if (error instanceof GoogleSignInCancelled) throw error;
    if (isErrorWithCode(error)) {
      if (error.code === statusCodes.SIGN_IN_CANCELLED) throw new GoogleSignInCancelled();
      if (error.code === statusCodes.IN_PROGRESS) throw new Error('Google sign-in is already in progress.');
      if (error.code === statusCodes.PLAY_SERVICES_NOT_AVAILABLE) {
        throw new Error('Google Play services is missing or out of date on this device.');
      }
    }
    // DEVELOPER_ERROR (Android) usually means this build's signing SHA-1 is not
    // registered on an Android OAuth client in Google Cloud.
    logger.error('Native Google sign-in error:', { code: error?.code, message: error?.message });
    throw new Error('Google sign-in didn’t work. Please try again.');
  }

  if (!idToken) {
    logger.error('Native Google sign-in returned no ID token (check webClientId / iosClientId)');
    throw new Error('Google sign-in didn’t work. Please try again.');
  }

  try {
    const response = await api.post('/api/v1/auth/session/google-native', { idToken });
    const { token, user } = response.data as GoogleAuthResponse;
    if (token) await setCachedAuthToken(token);
    if (user) await saveUserToStorage(user);
    return response.data as GoogleAuthResponse;
  } catch (error: any) {
    GoogleSignin.signOut().catch(() => {});
    logger.error('Google sign-in backend error:', {
      status: error?.response?.status ?? error?.originalError?.response?.status,
      code: error?.response?.data?.code ?? error?.originalError?.response?.data?.code,
    });
    throw new Error(friendlyBackendError(error));
  }
};

/** Forget the Google account chosen in the native picker (call on app sign-out). */
export const signOutGoogle = async (): Promise<void> => {
  if (!configured || !isNativeGoogleSigninLinked()) return;
  try {
    const mod = getGoogleModule();
    if (mod) await mod.GoogleSignin.signOut();
  } catch (error) {
    logger.warn('Google signOut failed:', error);
  }
};
