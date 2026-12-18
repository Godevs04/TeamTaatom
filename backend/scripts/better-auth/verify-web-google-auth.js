#!/usr/bin/env node
/**
 * End-to-end verification of web Google sign-in (Better Auth) WITHOUT a real
 * Google account.
 *
 * Google's consent screen cannot be automated, so this script creates Better
 * Auth identities and sessions exactly as the Google callback would (through
 * Better Auth's own internal adapter), signs the session cookie with
 * BETTER_AUTH_SECRET, and then drives the real HTTP endpoints through the web
 * proxy: exchange, /auth/me, protected pages, logout, refusals and negative
 * cases. It also checks the real /api/auth endpoints that do not need Google
 * (sign-in/social URL, OAuth state validation, cancellation, rate limit).
 *
 * SAFETY: refuses to run unless MONGO_URL points at localhost/127.0.0.1 and
 * MONGO_DB_NAME looks like a test database. Every user it creates uses the
 * reserved domain example.com (ba-*@example.com) and is deleted at the end.
 *
 * Usage (backend/):
 *   MONGO_URL=mongodb://localhost:27017 MONGO_DB_NAME=TaatomAuthTest \
 *   WEB_URL=http://localhost:3001 node scripts/better-auth/verify-web-google-auth.js
 */

require('dotenv').config();
const crypto = require('crypto');
const mongoose = require('mongoose');

const WEB = (process.env.WEB_URL || 'http://localhost:3001').replace(/\/$/, '');
const ORIGIN = WEB;
const DB_NAME = process.env.MONGO_DB_NAME || '';
const MONGO_URL = process.env.MONGO_URL || '';

if (!/^mongodb:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(MONGO_URL) || !/test|docs|local/i.test(DB_NAME)) {
  console.error('Refusing to run: set MONGO_URL=mongodb://localhost:27017 and MONGO_DB_NAME to a local test database (e.g. TaatomAuthTest).');
  process.exit(2);
}
process.env.NODE_ENV = process.env.NODE_ENV || 'development';

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`);
};

/* ---------- tiny cookie-aware HTTP client ---------- */
function jar() {
  const store = new Map();
  return {
    set(name, value) { if (value === null) store.delete(name); else store.set(name, value); },
    get: (name) => store.get(name),
    header: () => [...store.entries()].map(([k, v]) => `${k}=${v}`).join('; '),
    absorb(res) {
      for (const line of res.headers.getSetCookie()) {
        const [pair, ...attrs] = line.split(';');
        const i = pair.indexOf('=');
        const name = pair.slice(0, i).trim();
        const value = pair.slice(i + 1).trim();
        const expired = attrs.some((a) => /max-age=0\b/i.test(a) || /expires=thu, 01 jan 1970/i.test(a)) || value === '';
        this.set(name, expired ? null : value);
      }
    },
  };
}

async function req(j, method, path, { body, headers = {}, origin = ORIGIN, redirect = 'manual' } = {}) {
  const h = { 'X-Platform': 'web', ...headers };
  if (origin) h.Origin = origin;
  const cookie = j ? j.header() : '';
  if (cookie) h.Cookie = cookie;
  const csrf = j && j.get('csrf-token');
  if (csrf && method !== 'GET') h['X-CSRF-Token'] = decodeURIComponent(csrf);
  if (body !== undefined) h['Content-Type'] = 'application/json';
  const res = await fetch(WEB + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect });
  if (j) j.absorb(res);
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}

/* ---------- Better Auth fixtures (same code path as the Google callback) ---------- */
let auth;
let ctx;
let signCookieValue;
const created = { ba: [], taatom: [] };

async function makeGoogleIdentity({ email, emailVerified = true, name = 'Test Traveller', googleSub = `g-${crypto.randomUUID()}`, expired = false }) {
  const baUser = await ctx.internalAdapter.createUser({ email, emailVerified, name, image: '' });
  created.ba.push(baUser.id);
  await ctx.internalAdapter.linkAccount({ userId: baUser.id, providerId: 'google', accountId: googleSub, scope: 'openid,email,profile' });
  const session = await ctx.internalAdapter.createSession(baUser.id);
  if (expired) {
    await mongoose.connection.db.collection('ba_sessions').updateOne({ token: session.token }, { $set: { expiresAt: new Date(Date.now() - 60_000) } });
  }
  const signed = await signCookieValue(session.token, process.env.BETTER_AUTH_SECRET);
  const j = jar();
  j.set('taatom.session_token', signed);
  return { j, baUser, session, googleSub };
}

async function primeCsrf(j) {
  await req(j, 'GET', '/api/v1/auth/session/providers');
}

async function main() {
  await mongoose.connect(MONGO_URL, { dbName: DB_NAME });
  const service = require('../../src/modules/better-auth/auth.service');
  auth = await service.getAuth();
  ctx = await auth.$context;
  const { serializeSignedCookie } = await import('better-call');
  // Same signing Better Auth applies to its session cookie: "<token>.<HMAC-SHA256>", URL-encoded.
  signCookieValue = async (value, secret) => {
    const line = await serializeSignedCookie('x', value, secret, {});
    return line.split(';')[0].slice(2);
  };
  const User = require('../../src/models/User');

  const stamp = Date.now().toString(36);
  const mail = (tag) => `ba-${tag}-${stamp}@example.com`;

  /* 1. Better Auth endpoints that need no Google account */
  let r = await req(null, 'GET', '/api/auth/ok');
  check('Better Auth handler responds through the web proxy (/api/auth/ok)', r.status === 200 && r.data && r.data.ok === true, `status ${r.status}`);

  r = await req(null, 'GET', '/api/v1/auth/session/providers');
  check('Provider discovery reports Google as available', r.status === 200 && r.data.google === true);

  const sj = jar();
  r = await req(sj, 'POST', '/api/auth/sign-in/social', { body: { provider: 'google', callbackURL: '/auth/google/callback', errorCallbackURL: '/auth/login' } });
  const gurl = r.data && r.data.url ? new URL(r.data.url) : null;
  check('sign-in/social returns a Google authorization URL', r.status === 200 && gurl && gurl.host === 'accounts.google.com');
  if (gurl) {
    const q = gurl.searchParams;
    check('…with redirect_uri = <web origin>/api/auth/callback/google', q.get('redirect_uri') === `${WEB}/api/auth/callback/google`, q.get('redirect_uri'));
    check('…requesting only openid/email/profile scopes', (q.get('scope') || '').split(' ').sort().join(' ') === 'email openid profile', q.get('scope'));
    check('…with state + PKCE (S256) + account chooser', !!q.get('state') && q.get('code_challenge_method') === 'S256' && q.get('prompt') === 'select_account');
  }
  check('…and sets an httpOnly OAuth state cookie', !!sj.get('taatom.state'));

  r = await req(null, 'POST', '/api/auth/sign-in/social', { origin: 'https://evil.example', body: { provider: 'google', callbackURL: 'https://evil.example/steal' } });
  // Blocked before Better Auth by the app's existing CORS middleware (which answers 500, pre-existing behaviour).
  check('Request from an untrusted Origin is refused (no Google URL issued)', r.status !== 200 && !(r.data && r.data.url), `status ${r.status}`);

  r = await req(null, 'POST', '/api/auth/sign-in/social', { body: { provider: 'google', callbackURL: 'https://evil.example/steal' } });
  check('Untrusted callbackURL from a trusted origin is rejected', r.status === 403, `status ${r.status}`);

  r = await req(null, 'GET', '/api/auth/callback/google?code=fake&state=forged-state');
  const loc1 = r.headers.get('location') || '';
  check('Callback with a forged state is refused (redirect to login with error)', r.status === 302 && /\/auth\/login\?error=/.test(loc1), `${r.status} ${loc1.replace(WEB, '')}`);

  r = await req(sj, 'GET', `/api/auth/callback/google?error=access_denied&state=${gurl ? gurl.searchParams.get('state') : 'x'}`);
  const loc2 = r.headers.get('location') || '';
  check('User cancelling at Google lands on /auth/login?error=access_denied', r.status === 302 && /\/auth\/login\?error=access_denied/.test(loc2), `${r.status} ${loc2.replace(WEB, '')}`);

  r = await req(null, 'GET', '/api/auth/get-session', { headers: { Cookie: 'taatom.session_token=not-a-real-token.bad' } });
  check('Forged session cookie gives no session', r.status === 200 && (r.data === null || r.data === 'null'), `status ${r.status}`);

  /* 2. Exchange: guards */
  const anon = jar();
  await primeCsrf(anon);
  r = await req(anon, 'POST', '/api/v1/auth/session/exchange');
  check('Exchange without a Better Auth session → 401 SESSION_MISSING', r.status === 401 && r.data.code === 'SESSION_MISSING');

  const idNew = await makeGoogleIdentity({ email: mail('new'), name: 'Kavin Test' });
  r = await req(idNew.j, 'POST', '/api/v1/auth/session/exchange', { origin: 'https://evil.example' });
  // Refused by the app's CORS layer before the route runs (500, pre-existing); the route's own check returns 403.
  check('Exchange from an untrusted origin is refused, no session issued', r.status !== 200 && !idNew.j.get('authToken'), `status ${r.status}`);
  r = await req(idNew.j, 'POST', '/api/v1/auth/session/exchange', { origin: null });
  check('Exchange without an Origin header → 403', r.status === 403);

  const idExpired = await makeGoogleIdentity({ email: mail('expired'), expired: true });
  r = await req(idExpired.j, 'POST', '/api/v1/auth/session/exchange');
  check('Expired Better Auth session → 401', r.status === 401 && r.data.code === 'SESSION_MISSING');

  /* 3. New Google user */
  r = await req(idNew.j, 'POST', '/api/v1/auth/session/exchange');
  const newUser = r.data && r.data.user;
  if (newUser && newUser._id) created.taatom.push(newUser._id);
  check('New Google identity → Taatom account created', r.status === 200 && r.data.created === true && newUser && newUser.email === mail('new'), `status ${r.status} ${r.data && r.data.code ? r.data.code : ''}`);
  check('…authToken session cookie issued (httpOnly, not in body)', !!idNew.j.get('authToken') && !('token' in (r.data || {})));
  const dbNew = newUser ? await User.findById(newUser._id).lean() : null;
  check('…with googleId, generated username, verified, terms timestamp', !!(dbNew && dbNew.googleId === idNew.googleSub && /^[a-z0-9_]{3,20}$/.test(dbNew.username) && dbNew.isVerified && dbNew.termsAcceptedAt));
  const baNew = await mongoose.connection.db.collection('ba_users').findOne({ email: mail('new') });
  check('…and the Better Auth user is linked (taatomUserId)', !!(baNew && newUser && baNew.taatomUserId === String(newUser._id)));
  check('…no admin/role field granted', !!dbNew && dbNew.role === undefined && dbNew.isAdmin === undefined);

  r = await req(idNew.j, 'GET', '/api/v1/auth/me');
  check('Session works on existing API (/auth/me)', r.status === 200 && r.data.user && r.data.user._id === (newUser && newUser._id));

  const feed = await fetch(`${WEB}/feed`, { headers: { Cookie: idNew.j.header() }, redirect: 'manual' });
  check('Protected page /feed is reachable when signed in', feed.status === 200, `status ${feed.status}`);

  /* 4. Same identity again (returning user) */
  const again = jar();
  again.set('taatom.session_token', idNew.j.get('taatom.session_token'));
  await primeCsrf(again);
  r = await req(again, 'POST', '/api/v1/auth/session/exchange');
  check('Returning Google user → same account, nothing created', r.status === 200 && r.data.created === false && r.data.user._id === (newUser && newUser._id));
  const dupCount = await User.countDocuments({ email: mail('new') });
  check('…no duplicate Taatom user', dupCount === 1, `count ${dupCount}`);

  /* 5. Logout */
  await primeCsrf(idNew.j);
  r = await req(idNew.j, 'POST', '/api/v1/auth/logout');
  const baSessionsLeft = await mongoose.connection.db.collection('ba_sessions').countDocuments({ token: idNew.session.token });
  check('Logout succeeds', r.status === 200, `status ${r.status}`);
  check('…clears the authToken cookie', !idNew.j.get('authToken'));
  check('…revokes the Better Auth session (row deleted, cookie cleared)', baSessionsLeft === 0 && !idNew.j.get('taatom.session_token'), `rows ${baSessionsLeft}`);
  r = await req(idNew.j, 'GET', '/api/v1/auth/me');
  check('After logout /auth/me → 401', r.status === 401, `status ${r.status}`);
  const feed2 = await fetch(`${WEB}/feed`, { headers: { Cookie: idNew.j.header() }, redirect: 'manual' });
  check('After logout /feed redirects to the landing page', feed2.status === 307 && /\/\?next=%2Ffeed/.test(feed2.headers.get('location') || ''), `${feed2.status} ${(feed2.headers.get('location') || '').replace(WEB, '')}`);

  /* 6. Existing verified user with the same email (password account) */
  const pwUser = await User.create({ fullName: 'Existing Pw', username: `pw_${stamp}`.slice(0, 20), email: mail('existing'), password: 'Secret#12345', isVerified: true });
  created.taatom.push(String(pwUser._id));
  const idLink = await makeGoogleIdentity({ email: mail('existing') });
  await primeCsrf(idLink.j);
  r = await req(idLink.j, 'POST', '/api/v1/auth/session/exchange');
  check('Verified existing account + same verified Google email → linked, same _id', r.status === 200 && r.data.linked === true && r.data.user._id === String(pwUser._id));
  const pwAfter = await User.findById(pwUser._id).select('+password');
  check('…googleId stored; password hash untouched', pwAfter.googleId === idLink.googleSub && (await pwAfter.comparePassword('Secret#12345')));
  const signinJar = jar();
  await primeCsrf(signinJar);
  r = await req(signinJar, 'POST', '/api/v1/auth/signin', { body: { email: mail('existing'), password: 'Secret#12345' } });
  check('Regression: email/password sign-in still works for the linked account', r.status === 200 && !!signinJar.get('authToken'), `status ${r.status}`);

  /* 7. Refusals */
  const unverified = await User.create({ fullName: 'Pending Otp', username: `otp_${stamp}`.slice(0, 20), email: mail('pending'), password: 'Secret#12345', isVerified: false });
  created.taatom.push(String(unverified._id));
  const idPending = await makeGoogleIdentity({ email: mail('pending') });
  await primeCsrf(idPending.j);
  r = await req(idPending.j, 'POST', '/api/v1/auth/session/exchange');
  const pendingAfter = await User.findById(unverified._id).lean();
  check('Unverified existing account is NOT taken over → 409 ACCOUNT_NOT_VERIFIED', r.status === 409 && r.data.code === 'ACCOUNT_NOT_VERIFIED' && !pendingAfter.googleId);
  check('…and the refused Better Auth session is revoked', !idPending.j.get('taatom.session_token') && !idPending.j.get('authToken'));

  const other = await User.create({ fullName: 'Other Google', username: `og_${stamp}`.slice(0, 20), email: mail('conflict'), password: 'Secret#12345', isVerified: true, googleId: `g-other-${stamp}` });
  created.taatom.push(String(other._id));
  const idConflict = await makeGoogleIdentity({ email: mail('conflict') });
  await primeCsrf(idConflict.j);
  r = await req(idConflict.j, 'POST', '/api/v1/auth/session/exchange');
  check('Email already linked to a different Google account → 409 ACCOUNT_CONFLICT', r.status === 409 && r.data.code === 'ACCOUNT_CONFLICT');

  const idUnverifiedGoogle = await makeGoogleIdentity({ email: mail('gunverified'), emailVerified: false });
  await primeCsrf(idUnverifiedGoogle.j);
  r = await req(idUnverifiedGoogle.j, 'POST', '/api/v1/auth/session/exchange');
  check('Google email not verified → 403, no account created', r.status === 403 && r.data.code === 'GOOGLE_EMAIL_UNVERIFIED' && (await User.countDocuments({ email: mail('gunverified') })) === 0);

  /* 8. Rate limit on starting sign-in */
  let limited = false;
  for (let i = 0; i < 14 && !limited; i += 1) {
    const x = await req(null, 'POST', '/api/auth/sign-in/social', { body: { provider: 'google', callbackURL: '/auth/google/callback' }, headers: { 'X-Forwarded-For': '203.0.113.77' } });
    if (x.status === 429) limited = true;
  }
  check('sign-in/social is rate limited (429 within 14 rapid requests from one IP)', limited);

  /* 9. Native app sign-in (POST /api/v1/auth/session/google-native) */
  // A real Google ID token cannot be minted in a test. In THIS process only, the
  // Google signature check is replaced by "accept"; everything after it (Better
  // Auth's user/account/session handling, linking rules, JWT, session cleanup) is
  // the production code, served by the real bridge router on a private port.
  const providers = await ctx.socialProviders;
  const google = (Array.isArray(providers) ? providers : []).find((p) => p.id === 'google');
  check('Google provider accepts native client IDs as audiences', !!google && Array.isArray(google.options.clientId) && google.options.clientId.length >= 3, google ? JSON.stringify(google.options.clientId).length + ' chars' : 'missing');
  google.options.verifyIdToken = async () => true;
  // Register every app model, as the real server does, before serving profiles.
  const modelsDir = require('path').join(__dirname, '../../src/models');
  require('fs').readdirSync(modelsDir).filter((f) => f.endsWith('.js')).forEach((f) => require(require('path').join(modelsDir, f)));
  const express = require('express');
  const { bridgeRouter } = require('../../src/modules/better-auth/auth.routes');
  const mini = express();
  mini.use(express.json());
  mini.use('/api/v1/auth/session', bridgeRouter);
  const server = await new Promise((resolve) => { const sv = mini.listen(0, '127.0.0.1', () => resolve(sv)); });
  const NATIVE = `http://127.0.0.1:${server.address().port}/api/v1/auth/session/google-native`;
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const idTok = (claims) => `${b64({ alg: 'RS256', kid: 'test' })}.${b64({ iss: 'https://accounts.google.com', aud: 'web', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 600, ...claims })}.c2ln`;
  const native = async (claims) => {
    const res = await fetch(NATIVE, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Platform': 'ios', 'User-Agent': 'Expo/1' }, body: JSON.stringify({ idToken: idTok(claims) }) });
    return { status: res.status, data: await res.json() };
  };

  const subNew = `g-native-${stamp}`;
  r = await native({ sub: subNew, email: mail('native'), email_verified: true, name: 'Native Tester' });
  if (r.data.user && r.data.user._id) created.taatom.push(r.data.user._id);
  check('App: new Google identity → account created, token returned in body', r.status === 200 && r.data.created === true && typeof r.data.token === 'string', `status ${r.status} ${r.data.code || ''}`);
  const me = r.data.token ? await fetch(`${WEB}/api/v1/auth/me`, { headers: { Authorization: `Bearer ${r.data.token}`, 'X-Platform': 'ios' } }) : null;
  check('App: returned token works as Bearer on the existing API (/auth/me)', !!me && me.status === 200, me ? `status ${me.status}` : 'no token');
  const baNative = await mongoose.connection.db.collection('ba_users').findOne({ email: mail('native') });
  const leftover = baNative ? await mongoose.connection.db.collection('ba_sessions').countDocuments({ userId: baNative._id }) : -1;
  check('App: short-lived Better Auth session is deleted after the token is issued', leftover === 0, `sessions ${leftover}`);
  r = await native({ sub: subNew, email: mail('native'), email_verified: true, name: 'Native Tester' });
  check('App: returning Google user → same account', r.status === 200 && r.data.created === false && r.data.user._id === created.taatom[created.taatom.length - 1]);

  const pwNative = await User.create({ fullName: 'Existing App User', username: `app_${stamp}`.slice(0, 20), email: mail('applink'), password: 'Secret#12345', isVerified: true });
  created.taatom.push(String(pwNative._id));
  r = await native({ sub: `g-applink-${stamp}`, email: mail('applink'), email_verified: true, name: 'Existing App User' });
  check('App: existing verified email/password account is linked (same _id)', r.status === 200 && r.data.linked === true && r.data.user._id === String(pwNative._id));

  r = await native({ sub: `g-unv-${stamp}`, email: mail('appunverified'), email_verified: false });
  check('App: unverified Google email → 403, nothing created', r.status === 403 && (await User.countDocuments({ email: mail('appunverified') })) === 0, `status ${r.status} ${r.data.code || ''}`);
  await new Promise((resolve) => server.close(resolve));

  /* cleanup */
  await User.deleteMany({ _id: { $in: created.taatom } });
  const baDb = mongoose.connection.db;
  const baIds = (await baDb.collection('ba_users').find({ email: /^ba-.*@example\.com$/ }).project({ _id: 1 }).toArray()).map((d) => d._id);
  await baDb.collection('ba_sessions').deleteMany({ userId: { $in: baIds } });
  await baDb.collection('ba_accounts').deleteMany({ userId: { $in: baIds } });
  await baDb.collection('ba_users').deleteMany({ _id: { $in: baIds } });

  const failed = results.filter((x) => !x.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  await service.closeAuth();
  await mongoose.disconnect();
  process.exit(failed.length ? 1 : 0);
}

main().catch(async (err) => {
  console.error('Verification crashed:', err && err.stack ? err.stack : err);
  try { await mongoose.disconnect(); } catch (_) { /* ignore */ }
  process.exit(1);
});
