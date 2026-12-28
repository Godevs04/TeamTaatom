/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // Next 14 only runs instrumentation.ts (server boot hook, PostHog log export) with this flag.
    instrumentationHook: true,
    // Rewrites proxy to the API. The default 30s proxy timeout cuts off long-video uploads while
    // the server is still saving/probing a large file (the browser then sees a failed upload).
    proxyTimeout: 15 * 60 * 1000,
  },
  // Google Play App Links: serve assetlinks.json as static JSON (no trailing slash redirect).
  trailingSlash: false,
  transpilePackages: ["hls.js"],
  async headers() {
    const privateRoutes = [
      "auth",
      "onboarding",
      "feed",
      "shorts",
      "watch",
      "search",
      "chat",
      "create",
      "notifications",
      "saved",
      "settings",
      "activity",
      "discover",
      "navigate",
      "collections",
      "creator-monetization",
      "upload-long-video",
      "journeys",
      "connect/dashboard",
    ];
    const privateHeaders = privateRoutes.flatMap((route) =>
      [`/${route}`, `/${route}/:path*`].map((source) => ({
        source,
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      }))
    );
    return [
      ...privateHeaders,
      {
        source: "/profile/:id/followers",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/.well-known/assetlinks.json",
        headers: [
          {
            key: "Content-Type",
            value: "application/json; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "public, max-age=86400, immutable",
          },
        ],
      },
      {
        source: "/.well-known/apple-app-site-association",
        headers: [
          {
            key: "Content-Type",
            value: "application/json; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "public, max-age=86400",
          },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "*.r2.cloudflarestorage.com" },
      { protocol: "https", hostname: "*.cloudfront.net" },
      { protocol: "https", hostname: "*.amazonaws.com" },
    ],
    // Image CDN: for Cloudinary use loader: "cloudinary", images.domains or remotePatterns.
    // For a custom CDN set IMAGE_CDN_BASE_URL and use next/image with a loader in components.
  },
  async rewrites() {
    // All values from env only (no hardcoded IPs). Set in .env.local: BACKEND_ORIGIN, BACKEND_PROXY_TARGET.
    const backendFromEnv =
      process.env.BACKEND_PROXY_TARGET ||
      process.env.BACKEND_ORIGIN ||
      process.env.NEXT_PUBLIC_API_BASE_URL ||
      process.env.NEXT_PUBLIC_API_BASE;
    const isDev = process.env.NODE_ENV !== "production";
    const raw =
      (isDev && backendFromEnv) ? backendFromEnv
        : isDev ? "http://localhost:3000"
        : (backendFromEnv || "http://localhost:3000");
    // Collapse accidental "http://http://host" and strip trailing slash.
    // Do NOT escape ":port" — that breaks URL parsing into pathname "/:3000/...".
    const base = String(raw)
      .trim()
      .replace(/\/$/, "")
      .replace(/^(https?:\/\/)+/i, (m) =>
        /https:\/\//i.test(m) ? "https://" : "http://"
      );
    const apiRewrites = [
      {
        source: "/api/v1/:path*",
        destination: `${base}/api/v1/:path*`,
      },
      // Better Auth (Google sign-in). Proxied through this origin so the OAuth
      // state and session cookies are first-party on the web domain, and the
      // Google callback is <web origin>/api/auth/callback/google.
      {
        source: "/api/auth/:path*",
        destination: `${base}/api/auth/:path*`,
      },
    ];
    if (process.env.NODE_ENV === "development") {
      return {
        beforeFiles: [{ source: "/sw.js", destination: "/sw-dev.js" }],
        afterFiles: apiRewrites,
        fallback: [],
      };
    }
    return apiRewrites;
  },
};

export default nextConfig;

