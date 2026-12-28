import type { Metadata } from "next";
import { config } from "./config";

const APP_NAME = "Taatom";
export const DEFAULT_SEO_TITLE = "Taatom — Travel Journal App & Travel Stories";
const DEFAULT_DESCRIPTION =
  "Discover trips, stories, and travelers around the world. Share your journey with photos, location, and music. Join Taatom and bring your travel stories to life.";
const KEYWORDS = [
  "Taatom",
  "travel",
  "travel journal",
  "travel stories",
  "travel app",
  "trips",
  "travelers",
  "share trips",
  "travel photos",
  "travel community",
  "adventure",
  "explore",
];

export const DEFAULT_OG_IMAGE = "/social-preview";

function isLocalHost(hostname: string): boolean {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h === "::1" ||
    h === "::" ||
    h === "0.0.0.0" ||
    /^127\./.test(h) ||
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    /^169\.254\./.test(h)
  );
}

/** Public origin shared by metadata, structured data, robots, and the sitemap. */
export function getSeoBaseUrl(): string {
  const raw = typeof config.webUrl === "string" ? config.webUrl.trim() : "";
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (!raw || isLocalHost(u.hostname)) return "https://taatom.com";
    return u.origin;
  } catch {
    return "https://taatom.com";
  }
}

export function seoUrl(path = "/"): string {
  const base = getSeoBaseUrl();
  const clean = path.split(/[?#]/)[0];
  const normalized = clean ? (clean.startsWith("/") ? clean : `/${clean}`) : "/";
  return `${base}${normalized === "/" ? "" : normalized.replace(/\/+$/, "")}`;
}

export function truncateSeoText(value: string, max: number): string {
  const text = value.replace(/\s+/g, " ").trim();
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  const cut = chars.slice(0, max - 1).join("");
  const lastSpace = cut.lastIndexOf(" ");
  const shortened = lastSpace >= Math.floor(max * 0.6) ? cut.slice(0, lastSpace) : cut;
  return `${shortened.replace(/[\s,;:.\-–—·]+$/u, "")}…`;
}

export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [{ name: "Home", path: "/" }, ...items].map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: seoUrl(item.path),
    })),
  };
}

export function createMetadata(overrides: {
  title?: string | null;
  description?: string | null;
  image?: string | null;
  path?: string;
  noIndex?: boolean;
  omitCanonical?: boolean;
  /** Use `article` for shareable trip/post pages (W-06). */
  openGraphType?: "website" | "article";
  /** Defaults to 1200×630 for the generated social preview. */
  ogImageSize?: { width: number; height: number };
  /** Alt for OG/Twitter image (e.g. post caption snippet). */
  ogImageAlt?: string;
  publishedTime?: string;
  modifiedTime?: string;
  tags?: string[];
}): Metadata {
  const base = getSeoBaseUrl();
  const metadataBaseUrl = new URL(base);
  const canonical = seoUrl(overrides.path ?? "");
  const rawTitle = overrides.title?.replace(/\s+/g, " ").trim()
    .replace(/(?:\s*[·|—–-]\s*Taatom)+$/i, "")
    .trim();

  let title = DEFAULT_SEO_TITLE;
  if (rawTitle) {
    const branded = `${rawTitle} · ${APP_NAME}`;
    if (/\bTaatom\b/i.test(rawTitle)) {
      title = truncateSeoText(rawTitle, 60);
    } else if (Array.from(branded).length <= 60) {
      title = branded;
    } else {
      title = truncateSeoText(rawTitle, 60);
    }
  }

  const description = truncateSeoText(
    overrides.description?.trim() || DEFAULT_DESCRIPTION,
    160
  );
  const rawImage = typeof overrides.image === "string" ? overrides.image.trim() : "";
  const validImage = rawImage && rawImage !== "null" && rawImage !== "undefined" ? rawImage : "";
  const image = validImage
    ? (/^https?:\/\//i.test(validImage)
        ? validImage
        : validImage.startsWith("//")
          ? `https:${validImage}`
          : `${base}${validImage.startsWith("/") ? "" : "/"}${validImage}`)
    : `${base}${DEFAULT_OG_IMAGE}`;
  const ogType = overrides.openGraphType ?? "website";
  const imgAlt = overrides.ogImageAlt ?? (rawTitle || "Taatom — travel journal and travel stories");
  const dimensions = validImage
    ? overrides.ogImageSize
    : { width: 1200, height: 630 };

  const commonOpenGraph = {
    title,
    description,
    url: canonical,
    siteName: APP_NAME,
    locale: "en_US",
    images: [{ url: image, ...dimensions, alt: imgAlt }],
  };

  return {
    title: { absolute: title },
    description,
    keywords: KEYWORDS,
    authors: [{ name: APP_NAME, url: base }],
    creator: APP_NAME,
    publisher: APP_NAME,
    metadataBase: metadataBaseUrl,
    alternates: overrides.omitCanonical || overrides.noIndex ? null : { canonical },
    openGraph:
      ogType === "article"
        ? {
            ...commonOpenGraph,
            type: "article",
            ...(overrides.publishedTime ? { publishedTime: overrides.publishedTime } : {}),
            ...(overrides.modifiedTime ? { modifiedTime: overrides.modifiedTime } : {}),
            ...(overrides.tags ? { tags: overrides.tags } : {}),
          }
        : { ...commonOpenGraph, type: "website" },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [{ url: image, alt: imgAlt }],
    },
    robots: overrides.noIndex
      ? { index: false, follow: false }
      : {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            "max-image-preview": "large",
            "max-snippet": -1,
            "max-video-preview": -1,
          },
        },
    category: "travel",
  };
}

export function mergeMetadata(base: Metadata, patch: Metadata): Metadata {
  return {
    ...base,
    ...patch,
    openGraph: { ...base.openGraph, ...patch.openGraph },
    twitter: { ...base.twitter, ...patch.twitter },
  };
}
