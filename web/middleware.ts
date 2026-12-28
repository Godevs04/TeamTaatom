import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { API_V1_ABS, BACKEND_ORIGIN } from "./lib/constants";

// Auth routes that logged-in users should not see (redirect to feed)
const AUTH_ROUTES = ["/auth/login", "/auth/register"];

// Protect routes that require auth; redirect to landing when not authenticated
const PROTECTED_PREFIXES = [
  "/onboarding",
  "/feed",
  "/shorts",
  "/saved",
  "/locale",
  "/search",
  "/create",
  "/profile",
  "/trip",
  "/watch",
  "/settings",
  "/collections",
  "/activity",
  "/chat",
  "/notifications",
  "/journeys",
  "/navigate",
  "/connect",
  "/discover",
  "/hashtag",
  "/creator-monetization",
  "/upload-long-video",
];

function isAuthRoute(pathname: string) {
  return AUTH_ROUTES.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

/**
 * Read-only pages that logged-out visitors (and Google / AdSense crawlers) may
 * view: the places directory, a place, a single trip, and a profile. The backend
 * still enforces profile privacy for anonymous viewers (private / followers-only
 * content is not returned), and every interaction (like, comment, follow, save,
 * navigate) still requires sign-in.
 */
const PUBLIC_READ_PATTERNS = [
  /^\/locale\/?$/,
  /^\/locale\/[^/]+\/?$/,
  /^\/trip\/[^/]+\/?$/,
  /^\/profile\/[^/]+\/?$/,
  // Connect page detail — privacy still enforced by API (isPrivateLocked)
  /^\/connect\/page\/[^/]+\/?$/,
];

function isPublicRead(pathname: string) {
  return PUBLIC_READ_PATTERNS.some((re) => re.test(pathname));
}

function isProtected(pathname: string) {
  if (isPublicRead(pathname)) return false;
  return PROTECTED_PREFIXES.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Android App Links / Digital Asset Links — never intercept or redirect.
  if (pathname.startsWith("/.well-known/")) {
    return NextResponse.next();
  }

  // Smart store redirects for real mobile browsers only.
  // Never bounce Googlebot / AdsBot / other crawlers — they need the HTML page
  // (AdSense "low value content" reviews fail when key URLs 302 to app stores).
  if (pathname === "/download" || pathname.startsWith("/download/")) {
    const userAgent = req.headers.get("user-agent") || "";
    const isBot =
      /Googlebot|AdsBot|Mediapartners-Google|Bingbot|Slurp|DuckDuckBot|Baiduspider|YandexBot|facebookexternalhit|Twitterbot|LinkedInBot|Applebot/i.test(
        userAgent
      );
    if (!isBot) {
      const isAndroid = /Android/i.test(userAgent);
      const isIOS = /iPhone|iPad|iPod/i.test(userAgent);
      if (isAndroid) {
        return NextResponse.redirect(
          "https://play.google.com/store/apps/details?id=com.taatom.app&pcampaignid=web_share"
        );
      }
      if (isIOS) {
        return NextResponse.redirect("https://apps.apple.com/app/id6757185352");
      }
    }
  }

  // Intercept short URLs
  if (pathname.startsWith("/s/")) {
    const match = pathname.match(/^\/s\/([^\/]+)$/);
    const shortCode = match ? match[1] : null;
    if (shortCode) {
      try {
        const res = await fetch(`${BACKEND_ORIGIN}/s/${shortCode}`);
        if (res.status === 200) {
          const html = await res.text();

          const userAgent = req.headers.get("user-agent") || "";
          // WhatsApp / iMessage / social scrapers need stable HTML with og:image —
          // never 302 them away or previews collapse to plain text.
          const isShareBot =
            /WhatsApp|facebookexternalhit|Facebot|Twitterbot|LinkedInBot|Slackbot|Discordbot|TelegramBot|Googlebot|Bingbot|Applebot|Pinterest|Embedly|redditbot|SkypeUriPreview|vkShare|Iframely|Quora Link Preview|bitlybot|Tumblr|Yahoo! Slurp/i.test(
              userAgent
            );
          const isMobile =
            /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(userAgent);

          if (isShareBot || isMobile) {
            return new NextResponse(html, {
              headers: {
                "Content-Type": "text/html; charset=utf-8",
                "Cache-Control": isShareBot
                  ? "public, max-age=600"
                  : "private, no-store",
              },
            });
          }

          const urlMatch = html.match(/universalLink\s*=\s*['"]([^'"]+)['"]/);
          if (urlMatch && urlMatch[1]) {
            const targetUrl = new URL(urlMatch[1]);
            // If fallback still points at /s/ itself (e.g. shorts), keep OG HTML
            if (targetUrl.pathname.startsWith("/s/")) {
              return new NextResponse(html, {
                headers: { "Content-Type": "text/html; charset=utf-8" },
              });
            }
            let path = targetUrl.pathname;
            if (path.startsWith("/journey/")) {
              const id = path.substring("/journey/".length);
              path = `/journeys/${id}`;
            } else if (path.startsWith("/watch/")) {
              // keep /watch/:id
            } else if (path.startsWith("/post/")) {
              const id = path.substring("/post/".length);
              path = `/trip/${id}`;
            } else if (path.startsWith("/connect/page/")) {
              // keep /connect/page/:id (now public-read)
            }
            const redirectUrl = req.nextUrl.clone();
            redirectUrl.pathname = path;
            redirectUrl.search = targetUrl.search || "";
            return NextResponse.redirect(redirectUrl);
          }
        }
      } catch (err) {
        console.error("Error resolving short URL:", err);
      }
    }
  }

  // Intercept universal link paths directly accessed on web
  if (pathname.startsWith("/post/")) {
    const id = pathname.substring(6);
    const redirectUrl = req.nextUrl.clone();
    redirectUrl.pathname = `/trip/${id}`;
    return NextResponse.redirect(redirectUrl);
  }

  if (pathname.startsWith("/journey/")) {
    const id = pathname.substring(9);
    const redirectUrl = req.nextUrl.clone();
    redirectUrl.pathname = `/journeys/${id}`;
    return NextResponse.redirect(redirectUrl);
  }

  // Cashfree subscription return_url may receive POST (form body); pages only handle GET.
  if (req.method === "POST" && /^\/connect\/page\/[^/]+$/.test(pathname)) {
    const url = req.nextUrl.clone();
    return NextResponse.redirect(url, 303);
  }

  const hasCookieToken = !!req.cookies.get("authToken")?.value;
  const hasDevAuth = !!req.cookies.get("devAuth")?.value;
  const isLoggedIn = hasCookieToken || hasDevAuth;

  // Logged-in users hitting login/register go to the app. Landing (`/`) stays
  // reachable so sign-out can return to the marketing page even if a stale
  // cookie briefly remains — guests must never be forced into /feed.
  if (isAuthRoute(pathname) && isLoggedIn) {
    const url = req.nextUrl.clone();
    const next = url.searchParams.get("next");
    url.pathname = next && next.startsWith("/") && !next.startsWith("//") ? next : "/feed";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // Check before streaming starts so missing destinations return a real HTTP 404.
  const localeMatch = pathname.match(/^\/locale\/([^/]+)\/?$/);
  if (localeMatch && (req.method === "GET" || req.method === "HEAD")) {
    const id = localeMatch[1];
    let missing = false;
    let decoded = id;
    try {
      decoded = decodeURIComponent(id);
    } catch {
      missing = true;
    }
    if (!/^[a-f0-9]{24}$/i.test(decoded) && new TextEncoder().encode(decoded).length !== 12) {
      missing = true;
    }
    if (!missing) {
      try {
        const res = await fetch(`${API_V1_ABS}/locales/${encodeURIComponent(decoded)}`, {
          signal: AbortSignal.timeout(3000),
          cache: "no-store",
        });
        missing = res.status === 404 || res.status === 410;
        void res.body?.cancel();
      } catch {
        // Let the page handle temporary backend failures.
      }
    }
    if (missing) {
      const url = req.nextUrl.clone();
      url.pathname = "/_destination-not-found";
      url.search = "";
      return NextResponse.rewrite(url);
    }
  }

  if (!isProtected(pathname)) return NextResponse.next();

  if (isLoggedIn) {
    return NextResponse.next();
  }

  const url = req.nextUrl.clone();
  url.pathname = "/";
  url.searchParams.set("next", `${pathname}${req.nextUrl.search || ""}`);
  return NextResponse.redirect(url);
}

// Keep in sync with PROTECTED_PREFIXES and AUTH_ROUTES (Next.js requires static matcher)
export const config = {
  matcher: [
    "/",
    "/download",
    "/download/:path*",
    "/s/:path*",
    "/post/:path*",
    "/journey/:path*",
    "/onboarding",
    "/onboarding/:path*",
    "/auth/login",
    "/auth/login/:path*",
    "/auth/register",
    "/auth/register/:path*",
    "/feed",
    "/feed/:path*",
    "/shorts",
    "/shorts/:path*",
    "/saved",
    "/saved/:path*",
    "/locale",
    "/locale/:path*",
    "/search",
    "/search/:path*",
    "/create",
    "/create/:path*",
    "/profile/:path*",
    "/trip/:path*",
    "/watch",
    "/watch/:path*",
    "/settings",
    "/settings/:path*",
    "/collections",
    "/collections/:path*",
    "/activity",
    "/activity/:path*",
    "/chat/:path*",
    "/notifications",
    "/notifications/:path*",
    "/journeys",
    "/journeys/:path*",
    "/navigate",
    "/navigate/:path*",
    "/connect",
    "/connect/:path*",
    "/discover",
    "/discover/:path*",
    "/hashtag",
    "/hashtag/:path*",
    "/creator-monetization",
    "/upload-long-video",
    "/creator-monetization/:path*",
    "/connect/page/:path*",
  ],
};
