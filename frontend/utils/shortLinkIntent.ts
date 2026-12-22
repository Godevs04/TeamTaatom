/**
 * Bookkeeping for https://taatom.com/s/:code links, so one tap opens the content exactly once
 * (the way YouTube / Instagram links behave).
 *
 * Expo Router opens the Universal Link by itself (it mounts app/s/[code].tsx); the root layout also
 * receives the same URL. Without coordination both open a resolver screen and the two fight over
 * the back stack — that was the endless "Opening…" loop.
 */

const openedAt = new Map<string, number>();

/** Called by the resolver screen the moment it starts handling a code. */
export function markShortLinkOpened(code: string) {
  const trimmed = String(code || '').trim();
  if (!trimmed) return;
  openedAt.set(trimmed, Date.now());
  // Keep the map tiny.
  if (openedAt.size > 40) {
    const oldest = openedAt.keys().next().value;
    if (oldest) openedAt.delete(oldest);
  }
}

/** True if a resolver already started for this code within `withinMs` (default 8s). */
export function wasShortLinkOpenedRecently(code: string, withinMs = 8000): boolean {
  const at = openedAt.get(String(code || '').trim());
  return !!at && Date.now() - at < withinMs;
}

export function shortCodeFromPath(path: string): string | null {
  const bare = String(path || '').split('?')[0];
  const match = bare.match(/^\/s\/([^/]+)/);
  return match?.[1] || null;
}
