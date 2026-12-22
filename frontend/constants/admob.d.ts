export const ADMOB: {
  publisherId: string;
  forceTestAds: boolean;
  android: {
    banner: string;
    quizBanner: string;
    interstitial: string;
    rewarded: string;
    rewardedInterstitial: string;
    native: string;
    feedNative: string;
  };
  ios: {
    banner: string;
    quizBanner: string;
    interstitial: string;
    rewarded: string;
    rewardedInterstitial: string;
    native: string;
    feedNative: string;
  };
};

export function isAdsEnabled(): boolean;
