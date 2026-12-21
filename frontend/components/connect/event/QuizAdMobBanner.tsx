/**
 * Real AdMob banner for the quiz screen (iOS).
 *
 * Loaded lazily by QuizBannerAds — importing react-native-google-mobile-ads at
 * module load crashes when the native module is not linked (Expo Go, old dev builds).
 *
 * One <BannerAd> stays mounted for the whole quiz. Every `refreshMs` we call
 * `load()` on it, so a new ad swaps in place while the current one stays visible.
 * Question changes never remount it, so rotation is independent of the quiz.
 */

import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import { BannerAd, BannerAdSize } from 'react-native-google-mobile-ads';
import { ADMOB } from '../../../constants/admob';
import { getAdRequestOptions } from '../../../services/adRequestOptions';
import logger from '../../../utils/logger';
import { QUIZ_BANNER_ROTATE_MS } from './eventUi';

/** BannerAdSize.BANNER is 320x50. */
const BANNER_HEIGHT = 50;

type Status = 'loading' | 'loaded' | 'failed';

type Props = {
  unitId?: string;
  refreshMs?: number;
};

const DEFAULT_UNIT_ID = Platform.OS === 'android' ? ADMOB.android.quizBanner : ADMOB.ios.quizBanner;

function QuizAdMobBanner({ unitId = DEFAULT_UNIT_ID, refreshMs = QUIZ_BANNER_ROTATE_MS }: Props) {
  const adRef = useRef<BannerAd>(null);
  const [status, setStatus] = useState<Status>('loading');
  const loadedOnceRef = useRef(false);

  useEffect(() => {
    const id = setInterval(() => {
      // Do not burn ad requests while the app is in the background.
      if (AppState.currentState !== 'active') return;
      adRef.current?.load();
    }, refreshMs);
    return () => clearInterval(id);
  }, [refreshMs]);

  const onLoaded = useCallback(() => {
    loadedOnceRef.current = true;
    setStatus('loaded');
  }, []);

  const onFailed = useCallback((error: unknown) => {
    logger.warn('[QuizBanner] Ad failed to load', error);
    // A failed refresh keeps the previous ad on screen; only collapse if nothing ever loaded.
    if (!loadedOnceRef.current) setStatus('failed');
  }, []);

  return (
    <View
      style={[styles.slot, status === 'failed' ? styles.slotCollapsed : null]}
      accessibilityLabel="Advertisement"
    >
      <BannerAd
        ref={adRef}
        unitId={unitId}
        size={BannerAdSize.BANNER}
        requestOptions={getAdRequestOptions()}
        onAdLoaded={onLoaded}
        onAdFailedToLoad={onFailed}
      />
    </View>
  );
}

export default memo(QuizAdMobBanner);

const styles = StyleSheet.create({
  slot: {
    height: BANNER_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  slotCollapsed: { height: 0 },
});
