import { cache } from "react";
import { API_V1_ABS } from "./constants";
import type { Locale } from "./api";

export type PublicLocaleResult = {
  locale: Locale | null;
  notFound: boolean;
};

/** Anonymous lookup for public destination pages. */
export const getPublicLocale = cache(async (id: string): Promise<PublicLocaleResult> => {
  // MongoDB also accepts 12-character strings as ObjectIds.
  if (!/^[a-f0-9]{24}$/i.test(id) && new TextEncoder().encode(id).length !== 12) {
    return { locale: null, notFound: true };
  }
  try {
    const res = await fetch(`${API_V1_ABS}/locales/${encodeURIComponent(id)}`, {
      // Image URLs are signed and expire after a few minutes.
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { locale: null, notFound: res.status === 404 || res.status === 410 };
    }
    const data = (await res.json()) as { locale?: Locale };
    return { locale: data.locale ?? null, notFound: !data.locale };
  } catch {
    return { locale: null, notFound: false };
  }
});

export function uniqueLocaleParts(parts: (string | undefined)[], exclude: string[] = []): string[] {
  const seen = new Set(exclude.map((p) => p.trim().toLowerCase()));
  const result: string[] = [];
  for (const part of parts) {
    const value = part?.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}
