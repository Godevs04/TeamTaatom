/**
 * Web long-video ad breaks via AdSense display units (AdMob equivalent on mobile).
 */
import { canShowWatchAdBreak } from "./adsense";
import { api } from "./axios";

/** Max time to wait for an ad break UI before resuming playback. */
export const WATCH_AD_BREAK_TIMEOUT_MS = 8000;

/**
 * Whether a Watch ad break should pause playback and show the break UI.
 * Dev allows a placeholder when no AdSense slot is configured yet.
 */
export function shouldAttemptWatchAdBreak(): boolean {
  return canShowWatchAdBreak();
}

/**
 * Tell the server an ad break was actually shown, so it can pace ads (one break set per viewer
 * per video every 8h). Views alone must NOT consume the window — see backend viewWindow.js.
 */
export function recordLongVideoAdShown(postId: string, slotType?: string): void {
  if (!postId) return;
  void api
    .post("/analytics/events", {
      events: [
        {
          event: "long_video_ad_shown",
          platform: "web",
          timestamp: new Date().toISOString(),
          properties: { post_id: postId, slot_type: slotType, source: "web" },
        },
      ],
    })
    .catch(() => {});
}
