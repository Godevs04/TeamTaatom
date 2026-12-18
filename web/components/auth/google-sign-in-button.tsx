"use client";

import * as React from "react";
import { useSearchParams } from "next/navigation";
import { getAuthProviders, googleSignInErrorMessage, startGoogleSignIn } from "@/lib/better-auth-client";

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/**
 * "Continue with Google" for the web login / register screens.
 * Renders nothing when the backend reports Google sign-in as unavailable.
 */
export function GoogleSignInButton({
  next,
  from,
  className = "",
  compact = false,
}: {
  next?: string | null;
  from: "login" | "register" | "landing";
  className?: string;
  /** One-line consent note, for tight layouts. */
  compact?: boolean;
}) {
  const searchParams = useSearchParams();
  const [available, setAvailable] = React.useState<boolean | null>(null);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    getAuthProviders().then((p) => {
      if (!cancelled) setAvailable(p.google);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Better Auth sends failed callbacks back here as ?error=<code>.
  React.useEffect(() => {
    const code = searchParams?.get("error");
    if (code) setError(googleSignInErrorMessage(code));
  }, [searchParams]);

  // Returning to this page with the browser's back button after leaving for Google.
  React.useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) setPending(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  if (available === false) return null;

  const onClick = async () => {
    setError(null);
    setPending(true);
    try {
      await startGoogleSignIn({ next, from });
      // The browser is navigating to Google; keep the loading state.
    } catch (e) {
      setPending(false);
      const status = (e as { status?: number }).status;
      setError(
        status === 429
          ? "Too many sign-in attempts. Please wait a minute and try again."
          : "We couldn't reach Google sign-in. Check your connection and try again."
      );
    }
  };

  return (
    <div className={`grid gap-3 ${className}`}>
      <button
        type="button"
        onClick={onClick}
        disabled={pending || available === null}
        aria-busy={pending}
        className="flex h-12 w-full items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white text-base font-semibold text-slate-700 shadow-sm transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-70 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-100 dark:hover:bg-white/[0.1]"
      >
        {pending ? (
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-primary" aria-hidden />
        ) : (
          <GoogleMark />
        )}
        {pending ? "Connecting to Google…" : "Continue with Google"}
      </button>
      {compact ? (
        <p className="text-center text-[11px] text-slate-500">
          Continuing with Google means you agree to our{" "}
          <a href="/terms" className="font-medium underline hover:text-primary">Terms</a> and{" "}
          <a href="/privacy" className="font-medium underline hover:text-primary">Privacy Policy</a>.
        </p>
      ) : (
        <p className="text-center text-xs text-slate-500">
          New to Taatom? Continuing with Google creates your account and means you agree to our{" "}
          <a href="/terms" className="font-medium underline hover:text-primary">Terms</a> and{" "}
          <a href="/privacy" className="font-medium underline hover:text-primary">Privacy Policy</a>.
        </p>
      )}
      {error && (
        <p role="alert" className="text-center text-sm text-red-600">
          {error}
        </p>
      )}
      <div className="flex items-center gap-3 text-xs uppercase tracking-wide text-slate-400">
        <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
        or
        <span className="h-px flex-1 bg-slate-200 dark:bg-white/10" />
      </div>
    </div>
  );
}
