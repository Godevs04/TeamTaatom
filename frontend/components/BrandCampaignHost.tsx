import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import BrandCampaignModal from './BrandCampaignModal';
import {
  BrandCampaignPayload,
  dismissBrandCampaign,
  fetchActiveBrandCampaign,
} from '../services/brandCampaignService';
import { getUserFromStorage } from '../services/auth';
import logger from '../utils/logger';

const FOREGROUND_DEBOUNCE_MS = 45_000;

/**
 * Fetches the newest eligible brand campaign after auth is ready.
 * Shown after store/OTA update prompts (non-blocking relative to those Alerts).
 */
export default function BrandCampaignHost() {
  const [campaign, setCampaign] = useState<BrandCampaignPayload | null>(null);
  const [visible, setVisible] = useState(false);
  const lastFetchRef = useRef(0);
  const fetchingRef = useRef(false);

  const load = useCallback(async (force = false) => {
    const now = Date.now();
    if (!force && now - lastFetchRef.current < FOREGROUND_DEBOUNCE_MS) return;
    if (fetchingRef.current) return;

    const user = await getUserFromStorage();
    if (!user) return;

    fetchingRef.current = true;
    lastFetchRef.current = now;
    try {
      // Let force/soft update Alerts surface first
      await new Promise((r) => setTimeout(r, 1800));
      const next = await fetchActiveBrandCampaign();
      if (next?._id) {
        setCampaign(next);
        setVisible(true);
      } else {
        setCampaign(null);
        setVisible(false);
      }
    } catch (error) {
      logger.debug('[BrandCampaignHost] load failed', error);
    } finally {
      fetchingRef.current = false;
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      load(true);
    }, 2500);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    const onChange = (state: AppStateStatus) => {
      if (state === 'active') load(false);
    };
    const sub = AppState.addEventListener('change', onChange);
    return () => sub.remove();
  }, [load]);

  const onDismiss = useCallback(async () => {
    setVisible(false);
    const id = campaign?._id;
    setCampaign(null);
    if (id) await dismissBrandCampaign(id);
  }, [campaign?._id]);

  if (!campaign) return null;

  return (
    <BrandCampaignModal campaign={campaign} visible={visible} onDismiss={onDismiss} />
  );
}
