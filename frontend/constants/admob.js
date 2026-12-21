/**
 * AdMob configuration for Taatom.
 * app-ads.txt line: google.com, pub-6362359854606661, DIRECT, f08c47fec0942fa0
 *
 * IMPORTANT: App ID vs Ad Unit ID
 * - App ID (e.g. ca-app-pub-6362359854606661~9610954911): Identifies your app in AdMob.
 *   Set in app.json plugin "react-native-google-mobile-ads" (androidAppId / iosAppId).
 *   One per app (or one per platform if you have separate iOS/Android apps in AdMob).
 * - Ad Unit ID (e.g. ca-app-pub-6362359854606661/3257756403): Identifies a specific ad placement.
 *   Use test unit IDs in __DEV__ to avoid invalid traffic (Apple/Google policy).
 *   Use production unit IDs only in production builds.
 *
 * Apple policy: Do not use production ad unit IDs in development; use test IDs to avoid
 * invalid traffic and policy violations. See AdMob testing docs.
 */

const env = typeof process !== 'undefined' && process.env ? process.env : {};
const liveUnit = (envValue, fallback) => {
  const value = typeof envValue === 'string' ? envValue.trim() : '';
  return value || fallback;
};

// Set to true to enforce Test Ad Unit IDs globally (even in production builds) until the AdMob account is fully approved.
const FORCE_TEST_ADS = false;

/** Set EXPO_PUBLIC_ADMOB_ENABLED=false to disable ads and skip ATT entirely. */
export function isAdsEnabled() {
  const flag = env.EXPO_PUBLIC_ADMOB_ENABLED;
  if (typeof flag === 'string' && flag.trim().toLowerCase() === 'false') {
    return false;
  }
  return true;
}

export const ADMOB = {
  /** Publisher ID (used in app-ads.txt) */
  publisherId: 'pub-6362359854606661',
  forceTestAds: FORCE_TEST_ADS,

  /**
   * Android ad unit IDs.
   * Get these from AdMob → Your Android app → Ad units.
   * In __DEV__ we use test IDs (see NativeAdCard for native test ID).
   */
  android: {
    banner: (__DEV__ || FORCE_TEST_ADS)
      ? 'ca-app-pub-3940256099942544/6300978111'
      : liveUnit(env.EXPO_PUBLIC_ADMOB_ANDROID_BANNER_UNIT_ID, 'ca-app-pub-6362359854606661/7027944948'),
    /** Quiz screen bottom banner (refreshes every 10s while a quiz is in progress). */
    quizBanner: (__DEV__ || FORCE_TEST_ADS)
      ? 'ca-app-pub-3940256099942544/6300978111'
      : liveUnit(env.EXPO_PUBLIC_ADMOB_ANDROID_QUIZ_BANNER_UNIT_ID, 'ca-app-pub-6362359854606661/6021631097'),
    interstitial: (__DEV__ || FORCE_TEST_ADS)
      ? 'ca-app-pub-3940256099942544/1033173712'
      : liveUnit(env.EXPO_PUBLIC_ADMOB_ANDROID_INTERSTITIAL_UNIT_ID, 'ca-app-pub-6362359854606661/XXXXXXXXXX'),
    /** Standard rewarded (optional). Watch prefers rewardedInterstitial when set. */
    rewarded: (__DEV__ || FORCE_TEST_ADS)
      ? 'ca-app-pub-3940256099942544/5224354917'
      : liveUnit(env.EXPO_PUBLIC_ADMOB_ANDROID_REWARDED_UNIT_ID, 'ca-app-pub-6362359854606661/XXXXXXXXXX'),
    /** Rewarded interstitial — long-video / Watch pre-roll (LLD: rewarded preferred). */
    rewardedInterstitial: (__DEV__ || FORCE_TEST_ADS)
      ? 'ca-app-pub-3940256099942544/5354046379'
      : liveUnit(
          env.EXPO_PUBLIC_ADMOB_ANDROID_REWARDED_INTERSTITIAL_UNIT_ID,
          'ca-app-pub-6362359854606661/2698822622'
        ),
    /** Native Advanced (home + shorts). Production: ca-app-pub-6362359854606661/8141104654 */
    native: (__DEV__ || FORCE_TEST_ADS)
      ? 'ca-app-pub-3940256099942544/2247696110'
      : liveUnit(env.EXPO_PUBLIC_ADMOB_ANDROID_NATIVE_UNIT_ID, 'ca-app-pub-6362359854606661/8141104654'),
    /** Home-feed native ads. Android has no separate feed unit yet, so it shares `native`. */
    feedNative: (__DEV__ || FORCE_TEST_ADS)
      ? 'ca-app-pub-3940256099942544/2247696110'
      : liveUnit(
          env.EXPO_PUBLIC_ADMOB_ANDROID_FEED_NATIVE_UNIT_ID || env.EXPO_PUBLIC_ADMOB_ANDROID_NATIVE_UNIT_ID,
          'ca-app-pub-6362359854606661/8141104654'
        ),
  },

  /**
   * iOS ad unit IDs.
   * Get these from AdMob → Your iOS app → Ad units.
   */
  ios: {
    banner: (__DEV__ || FORCE_TEST_ADS)
      ? 'ca-app-pub-3940256099942544/2934735716'
      : liveUnit(env.EXPO_PUBLIC_ADMOB_IOS_BANNER_UNIT_ID, 'ca-app-pub-6362359854606661/2303221559'),
    /** Quiz screen bottom banner (refreshes every 10s while a quiz is in progress). */
    quizBanner: (__DEV__ || FORCE_TEST_ADS)
      ? 'ca-app-pub-3940256099942544/2934735716'
      : liveUnit(env.EXPO_PUBLIC_ADMOB_IOS_QUIZ_BANNER_UNIT_ID, 'ca-app-pub-6362359854606661/7939191305'),
    interstitial: (__DEV__ || FORCE_TEST_ADS)
      ? 'ca-app-pub-3940256099942544/4411468910'
      : liveUnit(env.EXPO_PUBLIC_ADMOB_IOS_INTERSTITIAL_UNIT_ID, 'ca-app-pub-6362359854606661/XXXXXXXXXX'),
    rewarded: (__DEV__ || FORCE_TEST_ADS)
      ? 'ca-app-pub-3940256099942544/1712485313'
      : liveUnit(env.EXPO_PUBLIC_ADMOB_IOS_REWARDED_UNIT_ID, 'ca-app-pub-6362359854606661/XXXXXXXXXX'),
    /** Rewarded interstitial — Watch / long-video. Production: …/4698300005 */
    rewardedInterstitial: (__DEV__ || FORCE_TEST_ADS)
      ? 'ca-app-pub-3940256099942544/6978759866'
      : liveUnit(
          env.EXPO_PUBLIC_ADMOB_IOS_REWARDED_INTERSTITIAL_UNIT_ID,
          'ca-app-pub-6362359854606661/4698300005'
        ),
    /** Native Advanced (shorts). iOS uses the same unit as the feed. Production: ca-app-pub-6362359854606661/6183226310 */
    native: (__DEV__ || FORCE_TEST_ADS)
      ? 'ca-app-pub-3940256099942544/3986624511'
      : liveUnit(env.EXPO_PUBLIC_ADMOB_IOS_NATIVE_UNIT_ID, 'ca-app-pub-6362359854606661/6183226310'),
    /** Native Advanced (home feed) — dedicated unit. Production: ca-app-pub-6362359854606661/6183226310 */
    feedNative: (__DEV__ || FORCE_TEST_ADS)
      ? 'ca-app-pub-3940256099942544/3986624511'
      : liveUnit(env.EXPO_PUBLIC_ADMOB_IOS_FEED_NATIVE_UNIT_ID, 'ca-app-pub-6362359854606661/6183226310'),
  },
};
