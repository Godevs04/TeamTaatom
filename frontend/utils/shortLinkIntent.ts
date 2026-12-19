/** Tracks a fresh short-link open so Back onto /s/:code is not treated as a new tap. */

let lastIntent: { code: string; at: number } | null = null;

export function markShortLinkIntent(code: string) {
  const trimmed = String(code || '').trim();
  if (!trimmed) return;
  lastIntent = { code: trimmed, at: Date.now() };
}

export function consumeShortLinkIntent(code: string, maxAgeMs = 8000): boolean {
  const trimmed = String(code || '').trim();
  if (!lastIntent || lastIntent.code !== trimmed) return false;
  if (Date.now() - lastIntent.at > maxAgeMs) {
    lastIntent = null;
    return false;
  }
  lastIntent = null;
  return true;
}

export function shortCodeFromPath(path: string): string | null {
  const bare = String(path || '').split('?')[0];
  const match = bare.match(/^\/s\/([^/]+)/);
  return match?.[1] || null;
}
