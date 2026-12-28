import type { MetadataRoute } from "next";
import { getSeoBaseUrl } from "../lib/seo";
import { API_V1_ABS } from "../lib/constants";

/** Rebuild the sitemap at most hourly. */
export const revalidate = 3600;

const LOCALE_PAGE_SIZE = 100;
// Leave room for trips, profiles, and editorial pages within the 50,000-URL sitemap limit.
const MAX_LOCALE_PAGES = 450;
const POST_PAGE_SIZE = 50;
const MAX_POST_PAGES = 20;
const FETCH_TIMEOUT_MS = 10_000;

type SitemapLocale = { _id: string; updatedAt?: string; createdAt?: string };
type SitemapPost = {
  _id: string;
  type?: string;
  createdAt?: string;
  updatedAt?: string;
  user?: { _id?: string } | string;
};

/** Anonymous (logged-out) GET — the sitemap lists only what a public visitor can read. */
async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${API_V1_ABS}${path}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      next: { revalidate },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

async function fetchAllLocales(): Promise<SitemapLocale[]> {
  const all: SitemapLocale[] = [];
  const seenCursors = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < MAX_LOCALE_PAGES; page += 1) {
    const qs = new URLSearchParams({ limit: String(LOCALE_PAGE_SIZE) });
    if (cursor) qs.set("cursor", cursor);
    type LocalePage = {
      locales?: SitemapLocale[];
      pagination?: { hasMore?: boolean; nextCursor?: string | null };
    };
    const path = `/locales?${qs.toString()}`;
    const data = (await getJson<LocalePage>(path)) ?? (await getJson<LocalePage>(path));
    for (const locale of data?.locales ?? []) {
      all.push({ _id: locale._id, updatedAt: locale.updatedAt, createdAt: locale.createdAt });
    }
    cursor = data?.pagination?.hasMore ? data.pagination.nextCursor ?? null : null;
    if (!cursor || seenCursors.has(cursor)) break;
    seenCursors.add(cursor);
  }
  return all;
}

/** Recent photo posts from public profiles (the backend applies privacy for anonymous viewers). */
async function fetchPublicPosts(): Promise<SitemapPost[]> {
  const all: SitemapPost[] = [];
  for (let page = 1; page <= MAX_POST_PAGES; page += 1) {
    const data = await getJson<{ posts?: SitemapPost[] }>(`/posts?page=${page}&limit=${POST_PAGE_SIZE}`);
    const posts = data?.posts ?? [];
    all.push(...posts);
    if (posts.length < POST_PAGE_SIZE) break;
  }
  return all;
}

function toDate(value?: string): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Must match the Search Console property host (https://taatom.com). Localhost
  // entries cause "URL not allowed" on every sitemap URL.
  const base = getSeoBaseUrl();

  const staticEntries: MetadataRoute.Sitemap = [
    { url: base, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/locale`, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/guides`, changeFrequency: "weekly", priority: 0.9 },
    { url: `${base}/features`, changeFrequency: "monthly", priority: 0.85 },
    { url: `${base}/blog`, changeFrequency: "weekly", priority: 0.85 },
    { url: `${base}/about`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/help`, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/editorial-standards`, changeFrequency: "monthly", priority: 0.75 },
    { url: `${base}/download`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/community-guidelines`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/contact`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/privacy`, changeFrequency: "yearly", priority: 0.4 },
    { url: `${base}/terms`, changeFrequency: "yearly", priority: 0.4 },
    { url: `${base}/copyrights`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${base}/child-safety`, changeFrequency: "yearly", priority: 0.3 },
  ];

  const { GUIDES } = await import("../lib/guides");
  const guideEntries: MetadataRoute.Sitemap = GUIDES.map((g) => ({
    url: `${base}/guides/${g.slug}`,
    lastModified: toDate(g.updatedAt),
    changeFrequency: "monthly" as const,
    priority: 0.85,
  }));

  const { BLOG_POSTS } = await import("../lib/blog");
  const blogEntries: MetadataRoute.Sitemap = BLOG_POSTS.map((post) => ({
    url: `${base}/blog/${post.slug}`,
    lastModified: toDate(post.updatedAt),
    changeFrequency: "monthly" as const,
    priority: 0.8,
  }));

  const [locales, posts] = await Promise.all([fetchAllLocales(), fetchPublicPosts()]);

  const localeEntries: MetadataRoute.Sitemap = locales
    .filter((l) => typeof l._id === "string" && l._id)
    .map((l) => ({
      url: `${base}/locale/${encodeURIComponent(l._id)}`,
      lastModified: toDate(l.updatedAt) ?? toDate(l.createdAt),
      changeFrequency: "weekly",
      priority: 0.8,
    }));

  const tripEntries: MetadataRoute.Sitemap = posts
    // Long videos redirect to /watch, which requires sign-in and is disallowed by robots.
    .filter((p) => typeof p._id === "string" && p._id && p.type !== "long_video")
    .map((p) => ({
      url: `${base}/trip/${encodeURIComponent(p._id)}`,
      lastModified: toDate(p.updatedAt) ?? toDate(p.createdAt),
      changeFrequency: "monthly",
      priority: 0.6,
    }));

  // Public profiles = authors of the public posts above (most recent activity wins).
  const profileLastActive = new Map<string, Date | undefined>();
  for (const p of posts) {
    const userId = typeof p.user === "string" ? p.user : p.user?._id;
    if (!userId) continue;
    const when = toDate(p.updatedAt) ?? toDate(p.createdAt);
    const prev = profileLastActive.get(userId);
    if (!profileLastActive.has(userId) || (when && (!prev || when > prev))) {
      profileLastActive.set(userId, when);
    }
  }
  const profileEntries: MetadataRoute.Sitemap = Array.from(profileLastActive, ([userId, lastModified]) => ({
    url: `${base}/profile/${encodeURIComponent(userId)}`,
    lastModified,
    changeFrequency: "weekly",
    priority: 0.5,
  }));

  const entries = [
    ...staticEntries,
    ...guideEntries,
    ...blogEntries,
    ...localeEntries,
    ...tripEntries,
    ...profileEntries,
  ];
  const seen = new Set<string>();
  const deduped = entries.filter((entry) => {
    if (seen.has(entry.url)) return false;
    seen.add(entry.url);
    return true;
  });

  // PostHog Logs: counts only, no URLs or user data. Never blocks or fails the sitemap.
  try {
    const { emitPosthogLog } = await import("../lib/posthog-logs");
    void emitPosthogLog(
      locales.length === 0 && posts.length === 0 ? "warn" : "info",
      locales.length === 0 && posts.length === 0
        ? "sitemap generated without backend data (locales and posts fetch returned nothing)"
        : "sitemap generated",
      { "sitemap.entries": deduped.length, "sitemap.locales": locales.length, "sitemap.posts": posts.length }
    );
  } catch {
    // ignore
  }
  return deduped;
}
