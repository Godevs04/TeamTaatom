# Taatom — Production Readiness Audit

**Date:** 1 Dec 2026  
**Scope:** `frontend` (Expo), `web` (Next.js), `backend` (Express/Mongo), `SuperAdmin` (Vite)  
**Goal:** Real-prod performance, security, reliability, and ops gaps — prioritized for ~1k concurrent community / chat / video load, then growth.

This is an engineering backlog from a full-repo scan, not a penetration test. Fix order is by blast radius.

---

## Executive summary

| Area | Verdict |
|------|---------|
| **Auth / HTTP hardening** | Solid baseline (Helmet, CSRF, sanitizer, rate limits, Sentry, health routes, webhook signature checks). |
| **Scale / data model** | **Not prod-safe for busy chat or viral posts** — unbounded embedded arrays. |
| **Realtime** | Works on a **single** Node process; multi-instance / horizontal scale will break presence & chat fanout. |
| **Video** | New long videos stay **raw progressive**; bandwidth and cold-start UX risk under load. |
| **Clients** | Community hubs are multi-kLOC monoliths without list virtualization; image delivery mostly full-size R2. |
| **Admin** | Token in `localStorage` + JWT fallback secret string — fix before wider founder access. |

**Ship blockers for “real prod” at community scale:** P0 items below. Everything else can land in waves.

---

## P0 — Fix before / immediately at scale

### 1. Chat: unbounded embedded `messages[]` (16 MB cliff)

**Where:** `backend/src/models/Chat.js` — `messages: [MessageSchema]` on every chat type (DM, connect group, community group, event rooms).

**Why it matters:** MongoDB hard-caps documents at **16 MB**. Community / event rooms grow without bound. List endpoints already slice for response (`chat.controller.js` `$slice`), but **writes still** `$push` **into the parent doc**. Hot rooms will: slow every update, bloat working set, then hard-fail inserts.

**Fix:**

- Split into `Chat` (metadata + `lastMessage` preview) + `Message` collection `{ chatId, senderId, body, createdAt, … }`.
- Index `{ chatId: 1, createdAt: -1 }`; paginate newest-first.
- Migrate existing chats in batches; keep dual-read briefly if needed.
- Cap / archive old messages for inactive rooms.

**Related:** Presence on connect loads **all** chats for a user (`getChatPartnerIds` in `backend/src/socket/index.js`) — expensive as chat count grows; cache partner sets or maintain a denormalized edge list.

---

### 2. Posts: unbounded embedded `comments[]` on feed payloads

**Where:** `backend/src/models/Post.js` (`comments: [commentSchema]`); feed aggregations in `postController.js` map **full** comment arrays (no `$slice` found). There is a separate `Comment` model but feed path still embeds.

**Why it matters:** Viral posts pull every comment + user populate into feed responses → large JSON, slow mobile parse, memory spikes on API.

**Fix:**

- Persist comments in a dedicated collection (or use existing `Comment` consistently).
- Feed returns `commentsCount` + last N preview only; full thread via paginated endpoint.
- Same pattern for any other unbounded embeds (`likes` arrays if still stored as ObjectId lists at scale).

---

### 3. Socket.IO: no Redis (or other) adapter — single-node only

**Where:** `backend/src/socket/index.js` — in-memory `onlineUsers` Map; no `@socket.io/redis-adapter` / createAdapter usage.

**Why it matters:** Second API replica = split brain: presence, typing, and room emits only hit sockets on the same process. Sticky sessions paper over this until a deploy or LB shuffle.

**Fix:**

- Add Redis adapter + shared presence store (or Redis sets keyed by `userId`).
- Document “1 Node until Redis adapter lands” in ops runbooks.
- Keep JWT + origin checks as-is (already production-gated on `WS_ALLOWED_ORIGIN`).

---

### 4. Long video: raw progressive delivery by default

**Where:** `longVideoController.js` — uploads under `long_videos/raw/…`; HLS path exists but **new uploads intentionally skip re-encode** (“Keep long videos as the raw upload”).

**Why it matters:** Multi-minute originals = high egress, poor mobile start, no ABR. One popular creator can dominate bandwidth/cost. HLS proxy path is there for legacy/ready keys only.

**Fix (product + eng):**

- Background job: transcode → HLS (`index.m3u8` + renditions) after upload; serve HLS when ready, raw only as fallback / preview.
- Enforce max duration/bitrate already; add storage lifecycle (delete raw after HLS succeeds).
- CDN cache headers + range-friendly objects on R2/Sevalla.

---

## P1 — High impact (next sprint)

> **Status (1 Dec 2026):** P1 + P2 implemented in code — hub FlashList / CSS windowing, Sevalla-first media URL helpers (`EXPO_PUBLIC_SEVALLA_IMAGE_CDN` / `NEXT_PUBLIC_SEVALLA_IMAGE_CDN`; optional CF Image Resizing in front of R2 — **not Cloudinary**), SuperAdmin JWT fail-closed + httpOnly cookie session, Socket.IO Redis adapter, upload magic-byte checks, Swagger prod double-gate, nested Alert fixes. Re-verify in staging before calling done.

### 5. Community Hub client monoliths + no virtualization

**Where:**

- `frontend/components/connect/CommunityHub.tsx` (~6.2k lines)
- `web/components/connect/community-hub.tsx` (~4.1k lines)
- Members / events / chats rendered via `.map` inside `ScrollView` (no FlashList/virtual list).

**Fix:** Split tabs into lazy screens; virtualize members, events, standings; extract create-event wizard. Reduces JS thread jank on mid-range Android at ~200–1k members.

### 6. Images: Sevalla/R2 full originals (no Cloudinary)

**Where:** Production media is **Sevalla object storage** (R2-compatible). List UIs often load full signed/public objects. Cloudinary transforms in `imageCache.ts` are legacy-only and do not apply to Sevalla URLs.

**Fix (landed helpers):** `optimizeMediaUrl` on app/web. Set `EXPO_PUBLIC_SEVALLA_IMAGE_CDN` / `NEXT_PUBLIC_SEVALLA_IMAGE_CDN` to a resize proxy (e.g. Cloudflare Image Resizing prefix) in front of Sevalla. Longer-term: upload-time `thumb` / `feed` / `full` keys if you prefer derivatives in-bucket.

### 7. SuperAdmin JWT fallback secret

**Where:** `SuperAdmin.js` / `superAdminController.js` — `jwt.sign/verify(..., process.env.JWT_SECRET || 'superadmin_secret_key')`.

**Risk:** Misconfigured env → tokens signed with a **known string**. Fail closed instead.

**Fix:** Require `JWT_SECRET` at boot (same pattern as `server.js` required env list); remove fallback entirely.

### 8. SuperAdmin token in `localStorage`

**Where:** Documented in `SuperAdmin/SECURITY.md` (`founder_token`).

**Risk:** Any XSS steals founder session. Web user app already prefers httpOnly cookie for sockets.

**Fix:** httpOnly Secure cookie + CSRF (you already have CSRF middleware for SPA-style flows); tighten CSP on SuperAdmin build.

### 9. Horizontal scale checklist (ops)

| Item | Status |
|------|--------|
| Redis for Socket.IO | Missing (P0) |
| Redis cache util | Present (`backend/src/utils/cache.js`) — ensure prod always uses it for hot keys |
| Sticky sessions | Only a temporary crutch |
| Health | `/health` routes + SuperAdmin system health — wire LB readiness to DB + Redis |
| Sentry | Wired in `app.js` — confirm release/env tags in prod |

---

## P2 — Security & correctness hardening

### 10. Secrets hygiene (good, keep it)

- `backend/.env` / `.env.prod` are **gitignored** (`*.env`, `*.env.`*) — confirm CI never archives them; rotate if they ever leaked via backup/chat.
- Never commit `GOOGLE_MAPS_API_KEY`, Cashfree, Brevo, Sevalla keys; restrict Maps key by HTTP referrer / IP.

### 11. Upload trust boundary

Multer filters often check **client** `mimetype` **only** (e.g. SuperAdmin community uploads). Spoofable.

**Fix:** Magic-byte sniff (file-type / sharp) + size limits already partially present; reject mismatch; virus scan async for large video if threat model requires it.

### 12. CSRF / Swagger / CORS

- Helmet + CSRF + `sanitizeInput` + endpoint rate limiters: keep.
- Swagger only when `NODE_ENV === 'development'` or `ENABLE_SWAGGER=true` — **never enable on public prod**.
- Socket and REST share origin allow-lists — keep `WS_ALLOWED_ORIGIN` required in production (already throws).

### 13. Auth notes (OK / watch)

- `ignoreExpiration: true` only on **refresh** path in `authMiddleware.js` — acceptable.
- Cashfree webhook verifies signature + raw body — good; keep CSRF exemption list minimal.
- Web `dangerouslySetInnerHTML` usage is JSON-LD `JSON.stringify` only — low risk; keep it that way.

### 14. Nested Alert / modal touch lock (mobile UX)

Nested `Alert` over Community Members modal can leave iOS touches dead until remount — prefer in-tree confirm (`useConfirm` / `confirmDestructive`) already adopted elsewhere.

---

## P3 — Maintainability & quality

| Issue | Detail |
|-------|--------|
| **God files** | `communityController.js` (~3.7k), `postController.js` (~4.5k), `enhancedSuperAdminRoutes.js` (very large) — extract domain modules for reviewability and tree-shaking of bugs. |
| **Tests** | ~17–18 backend test files — thin for payments, chat, community seats, webhooks. Add integration tests for atomic seat reserve, webhook idempotency, message pagination. |
| **Event seats** | Atomic reserve/decrement exists in `communityController.js` — good; keep all join/leave/cancel paths on those helpers (no non-atomic counters). |
| **AdSense / inventory** | Separate product issue (low-value inventory); not a security bug — track under monetization CR. |
| **Observability** | Prefer structured logs + request IDs; alert on 5xx rate, p95 latency, R2 egress, Mongo doc size approaching 16 MB for chats. |

---

## Suggested fix waves

### Wave A (1–2 weeks) — survival at community scale

1. Message collection + paginated APIs (chat).
2. Comment pagination / feed preview only.
3. Redis Socket.IO adapter + shared presence.
4. Remove SuperAdmin JWT string fallback; require secret at boot.

### Wave B (2–4 weeks) — media & UX

5. Long-video HLS pipeline (async) + raw retention policy.
6. Image derivatives for R2/connect/community.
7. Virtualize Community Hub lists; split create-event UI.

### Wave C (ongoing)

8. SuperAdmin httpOnly cookies + CSP.
9. Upload magic-byte validation.
10. Controller/route splits + critical path tests.
11. LB readiness = Mongo + Redis; runbooks for single-node vs HA.

---

## Explicit non-goals of this audit

- Full adversarial pentest / dependency CVE sweep (run `npm audit` / Dependabot separately).
- Legal/compliance (DPDP, GDPR retention) — schedule separately if user data residency matters.
- Pixel-perfect UI polish.

---

## File map (quick reference)

| Risk | Primary files |
|------|----------------|
| Chat embed | `backend/src/models/Chat.js`, `backend/src/controllers/chat.controller.js` |
| Comments embed | `backend/src/models/Post.js`, `backend/src/controllers/postController.js` |
| Sockets | `backend/src/socket/index.js` |
| Long video raw | `backend/src/controllers/longVideoController.js`, `backend/src/services/videoTranscode.js` |
| Community UI | `frontend/components/connect/CommunityHub.tsx`, `web/components/connect/community-hub.tsx` |
| Admin auth | `backend/src/models/SuperAdmin.js`, `SuperAdmin/SECURITY.md` |
| HTTP baseline | `backend/src/app.js`, `backend/src/middleware/*` |

---

## Sign-off checklist (prod go / no-go)

- [ ] Chat messages not unbounded in one Mongo doc
- [ ] Feed does not return full comment arrays
- [ ] ≥2 API instances share Socket.IO via Redis (or explicitly single-instance)
- [ ] Long video HLS (or CDN ABR) for published catalog
- [ ] `JWT_SECRET` required; no hardcoded fallback
- [ ] Swagger off in public prod
- [ ] Webhooks signature-verified; secrets rotated if ever exposed
- [ ] LB health checks include DB (+ Redis when used)
- [ ] Sentry releases tagged; egress/cost alerts on video + R2

**Recommendation:** Treat Wave A as **hard gate** for marketing community/events heavily. Current HTTP security posture is respectable; **data model + realtime topology** are the real prod cliffs.
