# Better Auth: web Google sign-in (milestone 1)

Status: implemented and tested locally. **Not deployed.** Real Google sign-in is blocked until the redirect URI is registered in Google Cloud Console (see "Owner actions").

Scope: the Next.js web app (`web/`) and the Express API (`backend/`) only. The Expo app (`frontend/`) and its `POST /api/v1/auth/google` flow are unchanged.

---

## 1. Audit of the existing authentication (before this change)

| Area | What exists |
|---|---|
| Session | A JWT `{ userId }`, 30 days, signed with `JWT_SECRET` (`authController.generateToken`). Web gets it as an httpOnly `authToken` cookie (`utils/authHelpers.setAuthToken`); mobile gets it in the response body and sends `Authorization: Bearer`. |
| Who checks it | `middleware/authMiddleware.js` (all protected routes), the socket.io handshake (`socket/index.js`, reads the `authToken` cookie), and the web's `middleware.ts` (redirects to `/` when there is no `authToken` cookie). |
| Login methods | Email or username + password (`POST /auth/signin`), OTP email verification at signup, forgot/reset password, and mobile-only Google (`POST /auth/google`). |
| Web Google login | **None.** The web app had no Google button. |
| Users | Mongoose `users` collection. Required: `username` (3–20 chars, `[a-z0-9_.]`), `email` (unique), `password` (bcrypt). Optional `googleId` (unique, sparse). No role field: admins are separate SuperAdmin accounts with their own cookie (`founder_token`). |
| Web → API | Same origin: `www.taatom.com/api/v1/*` is proxied to the API by a Next.js rewrite (`next.config.mjs`), so cookies are first-party on the web domain. |
| CSRF | Double-submit `csrf-token` cookie + `X-CSRF-Token` header on web state-changing requests; public auth paths are exempt. |
| Tests / CI | Jest + supertest in `backend/src/__tests__`; GitHub Actions on Node 22. Backend runs in Docker `node:20-bookworm-slim` in production. |

### Why the existing (mobile) Google login fails

1. **Redirect URI mismatch.** The app sends Google the redirect URI from `AuthSession.makeRedirectUri({ scheme: 'taatom' })` (a `taatom://…` URI), but the backend exchanges the code with `GOOGLE_REDIRECT_URI = https://auth.expo.io/@teamgodevs/taatom` (the Expo auth proxy, which Expo has retired). Google requires the same `redirect_uri` in both steps, so the exchange fails with `invalid_grant` and the API answers 500 "Error processing Google sign-in".
2. **New users cannot be created.** `googleSignIn` creates a `User` without a `username`, which is required, so the save throws a validation error (500).
3. **Security issue (pre-existing, not changed here):** Google-created users get the password `google_oauth_placeholder` (hashed). Anyone who knows such a user's email could sign in with that password. Because of (2) there may be no such users, but production should be checked (see "Known issues").

---

## 2. Architecture

```
Browser (www.taatom.com)
   │  POST /api/auth/sign-in/social           ┐ same origin; Next.js rewrite
   │  GET  /api/auth/callback/google  ◄─Google┘ proxies /api/auth/* to the API
   │  POST /api/v1/auth/session/exchange
   ▼
Express API
   ├─ /api/auth/*  → Better Auth handler (mounted before express.json)
   │                 Google OAuth (state + PKCE), ba_* collections, Better Auth session
   └─ /api/v1/auth/session/exchange
                     verified Better Auth session → find/link/create Taatom user
                     → existing authToken JWT cookie (unchanged for every other route)
   ▼
MongoDB (same deployment and database as the app; Better Auth uses ba_* collections)
```

Flow:

1. The user clicks **Continue with Google** on `/auth/login`, `/auth/register` or the landing page.
2. The Better Auth client calls `POST /api/auth/sign-in/social`. Better Auth sets an httpOnly `taatom.state` cookie and returns the Google URL (scopes `openid email profile`, `prompt=select_account`, PKCE S256).
3. Google redirects to `<web origin>/api/auth/callback/google`. Better Auth validates the state and PKCE, exchanges the code, verifies the ID token, stores the Google identity (`ba_users`, `ba_accounts`), creates a session (`ba_sessions`, cookie `taatom.session_token`), and redirects to `/auth/google/callback`.
4. That page calls `POST /api/v1/auth/session/exchange`. The API checks the Better Auth session, maps it to a Taatom user (rules below), and sets the normal `authToken` cookie.
5. The browser goes to onboarding (new or unfinished profiles), to `?next=`, or to `/feed`.
6. **Sign out** (`POST /api/v1/auth/logout`) clears `authToken` and also revokes the Better Auth session.

Why a bridge rather than replacing the JWT: every protected API route, the chat socket and the web middleware already trust the `authToken` cookie. Issuing that same cookie keeps all of them, and the mobile app, working with no changes. Better Auth owns the Google OAuth flow, the provider identity and its own session.

### Account linking rules (`auth.service.resolveTaatomUser`)

| Situation | Result |
|---|---|
| Better Auth user already linked (`taatomUserId`) | That Taatom user. |
| A Taatom user already has this Google `sub` as `googleId` | That user. |
| Google says the email is not verified | Refused (403 `GOOGLE_EMAIL_UNVERIFIED`). |
| Taatom user with the same email, linked to a different Google account | Refused (409 `ACCOUNT_CONFLICT`). |
| Taatom user with the same email, email not yet verified (OTP pending) | Refused (409 `ACCOUNT_NOT_VERIFIED`). The account is never taken over by someone who has not proven the address. |
| Taatom user with the same email, verified | Linked: `googleId` set, same `_id`, password kept. Both sides have proven ownership of the email. |
| No match | New Taatom user: generated unique username, `isVerified: true`, `termsAcceptedAt` (the button states the Terms), and an unusable random password. No admin rights (there is no role field). |

Refused sign-ins also revoke the Better Auth session. Existing user IDs, password hashes and data are never changed except for setting `googleId` on link.

---

## 3. Dependencies

| Package | Version | Where |
|---|---|---|
| `better-auth` | 1.7.30 (latest stable, pinned) | `backend/`, `web/` |

The Better Auth MongoDB adapter is built on the `mongodb` 7 driver (already a backend dependency). Mongoose bundles driver 6, and BSON objects cannot cross between the two (`BSONVersionError`), so Better Auth uses its own small pool (default 5 connections, `BETTER_AUTH_MONGO_POOL_SIZE`) on the same `MONGO_URL` and database. It is closed on graceful shutdown. better-auth is ESM-only; the CommonJS backend loads it with dynamic `import()`, which works on Node 20 and 22.

## 4. Files

Created:
- `backend/src/modules/better-auth/auth.config.js`: options builder (pure, unit-tested)
- `backend/src/modules/better-auth/auth.service.js`: lazy init, account linking, session helpers
- `backend/src/modules/better-auth/auth.routes.js`: `/api/auth/*` handler and bridge router
- `backend/src/__tests__/betterAuthWeb.test.js`: 11 unit tests
- `backend/scripts/better-auth/verify-web-google-auth.js`: end-to-end HTTP verification (local only)
- `web/lib/better-auth-client.ts`: Better Auth client and helpers
- `web/components/auth/google-sign-in-button.tsx`: button with loading, error and terms note
- `web/app/auth/google/callback/page.tsx` and `google-callback-client.tsx`: post-Google page
- `docs/auth/better-auth-web.md`: this document

Modified:
- `backend/src/app.js`: mounts the handler before `express.json()`, mounts the bridge, exempts `/api/v1/auth/session/exchange` from the double-submit CSRF check (it has an Origin allow-list instead)
- `backend/src/controllers/authController.js`: logout also revokes the Better Auth session
- `backend/src/server.js`: closes the Better Auth pool on shutdown
- `backend/.env.example`: new variable names (no values)
- `web/next.config.mjs`: rewrite `/api/auth/:path*` → API
- `web/app/auth/login/login-client.tsx`, `web/app/auth/register/register-client.tsx`, `web/app/(public)/landing-login-client.tsx`: Google button added above the existing forms
- `backend/package.json`, `web/package.json` and their lock files

## 5. MongoDB collections

New, created by Better Auth in the app's database: `ba_users`, `ba_accounts`, `ba_sessions`, `ba_verifications`, `ba_rate_limits`. Indexes (`userId`, `token`, …) are created automatically.

Changed: `users` documents get `googleId` set when linked, or are created by Google sign-up. No migration and nothing deleted.

## 6. Environment variables

Backend:

| Variable | Production | Local |
|---|---|---|
| `BETTER_AUTH_SECRET` | new random value, ≥ 32 chars (`openssl rand -base64 48`) | generated in `backend/.env` |
| `BETTER_AUTH_URL` | `https://www.taatom.com` | `http://localhost:3001` |
| `BETTER_AUTH_GOOGLE_CLIENT_ID`, `BETTER_AUTH_GOOGLE_CLIENT_SECRET` | the web OAuth client in Google Cloud project `taatom-482711` (`139138195988-kclhcnave5…`) | same |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | unchanged; used by the mobile flow, and by Better Auth only when the two variables above are not set | unchanged |
| `WEB_FRONTEND_URL` | `https://www.taatom.com` (already set) | optional |
| `BETTER_AUTH_TRUSTED_ORIGINS` | optional, comma-separated exact origins | – |
| `BETTER_AUTH_TRUSTED_PROXIES` | IPs/CIDRs of proxies that append `X-Forwarded-For` (nginx, Vercel), so rate limits key on the real client IP | – |
| `BETTER_AUTH_MONGO_POOL_SIZE` | optional, default 5 | – |

`BETTER_AUTH_URL` is the **web** origin, not `api.taatom.com`: the browser reaches `/api/auth` through the web domain so the state and session cookies are first-party there. If any required variable is missing, Google sign-in turns itself off: `/api/auth/*` answers 503 and the web hides the button. The rest of the app is unaffected.

Web: nothing new. It uses the existing `BACKEND_PROXY_TARGET` / `BACKEND_ORIGIN` for the rewrite. No secret is used in the web bundle.

## 7. Google Cloud Console

The web flow uses the **Web application** client `139138195988-kclhcnave5urmm7ob2o2erkebp9o4f90` (project `taatom-482711`), set as `BETTER_AUTH_GOOGLE_CLIENT_ID`/`_SECRET`. The client in `GOOGLE_CLIENT_ID` belongs to a different project (`236289534770`) and stays with the mobile flow. Registering the URIs on one client while the server uses the other produces `redirect_uri_mismatch`. On the web client (**Google Auth Platform → Clients**), configure (done 2026-12-18):

- **Authorized JavaScript origins:** `https://www.taatom.com`, `http://localhost:3001`
- **Authorized redirect URIs:** `https://www.taatom.com/api/auth/callback/google`, `http://localhost:3001/api/auth/callback/google`
- Keep the existing URIs (for example `https://auth.expo.io/@teamgodevs/taatom`) until the mobile phase replaces them.
- **OAuth consent screen:** scopes `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile` only. No Gmail or Drive scopes are requested. If the app is in "Testing", only listed test users can sign in; publish it for everyone.

`taatom.com` already redirects to `www.taatom.com`, so one callback URI covers both.

## 8. Local development

```bash
# backend/.env needs BETTER_AUTH_SECRET and BETTER_AUTH_URL=http://localhost:3001
cd backend && npm install && npm run dev          # API on :3000
cd web && npm install && npm run dev              # web on :3001, proxies /api/v1 and /api/auth
# open http://localhost:3001/auth/login → Continue with Google
```

Tests:

```bash
cd backend && npx jest src/__tests__/betterAuthWeb.test.js
# end-to-end against a LOCAL database (refuses anything else):
MONGO_URL=mongodb://localhost:27017 MONGO_DB_NAME=TaatomAuthTest WEB_URL=http://localhost:3001 \
  node scripts/better-auth/verify-web-google-auth.js
```

## 9. Test results (2026-12-18, local; MongoDB 8 on localhost, DB `TaatomAuthTest`)

**Unit (Jest):** 11/11 pass (config, trusted origins, missing config, all linking rules, username generation).

**End-to-end HTTP through the web proxy:** 38/38 checks pass, including:
- `/api/auth/ok` reaches Better Auth through the proxy
- the sign-in URL has the right `redirect_uri`, scopes, state, PKCE and account chooser
- untrusted origin and untrusted callback URL are refused
- a forged state redirects to `/auth/login?error=state_mismatch`
- cancelling at Google redirects to `/auth/login?error=access_denied`
- a forged cookie gives no session
- the exchange refuses a missing, expired or foreign-origin session
- a new identity creates a user; a returning identity gets the same user with no duplicate
- verified same-email accounts are linked, and password login still works afterwards
- unverified same-email accounts, conflicting Google accounts and unverified Google emails are refused
- `/auth/me` works with the new session; `/feed` returns 200 when signed in
- logout clears both cookies and deletes the `ba_sessions` row, after which `/auth/me` returns 401 and `/feed` redirects
- `/sign-in/social` is rate limited (429 after 10 per minute per IP)

**Browser (Chrome, headless, Playwright):** 15/16 pass.
- The button appears on login and register.
- Clicking it reaches `accounts.google.com`, which currently shows `redirect_uri_mismatch`.
- The cancel message, and the callback page without a session, both show proper errors.
- A new account lands on `/onboarding/welcome`.
- `authToken` is httpOnly and nothing is in localStorage.
- The session survives a reload; logout removes both cookies and `/feed` redirects afterwards.
- No console errors.
- The one "fail" was the test's own expectation: an un-onboarded account opening `/feed` is sent to `/onboarding/welcome` by the existing onboarding gate. That's correct behaviour.

**Failure simulation:** with MongoDB stopped, `/api/auth/*` answers 503 "Sign-in is temporarily unavailable" and the server stays up. After MongoDB returns, it recovers without a restart.

**Regression:** full backend Jest suite: 204 passed, 4 failed in `tripScoreController` and `tripVisitService` (trip counting and a `post_create_idempotency` duplicate key). Neither touches auth code. Note that these suites use the `taatom_test` database on the `MONGO_URL` cluster. Web `tsc --noEmit` and ESLint on all changed files are clean.

**Not executed:** a real Google account sign-in. It is blocked on the redirect URIs in section 7. Everything after Google's redirect was exercised with Better Auth sessions created through Better Auth's own adapter, exactly as its callback does.

## 10. Security summary

- **OAuth:** state cookie (5 min, httpOnly) and PKCE S256. Better Auth validates the ID token. Only `openid email profile` scopes are requested; `prompt=select_account`.
- **Cookies:**
  - All are httpOnly.
  - In production: `__Secure-` prefix, `Secure`, `SameSite=Lax`. Lax is required because the callback is a cross-site top-level redirect.
  - `authToken` keeps its existing `SameSite=Strict` in production.
  - No tokens are in localStorage or the JS bundle.
- **Origins:** an explicit allow-list (`BETTER_AUTH_URL`, `WEB_FRONTEND_URL`, `FRONTEND_URL` with apex/www variants, plus `localhost:3001` outside production) and no wildcards. Better Auth checks the Origin header and `callbackURL`. The exchange endpoint requires a trusted Origin, so a missing Origin is refused.
- **CSRF:** the exchange is exempt from the double-submit token but protected by the Origin allow-list and the SameSite=Lax session cookie. Logout keeps the normal CSRF check.
- **Rate limits:** Better Auth's database-backed limiter, at 60/min generally, 10/min for starting sign-in and 20/min for callbacks. The exchange also uses the existing sign-in limiter (10 per 15 min per IP).
- **No privilege escalation:** `taatomUserId` is `input: false`, so clients cannot set it. There is no role field, and SuperAdmin is separate.
- **Logs:** codes and IDs only; no tokens, cookies or secrets.
- **Accounts:** no silent takeover of unverified accounts, and no linking across different Google accounts.

## 11. Known issues (not changed in this milestone)

1. **Mobile Google flow** is broken for the reasons in section 1 and has the `google_oauth_placeholder` password weakness. Fix it in the mobile phase. Meanwhile, check production for users that have a `googleId` and whose password matches the placeholder, and give them a random password.
2. **Email validation** in `models/User.js` only accepts 2–3-letter top-level domains, so `.info`, `.travel` and `.studio` addresses are rejected. A Google user with such an address gets "We could not create a Taatom profile" (422 `PROFILE_INVALID`). The same limit already affects email/password signup.
3. **CORS** rejections answer 500 instead of 403. This is app-wide and pre-existing.
4. While a JWT is valid, revoking a Better Auth session elsewhere (for example from another device) does not end the Taatom session; it lasts until logout or the 30-day expiry. That's the same as today's password sessions.
5. Set `BETTER_AUTH_TRUSTED_PROXIES` in production. Without it, multi-hop `X-Forwarded-For` values are ignored, and Better Auth's per-IP limits may not apply behind Vercel and nginx. The existing Express limiters still apply.

## 12. Production checklist

1. Add the redirect URIs and JavaScript origins in Google Cloud Console (section 7), and confirm the consent screen is published.
2. On the API server, add `BETTER_AUTH_SECRET` (new random value) and `BETTER_AUTH_URL=https://www.taatom.com` to `backend/.env`, plus `BETTER_AUTH_TRUSTED_PROXIES` if known.
3. Confirm the Vercel `BACKEND_PROXY_TARGET` (or `BACKEND_ORIGIN`) for the web project points at `https://api.taatom.com`. It already does if `/api/v1` works.
4. Deploy the backend, then the web app.
5. Check that `https://www.taatom.com/api/auth/ok` returns `{"ok":true}` and `/api/v1/auth/session/providers` returns `{"google":true}`.
6. Sign in with a test Google account: as a new user, as an existing verified user with the same email, and after a reload and a logout.
7. Watch the API logs for `Better Auth API error` and `Google sign-in refused`.

## 13. Rollback

- **Fast:** remove `BETTER_AUTH_SECRET` (or `BETTER_AUTH_URL`) from the API `.env` and restart. Google sign-in switches off and the button hides; all other login methods are untouched.
- **Full:** revert the commits and redeploy. The `ba_*` collections can stay or be dropped. Users created or linked through Google keep working with "Forgot password" (email/password), since their `users` documents are normal.

## 14. Owner actions still required

1. Google Cloud Console: add the URIs (section 7).
2. Production `.env`: add `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL`.
3. Sign in once with a real Google account locally (after step 1) to complete the blocked real-login test.
4. Decide on known issues 1 (mobile placeholder password check) and 2 (email TLD validation).

---

# Phase 2: iOS / Android (Expo) Google sign-in

Status: implemented and tested at the API level. **Needs a new EAS build** (it adds a native module), so it can't ship as an OTA update. It has not been run on a device yet.

## How it works

1. The app shows the platform's own Google account picker, using `@react-native-google-signin/google-signin` 17.0.0 configured with the **web** client ID (and the iOS client ID on iOS). Google returns an **ID token**. There's no browser, redirect URI or client secret in the app.
2. The app calls `POST /api/v1/auth/session/google-native` with `{ idToken }`.
3. The backend has Better Auth verify the token: Google's signature, issuer, expiry, and an audience that is one of the web, iOS or Android client IDs. The identity is recorded in `ba_users` / `ba_accounts`, exactly as on the web.
4. The **same linking rules as the web** apply: an existing verified email/password account is linked and keeps its ID; unverified or conflicting accounts are refused; otherwise a new account is created.
5. The backend returns `{ token, user, created, linked }`, the same shape as `/auth/signin` for the apps. The app stores the token as it does for email sign-in, and the temporary Better Auth session is deleted (the apps use the Taatom JWT).
6. Sign-out also clears the account remembered by the native picker.

The old `POST /api/v1/auth/google` (Expo proxy) endpoint is no longer called by the app. It is left in place for older app versions; see Known issue 1.

## Google Cloud (project `taatom-482711`)

| Client | ID | Notes |
|---|---|---|
| Web | `139138195988-kclhcnave5urmm7ob2o2erkebp9o4f90` | `webClientId` in the app; audience of the ID token |
| iOS | `139138195988-8uhqvdg4rvct33nu4h6r2eur2h0m1vm1` | URL scheme `com.googleusercontent.apps.139138195988-8uhqvdg4rvct33nu4h6r2eur2h0m1vm1` (added by the config plugin) |
| Android | `139138195988-pqbjm9tkev69iu2h1369rifa98n7aaf9` | package `com.taatom.app`; must cover the signing SHA-1 of every build that should sign in |

Android sign-in only works on builds signed with a key whose SHA-1 is registered on an Android client in this project:
- **Play Store installs** are signed with the **app signing key**.
- **EAS internal / preview APKs** are signed with the **upload key**.

A missing SHA-1 shows up as `DEVELOPER_ERROR` on the device.

## Files

Backend:
- `auth.config.js`: `googleAudiences()` and `BETTER_AUTH_GOOGLE_NATIVE_CLIENT_IDS`
- `auth.service.js`: `signInWithGoogleIdToken`, `deleteSessionByToken`
- `auth.routes.js`: `POST /google-native`, with sign-in completion shared with the web flow
- `.env.example`, `.env` and `.env.prod`: the new variable

App (`frontend/`):
- `services/googleAuth.ts`: rewritten for native sign-in
- `components/auth/GoogleSignInButton.tsx`: new
- `app/(auth)/signin.tsx`, `app/(auth)/signup.tsx`: button enabled
- `services/auth.ts`: sign-out clears the Google picker
- `app.json`, `app.base.json`: config plugin with `iosUrlScheme`, plus the new iOS and Android client IDs
- `package.json`, `package-lock.json`: the new dependency

## Tests (2026-12-18)

- Backend unit tests: 13/13 pass.
- End-to-end script: 45/45 checks pass, including the app endpoint:
  - a new account, with the token returned in the body that then works as a Bearer token on `/auth/me`
  - the temporary Better Auth session is deleted
  - a returning user gets the same account
  - an existing verified email/password account is linked with the same `_id`
  - an unverified Google email is refused
  - In that script, Google's signature check is replaced by "accept" in the test process only. A real Google token can't be minted in a test.
- Against the running server: a missing or malformed token returns 400; a forged token returns 401 (checked against Google's real keys); an empty nonce returns 400.
- App:
  - `tsc --noEmit` reports 0 errors.
  - `expo config --type introspect` confirms the iOS URL scheme, plugin and client IDs, and that `API_BASE_URL` is still `https://api.taatom.com`.
- **Not run:** a real device sign-in, which needs an EAS build.

## To release

1. Backend: set `BETTER_AUTH_GOOGLE_NATIVE_CLIENT_IDS` (already in `.env.prod`), and deploy with the web milestone.
2. Build: `eas build --profile production --platform all`, or a `preview` build first to test on devices.
3. Test on a device:
   - a new Google account
   - the Gmail of an existing email/password account (it must open that account)
   - cancelling the picker (no error shown)
   - sign out, then sign in again
4. Android: if `DEVELOPER_ERROR` appears, add that build's signing SHA-1 as another Android client.
