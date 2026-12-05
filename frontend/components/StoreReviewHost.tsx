import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import StoreReviewModal from './StoreReviewModal';
import { getUserFromStorage } from '../services/auth';
import {
  isNativeStoreReviewSupported,
  isStoreReviewPromptEligible,
  markCancelled,
  markTryLater,
  msUntilStoreReviewEligible,
  requestNativeStoreReview,
} from '../services/storeReviewService';
import logger from '../utils/logger';

/** Let store/OTA update alerts + brand campaign settle first. */
const STARTUP_SETTLE_MS = 5_000;
const FOREGROUND_DEBOUNCE_MS = 60_000;

/**
 * Soft-ask for App Store / Play Store reviews.
 * First show ~2 minutes after first session; Try later = 24h; Cancel = 7 days.
 */
export default function StoreReviewHost() {
  const [visible, setVisible] = useState(false);
  const [rating, setRating] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastCheckRef = useRef(0);
  const shownThisSessionRef = useRef(false);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const schedule = useCallback(
    async (force = false) => {
      if (!isNativeStoreReviewSupported()) return;
      if (shownThisSessionRef.current) return;

      const now = Date.now();
      if (!force && now - lastCheckRef.current < FOREGROUND_DEBOUNCE_MS) return;
      lastCheckRef.current = now;

      const user = await getUserFromStorage();
      if (!user) return;

      clearTimer();

      try {
        const waitMs = await msUntilStoreReviewEligible();
        if (!Number.isFinite(waitMs)) return;

        timerRef.current = setTimeout(async () => {
          try {
            if (shownThisSessionRef.current) return;
            const stillOk = await isStoreReviewPromptEligible();
            if (!stillOk) {
              // Cooldown may have moved; reschedule quietly
              void schedule(true);
              return;
            }
            const authed = await getUserFromStorage();
            if (!authed) return;
            shownThisSessionRef.current = true;
            setVisible(true);
          } catch (error) {
            logger.debug('[StoreReviewHost] show check failed', error);
          }
        }, waitMs);
      } catch (error) {
        logger.debug('[StoreReviewHost] schedule failed', error);
      }
    },
    [clearTimer]
  );

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const boot = setTimeout(() => {
      void schedule(true);
    }, STARTUP_SETTLE_MS);
    return () => {
      clearTimeout(boot);
      clearTimer();
    };
  }, [schedule, clearTimer]);

  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const onChange = (state: AppStateStatus) => {
      if (state === 'active') void schedule(false);
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, [schedule]);

  const close = useCallback(() => {
    setVisible(false);
    setRating(false);
  }, []);

  const onRate = useCallback(async () => {
    setRating(true);
    try {
      await requestNativeStoreReview();
    } finally {
      close();
    }
  }, [close]);

  const onTryLater = useCallback(async () => {
    close();
    clearTimer();
    await markTryLater();
    // Next launch / foreground after 24h will reschedule.
    shownThisSessionRef.current = false;
  }, [close, clearTimer]);

  const onCancel = useCallback(async () => {
    close();
    clearTimer();
    await markCancelled();
    shownThisSessionRef.current = false;
  }, [close, clearTimer]);

  if (Platform.OS === 'web') return null;

  return (
    <StoreReviewModal
      visible={visible}
      rating={rating}
      onRate={onRate}
      onTryLater={onTryLater}
      onCancel={onCancel}
    />
  );
}
