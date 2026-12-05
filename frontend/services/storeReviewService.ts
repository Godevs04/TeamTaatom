import { Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as StoreReview from 'expo-store-review';
import logger from '../utils/logger';

const STORAGE_KEY = '@taatom:storeReviewPrompt';

/** Wait this long after first install/session before the first soft-ask. */
export const FIRST_PROMPT_DELAY_MS = 2 * 60 * 1000;
/** “Try later” → ask again after one day. */
export const TRY_LATER_COOLDOWN_MS = 24 * 60 * 60 * 1000;
/** “Cancel” → ask again after one week. */
export const CANCEL_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
/** After a native review request, stay quiet for a while. */
export const AFTER_REVIEW_COOLDOWN_MS = 90 * 24 * 60 * 60 * 1000;

const IOS_STORE_URL = 'https://apps.apple.com/app/id6757185352';
const ANDROID_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.taatom.app';

export type StoreReviewState = {
  /** First time we observed an authenticated session on this install. */
  firstSeenAt: number;
  /** Do not show the soft-ask until this timestamp. */
  nextEligibleAt: number;
  /** Last time we invoked the native/store review flow. */
  lastReviewRequestedAt: number | null;
};

function defaultState(now = Date.now()): StoreReviewState {
  return {
    firstSeenAt: now,
    nextEligibleAt: now + FIRST_PROMPT_DELAY_MS,
    lastReviewRequestedAt: null,
  };
}

export async function getStoreReviewState(): Promise<StoreReviewState> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const fresh = defaultState();
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      return fresh;
    }
    const parsed = JSON.parse(raw) as Partial<StoreReviewState>;
    const now = Date.now();
    const state: StoreReviewState = {
      firstSeenAt:
        typeof parsed.firstSeenAt === 'number' && parsed.firstSeenAt > 0
          ? parsed.firstSeenAt
          : now,
      nextEligibleAt:
        typeof parsed.nextEligibleAt === 'number' && parsed.nextEligibleAt > 0
          ? parsed.nextEligibleAt
          : now + FIRST_PROMPT_DELAY_MS,
      lastReviewRequestedAt:
        typeof parsed.lastReviewRequestedAt === 'number'
          ? parsed.lastReviewRequestedAt
          : null,
    };
    return state;
  } catch (error) {
    logger.debug('[storeReview] getState failed', error);
    return defaultState();
  }
}

async function saveStoreReviewState(state: StoreReviewState): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    logger.debug('[storeReview] saveState failed', error);
  }
}

export function isNativeStoreReviewSupported(): boolean {
  return Platform.OS === 'ios' || Platform.OS === 'android';
}

export function getStoreLabel(): 'App Store' | 'Play Store' {
  return Platform.OS === 'ios' ? 'App Store' : 'Play Store';
}

export async function getStoreListingUrl(): Promise<string> {
  try {
    const fromExpo = await StoreReview.storeUrl();
    if (fromExpo) return fromExpo;
  } catch {
    /* fall through */
  }
  return Platform.OS === 'ios' ? IOS_STORE_URL : ANDROID_STORE_URL;
}

/**
 * Soft-ask is eligible when:
 * - native platform
 * - past firstSeenAt + 2 minutes (encoded in nextEligibleAt on first run)
 * - past nextEligibleAt cooldown
 */
export async function isStoreReviewPromptEligible(
  now = Date.now()
): Promise<boolean> {
  if (!isNativeStoreReviewSupported()) return false;
  const state = await getStoreReviewState();
  const firstPromptReady = now - state.firstSeenAt >= FIRST_PROMPT_DELAY_MS;
  return firstPromptReady && now >= state.nextEligibleAt;
}

export async function markTryLater(): Promise<void> {
  const state = await getStoreReviewState();
  state.nextEligibleAt = Date.now() + TRY_LATER_COOLDOWN_MS;
  await saveStoreReviewState(state);
}

export async function markCancelled(): Promise<void> {
  const state = await getStoreReviewState();
  state.nextEligibleAt = Date.now() + CANCEL_COOLDOWN_MS;
  await saveStoreReviewState(state);
}

export async function markReviewRequested(): Promise<void> {
  const now = Date.now();
  const state = await getStoreReviewState();
  state.lastReviewRequestedAt = now;
  state.nextEligibleAt = now + AFTER_REVIEW_COOLDOWN_MS;
  await saveStoreReviewState(state);
}

/**
 * Prefer the in-app system review sheet; fall back to the public store listing.
 */
export async function requestNativeStoreReview(): Promise<'native' | 'store' | 'none'> {
  if (!isNativeStoreReviewSupported()) return 'none';

  try {
    const hasAction = await StoreReview.hasAction();
    if (hasAction) {
      await StoreReview.requestReview();
      await markReviewRequested();
      return 'native';
    }
  } catch (error) {
    logger.debug('[storeReview] requestReview failed', error);
  }

  try {
    const url = await getStoreListingUrl();
    const can = await Linking.canOpenURL(url);
    if (can) {
      await Linking.openURL(url);
      await markReviewRequested();
      return 'store';
    }
  } catch (error) {
    logger.debug('[storeReview] open store URL failed', error);
  }

  return 'none';
}

/** Ms until soft-ask becomes eligible (0 if already eligible). */
export async function msUntilStoreReviewEligible(now = Date.now()): Promise<number> {
  if (!isNativeStoreReviewSupported()) return Number.POSITIVE_INFINITY;
  const state = await getStoreReviewState();
  const firstGate = state.firstSeenAt + FIRST_PROMPT_DELAY_MS;
  const eligibleAt = Math.max(firstGate, state.nextEligibleAt);
  return Math.max(0, eligibleAt - now);
}
