/**
 * Google sign-in for the iOS / Android apps (Better Auth, native flow).
 *
 * 1. The platform's own Google account picker (Google Sign-In SDK) returns a
 *    Google ID token. No browser, redirect URI or client secret is involved.
 * 2. POST /api/v1/auth/session/google-native { idToken } — the backend has Better
 *    Auth verify the token (Google signature, expiry, audience = our client IDs),
 *    links it to an existing Taatom account with the same verified email or
 *    creates one, and returns the normal Taatom { token, user }.
 * 3. The token is stored exactly like an email/password sign-in.
 *
 * Needs a development/production build (native module); not available in Expo Go
 * or on web (the website has its own Google sign-in).
 */
import { Platform } from 'react-native';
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
let configured = false;

/** Loads the native module lazily so Expo Go / web do not crash on import. */
function getGoogleModule(): GoogleSigninModule | null {
  if (Platform.OS === 'web') return null;
  if (!googleModule) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      googleModule = require('@react-native-google-signin/google-signin');
    } catch (error) {
      logger.warn('Google Sign-In native module unavailable (Expo Go or missing build):', error);
      return null;
    }
  }
  return googleModule;
}

/** True when this build can show the native Google button. */
export const isGoogleSignInAvailable = (): boolean =>
  Platform.OS !== 'web' && !!GOOGLE_CLIENT_ID && !!getGoogleModule();

function ensureConfigured(mod: GoogleSigninModule) {
  if (configured) return;
  mod.GoogleSignin.configure({
    // The web client ID makes Google mint the ID token for our backend (aud = web client).
    webClientId: GOOGLE_CLIENT_ID,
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

export const signInWithGoogle = async (): Promise<GoogleAuthResponse> => {
  const mod = getGoogleModule();
  if (!mod || !GOOGLE_CLIENT_ID) {
    throw new Error('Google sign-in is not available in this version of the app.');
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
    logger.error('Native Google sign-in returned no ID token (check webClientId configuration)');
    throw new Error('Google sign-in didn’t work. Please try again.');
  }

  try {
    const response = await api.post('/api/v1/auth/session/google-native', { idToken });
    const { token, user } = response.data as GoogleAuthResponse;
    if (token) await setCachedAuthToken(token);
    if (user) await saveUserToStorage(user);
    return response.data as GoogleAuthResponse;
  } catch (error: any) {
    // The account picker remembers the choice; clear it so a retry can pick another account.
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
  const mod = getGoogleModule();
  try {
    if (mod && configured) await mod.GoogleSignin.signOut();
  } catch (error) {
    logger.warn('Google signOut failed:', error);
  }
};
