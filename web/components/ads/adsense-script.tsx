"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { getAdSenseClientId, isAdSenseEnabled } from "../../lib/adsense";

/**
 * Pages allowed to load AdSense.
 *
 * Google Publisher Policies (inventory value) forbid ads on screens without
 * substantial publisher content. Loading ads on feed/shorts/watch/discover
 * (thin UGC shells) is a common "low-value content" review failure.
 *
 * Until AdSense site approval is stable, inventory is limited to long-form
 * editorial pages we control. Re-enable UGC ads only via
 * NEXT_PUBLIC_ADSENSE_UGC_ENABLED=true after approval.
 */
const EDITORIAL_AD_PATTERNS = [
  /^\/guides\/?$/,
  /^\/guides\/[^/]+\/?$/,
  /^\/blog\/?$/,
  /^\/blog\/[^/]+\/?$/,
  /^\/features\/?$/,
  /^\/about\/?$/,
  /^\/help\/?$/,
  /^\/editorial-standards\/?$/,
  /^\/contact\/?$/,
];

const UGC_AD_PATTERNS = [
  /^\/locale\/[^/]+\/?$/,
  /^\/trip\/[^/]+\/?$/,
  /^\/profile\/[^/]+\/?$/,
  /^\/journeys\/[^/]+\/?$/,
  /^\/feed\/?$/,
  /^\/shorts\/?$/,
  /^\/watch(\/[^/]+)?\/?$/,
  /^\/discover\/?$/,
];

function ugcAdsEnabled(): boolean {
  const v = (process.env.NEXT_PUBLIC_ADSENSE_UGC_ENABLED || "").trim().toLowerCase();
  return v === "true" || v === "1";
}

export function isAdEligiblePath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  if (EDITORIAL_AD_PATTERNS.some((re) => re.test(pathname))) return true;
  return ugcAdsEnabled() && UGC_AD_PATTERNS.some((re) => re.test(pathname));
}

const LOADER_ID = "adsense-loader";

/**
 * Loads the AdSense bootstrap once, the first time the visitor reaches an
 * ad-eligible page. Injected as a plain <script> (not next/script): next/script
 * adds a `data-nscript` attribute, which AdSense rejects with
 * "AdSense head tag doesn't support data-nscript attribute".
 */
export function AdSenseScript() {
  const pathname = usePathname();
  const client = isAdSenseEnabled() ? getAdSenseClientId() : null;
  const eligible = !!client && isAdEligiblePath(pathname);

  useEffect(() => {
    if (!eligible || !client || document.getElementById(LOADER_ID)) return;
    const script = document.createElement("script");
    script.id = LOADER_ID;
    script.async = true;
    script.crossOrigin = "anonymous";
    script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(client)}`;
    document.head.appendChild(script);
  }, [eligible, client]);

  return null;
}
