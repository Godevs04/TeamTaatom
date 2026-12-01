"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { getAdSenseClientId, isAdSenseEnabled } from "../../lib/adsense";

/**
 * Pages allowed to load AdSense.
 *
 * Google Publisher Policies (inventory value) forbid ads on screens without
 * publisher content, under construction, or used only for navigation/alerts.
 * Do NOT load the script on the marketing homepage, auth, legal stubs, or
 * empty utility screens — that is a common "low-value content" review fail.
 *
 * Eligible inventory = editorial + public UGC detail pages + logged-in feeds
 * that actually render posts/videos as publisher content.
 */
const AD_ELIGIBLE_PATTERNS = [
  // Long-form editorial (primary review surface)
  /^\/guides\/?$/,
  /^\/guides\/[^/]+\/?$/,
  /^\/blog\/?$/,
  /^\/blog\/[^/]+\/?$/,
  /^\/features\/?$/,
  /^\/about\/?$/,
  // Public UGC that renders real place / trip / profile content
  /^\/locale\/?$/,
  /^\/locale\/[^/]+\/?$/,
  /^\/trip\/[^/]+\/?$/,
  /^\/profile\/[^/]+\/?$/,
  /^\/journeys\/[^/]+\/?$/,
  /^\/hashtag\/[^/]+\/?$/,
  // Authenticated product surfaces that show user posts / videos
  /^\/feed\/?$/,
  /^\/shorts\/?$/,
  /^\/watch(\/[^/]+)?\/?$/,
  /^\/discover\/?$/,
];

export function isAdEligiblePath(pathname: string | null | undefined): boolean {
  return !!pathname && AD_ELIGIBLE_PATTERNS.some((re) => re.test(pathname));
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
