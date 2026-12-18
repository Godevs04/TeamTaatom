"use client";

/**
 * Better Auth client for web Google sign-in.
 *
 * The client talks to `/api/auth/*` on this same origin; next.config.mjs
 * proxies that path to the backend, so the OAuth state cookie and the Better
 * Auth session cookie are first-party, httpOnly cookies on the web domain.
 * No token is ever stored in localStorage.
 *
 * After Google returns, /auth/google/callback calls
 * POST /api/v1/auth/session/exchange, which turns the Better Auth session into
 * the regular Taatom session (httpOnly `authToken` cookie) used by every API
 * route and the chat socket.
 */
import { createAuthClient } from "better-auth/react";
import { api } from "./axios";
import type { User } from "../types/user";

export const authClient = createAuthClient({
  // Same origin as the page; basePath defaults to /api/auth.
  baseURL: typeof window !== "undefined" ? window.location.origin : undefined,
});

function safeNext(next?: string | null): string | null {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : null;
}

/** Start Google sign-in. Resolves only on failure (on success the browser leaves for Google). */
export async function startGoogleSignIn(options: { next?: string | null; from: "login" | "register" | "landing" }) {
  const next = safeNext(options.next);
  const callback = `/auth/google/callback${next ? `?next=${encodeURIComponent(next)}` : ""}`;
  const errorPage = options.from === "register" ? "/auth/register" : "/auth/login";
  const result = await authClient.signIn.social({
    provider: "google",
    callbackURL: callback,
    newUserCallbackURL: callback,
    errorCallbackURL: errorPage,
  });
  if (result?.error) {
    const err = new Error(result.error.message || "Could not start Google sign-in");
    (err as Error & { code?: string; status?: number }).code = result.error.code;
    (err as Error & { code?: string; status?: number }).status = result.error.status;
    throw err;
  }
  return result;
}

export type ExchangeResult = { user: User; created: boolean; linked: boolean; token?: string };

/** Turn the Better Auth session into the Taatom session cookie. */
export async function exchangeGoogleSession(): Promise<ExchangeResult> {
  const res = await api.post("/auth/session/exchange");
  return res.data as ExchangeResult;
}

/** Whether the backend has Google sign-in configured (hides the button otherwise). */
export async function getAuthProviders(): Promise<{ google: boolean }> {
  try {
    const res = await api.get("/auth/session/providers");
    return { google: !!res.data?.google };
  } catch {
    return { google: false };
  }
}

/** Human message for a Better Auth `?error=` code or an exchange failure code. */
export function googleSignInErrorMessage(code?: string | null): string | null {
  if (!code) return null;
  const c = code.toLowerCase();
  if (c === "access_denied") return "Google sign-in was cancelled.";
  if (c === "state_mismatch" || c === "please_restart_the_process" || c === "invalid_state")
    return "Your Google sign-in took too long or was opened in another tab. Please try again.";
  if (c === "account_conflict") return "This email is already linked to a different Google account.";
  if (c === "account_not_verified")
    return "An account with this email is waiting for email verification. Verify it first, then continue with Google.";
  if (c === "google_email_unverified") return "Your Google account email is not verified.";
  if (c === "session_missing") return "Your Google sign-in session expired. Please try again.";
  return "Google sign-in didn't work. Please try again.";
}
