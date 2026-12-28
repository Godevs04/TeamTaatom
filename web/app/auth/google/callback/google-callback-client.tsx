"use client";

import * as React from "react";
import Link from "next/link";
import { isAxiosError } from "axios";
import { useQueryClient } from "@tanstack/react-query";
import posthog from "posthog-js";
import { AuthPageShell } from "@/components/auth/auth-page-shell";
import { exchangeGoogleSession, googleSignInErrorMessage } from "@/lib/better-auth-client";
import { applyWebAuthSession } from "@/lib/auth-session";
import { getPostSignInPath } from "@/lib/auth-routing";

/**
 * Landing page after Google. Better Auth has already verified the OAuth
 * response and set its session cookie; this page exchanges that session for
 * the regular Taatom session and sends the user on (onboarding for new
 * accounts, otherwise ?next= or the feed).
 */
export default function GoogleCallbackClient({ nextUrl }: { nextUrl?: string }) {
  const qc = useQueryClient();
  const [error, setError] = React.useState<string | null>(null);
  const started = React.useRef(false);

  React.useEffect(() => {
    if (started.current) return; // React strict mode runs effects twice in dev
    started.current = true;
    (async () => {
      try {
        const res = await exchangeGoogleSession();
        applyWebAuthSession(res.token ?? null);
        qc.setQueryData(["auth", "me"], { user: res.user });
        posthog.capture("user_signed_in", { method: "google" });
        // Full navigation so middleware and every provider see the new cookie.
        window.location.replace(getPostSignInPath(res.user, nextUrl));
      } catch (e) {
        const code = isAxiosError(e) ? (e.response?.data as { code?: string } | undefined)?.code : undefined;
        const status = isAxiosError(e) ? e.response?.status : undefined;
        setError(
          status === 429
            ? "Too many sign-in attempts. Please wait a minute and try again."
            : googleSignInErrorMessage(code || "unknown")
        );
      }
    })();
  }, [qc, nextUrl]);

  return (
    <AuthPageShell
      cardEyebrow="Google sign-in"
      cardTitle={error ? "Sign-in didn't finish" : "Signing you in…"}
      cardSubtitle={error ? "You can try again from the sign-in page." : "Hang tight while we open your Taatom account."}
    >
      {error ? (
        <div className="grid gap-4">
          <p role="alert" className="text-sm text-red-600">{error}</p>
          <Link
            href="/auth/login"
            className="flex h-12 w-full items-center justify-center rounded-xl bg-primary text-base font-semibold text-white shadow-lg shadow-primary/25"
          >
            Back to sign in
          </Link>
        </div>
      ) : (
        <div className="flex justify-center py-6">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-label="Signing in" />
        </div>
      )}
    </AuthPageShell>
  );
}
