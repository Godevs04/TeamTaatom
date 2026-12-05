"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../context/auth-context";
import {
  BrandCampaignPayload,
  dismissBrandCampaign,
  fetchActiveBrandCampaign,
} from "../lib/brand-campaign";
import { BrandCampaignModal } from "./brand-campaign-modal";

const FOREGROUND_DEBOUNCE_MS = 45_000;

export function BrandCampaignHost() {
  const { user, isLoading } = useAuth();
  const [campaign, setCampaign] = useState<BrandCampaignPayload | null>(null);
  const lastFetchRef = useRef(0);
  const fetchingRef = useRef(false);

  const load = useCallback(
    async (force = false) => {
      if (!user || isLoading) return;
      const now = Date.now();
      if (!force && now - lastFetchRef.current < FOREGROUND_DEBOUNCE_MS) return;
      if (fetchingRef.current) return;
      fetchingRef.current = true;
      lastFetchRef.current = now;
      try {
        const next = await fetchActiveBrandCampaign();
        setCampaign(next);
      } finally {
        fetchingRef.current = false;
      }
    },
    [user, isLoading],
  );

  useEffect(() => {
    if (!user || isLoading) return undefined;
    const t = setTimeout(() => load(true), 1200);
    return () => clearTimeout(t);
  }, [user, isLoading, load]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible") load(false);
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [load]);

  const onDismiss = useCallback(async () => {
    const id = campaign?._id;
    setCampaign(null);
    if (id) await dismissBrandCampaign(id);
  }, [campaign?._id]);

  if (!campaign) return null;
  return <BrandCampaignModal campaign={campaign} onDismiss={onDismiss} />;
}
