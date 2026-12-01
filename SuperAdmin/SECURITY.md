# SuperAdmin Security

## Authentication & Token Storage

- **Current behavior:** Session JWT is stored in an **httpOnly** `founder_token` cookie set by the API on successful 2FA. The SPA keeps only a non-secret `founder_session` flag in `sessionStorage`.
- **Why:** Tokens in `localStorage` are readable by any XSS. httpOnly cookies are not accessible to JavaScript.
- **Client setup:** Axios uses `withCredentials: true`. Socket.IO uses `withCredentials: true` so the cookie is sent on the handshake.
- **Legacy:** An old `localStorage.founder_token` still works as Bearer during migration; new logins clear it. Prefer cookie-only.
- **Also in place:**
  - 401 responses clear the session flag and redirect to login.
  - Auto-logout after configurable inactivity (from backend settings).
  - Test/debug page (`/test`) is only available in development builds, not in production.
  - CSP meta tag on `index.html` (tighten further per deploy host if needed).

## CSRF

- State-changing requests send `X-CSRF-Token` when a session is present (cookie or legacy Bearer).

## Environment Variables

- Do not commit `.env` or any file containing secrets.
- `VITE_API_URL` is required for production builds; it is embedded at build time.
- **Local dev:** the SPA uses same-origin `/api` + `/socket.io` (CSP `connect-src 'self'`). Vite proxies those to `VITE_API_URL` (default `http://localhost:3000`). Do not point the browser at a LAN IP in DEV — that fails CSP.
- Backend must set `SUPERADMIN_URL` for CORS + cross-site cookies (`SameSite=None` when admin origin ≠ API host).
- `JWT_SECRET` is required at boot — there is no hardcoded SuperAdmin JWT fallback.

## Reporting Issues

If you discover a security issue, please report it privately to the team rather than opening a public issue.
