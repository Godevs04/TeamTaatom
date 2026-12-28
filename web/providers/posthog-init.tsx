"use client";

import posthog from "posthog-js";

// Next.js 14 has no instrumentation-client.ts, so the SDK is initialized once here, at module
// load in the browser. Everything else reaches the same instance via `import posthog from "posthog-js"`.
// Leave missing tokens unset and the client uninitialized rather than passing an empty or placeholder key.
const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();

if (typeof window !== "undefined") {
  if (token) {
    if (!posthog.__loaded) {
      posthog.init(token, {
        api_host: process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim() || "https://us.i.posthog.com",
        defaults: "2026-08-30",
        capture_exceptions: true,
        debug: process.env.NODE_ENV === "development",
      });
    }
  } else if (process.env.NODE_ENV === "development") {
    console.error(
      "NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured"
    );
  }
}

export default function PostHogInit() {
  return null;
}
