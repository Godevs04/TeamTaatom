/**
 * Better Auth service: lazy initialisation plus the bridge between a Better Auth
 * (Google) identity and an existing Taatom `users` document.
 *
 * Why a bridge instead of replacing the JWT: every API route, the socket.io
 * handshake and the web middleware authenticate with the existing `authToken`
 * JWT cookie. Issuing that same cookie after a verified Better Auth session keeps
 * all of them working unchanged, while Better Auth owns the Google OAuth flow,
 * the provider account record and its own session (revoked on logout).
 */

const crypto = require('crypto');
const mongoose = require('mongoose');
const logger = require('../../utils/logger');
const { buildAuthOptions, missingConfig } = require('./auth.config');

let authPromise = null;
let nodeHelpers = null;
let mongoClient = null;

const isConfigured = (env = process.env) => missingConfig(env).length === 0;

/**
 * Build the Better Auth instance once, after MongoDB is connected. Uses dynamic
 * import() because better-auth is ESM-only and the backend is CommonJS; this works
 * on every supported Node version (no reliance on require(esm)).
 */
async function getAuth() {
  if (authPromise) return authPromise;
  authPromise = (async () => {
    const missing = missingConfig(process.env);
    if (missing.length) {
      const err = new Error(`Better Auth is not configured: missing ${missing.join(', ')}`);
      err.code = 'BETTER_AUTH_NOT_CONFIGURED';
      throw err;
    }
    if (mongoose.connection.readyState !== 1) {
      await mongoose.connection.asPromise();
    }
    const [{ betterAuth }, { mongodbAdapter }, node, { MongoClient }] = await Promise.all([
      import('better-auth'),
      import('better-auth/adapters/mongodb'),
      import('better-auth/node'),
      import('mongodb'),
    ]);
    nodeHelpers = node;
    // Same MongoDB deployment and database as the app, but a dedicated small
    // pool: the Better Auth adapter is built on the `mongodb` 7 driver while
    // Mongoose bundles driver 6, and BSON objects cannot cross between them
    // (BSONVersionError), so Mongoose's client cannot be shared safely.
    mongoClient = new MongoClient(process.env.MONGO_URL, {
      maxPoolSize: parseInt(process.env.BETTER_AUTH_MONGO_POOL_SIZE, 10) || 5,
      minPoolSize: 0,
      serverSelectionTimeoutMS: parseInt(process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS, 10) || 5000,
      appName: 'taatom-better-auth',
    });
    await mongoClient.connect();
    // Transactions are off: local/standalone servers do not support them and
    // every Better Auth write used here is a single-document write.
    const database = mongodbAdapter(mongoClient.db(mongoose.connection.name), { transaction: false });
    const auth = betterAuth(buildAuthOptions(process.env, { database, logger }));
    logger.info('Better Auth initialised', { basePath: '/api/auth', collections: 'ba_*' });
    return auth;
  })();
  authPromise.catch(() => {
    // Allow a later retry (e.g. Mongo came back) instead of caching the failure forever.
    authPromise = null;
    if (mongoClient) mongoClient.close().catch(() => {});
    mongoClient = null;
  });
  return authPromise;
}

/** Close the Better Auth MongoDB pool (graceful shutdown). */
async function closeAuth() {
  const client = mongoClient;
  authPromise = null;
  mongoClient = null;
  if (client) await client.close();
}

async function getNodeHelpers() {
  if (!nodeHelpers) await getAuth();
  return nodeHelpers;
}

/* ------------------------------------------------------------------ */
/* Identity mapping: Better Auth user  ->  Taatom user                 */
/* ------------------------------------------------------------------ */

class LinkError extends Error {
  constructor(code, status, message) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const USERNAME_MAX = 20;

function usernameBase(email, name) {
  const fromEmail = String(email || '').split('@')[0];
  const raw = (fromEmail || name || 'traveller').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  const base = (raw || 'traveller').slice(0, USERNAME_MAX - 5);
  return base.length >= 3 ? base : `${base}___`.slice(0, 3);
}

async function generateUniqueUsername(User, email, name) {
  const base = usernameBase(email, name);
  if (!(await User.exists({ username: base }))) return base;
  for (let i = 0; i < 8; i += 1) {
    const candidate = `${base}_${crypto.randomInt(1000, 9999)}`.slice(0, USERNAME_MAX);
    if (!(await User.exists({ username: candidate }))) return candidate;
  }
  return `user_${crypto.randomBytes(6).toString('hex')}`.slice(0, USERNAME_MAX);
}

/**
 * Find or create the Taatom user for a verified Google identity.
 *
 * Rules (documented in docs/auth/better-auth-web.md, "Account linking"):
 *  1. Already linked (ba user has taatomUserId)      -> that user.
 *  2. A Taatom user already has this googleId        -> that user.
 *  3. Google did not verify the email                -> refuse.
 *  4. A Taatom user has the same email:
 *       - with a different googleId                  -> refuse (conflict).
 *       - not yet email-verified (OTP pending)        -> refuse; never take over
 *         an account whose owner has not proven the address.
 *       - verified                                   -> link (set googleId).
 *  5. Otherwise create a new Taatom user (no admin rights; there is no role
 *     field, and SuperAdmin accounts live in a separate collection).
 *
 * @param {{ baUser: {id:string,email:string,emailVerified:boolean,name?:string,image?:string,taatomUserId?:string},
 *           googleAccountId: string }} identity
 * @param {{ User: import('mongoose').Model<any>, now?: () => Date }} deps
 * @returns {Promise<{ user: any, created: boolean, linked: boolean }>}
 */
async function resolveTaatomUser(identity, deps) {
  const { User } = deps;
  const now = deps.now || (() => new Date());
  const { baUser, googleAccountId } = identity;
  const email = String(baUser.email || '').trim().toLowerCase();

  if (!googleAccountId) {
    throw new LinkError('GOOGLE_ACCOUNT_MISSING', 400, 'No Google account is attached to this session.');
  }

  if (baUser.taatomUserId && mongoose.isValidObjectId(baUser.taatomUserId)) {
    const linkedUser = await User.findById(baUser.taatomUserId);
    if (linkedUser) {
      if (linkedUser.googleId && linkedUser.googleId !== googleAccountId) {
        throw new LinkError('ACCOUNT_CONFLICT', 409, 'This Taatom account is linked to a different Google account.');
      }
      return { user: linkedUser, created: false, linked: false };
    }
  }

  const byGoogle = await User.findOne({ googleId: googleAccountId });
  if (byGoogle) return { user: byGoogle, created: false, linked: false };

  if (!email || baUser.emailVerified !== true) {
    throw new LinkError('GOOGLE_EMAIL_UNVERIFIED', 403, 'Your Google account email is not verified.');
  }

  const byEmail = await User.findOne({ email });
  if (byEmail) {
    if (byEmail.googleId && byEmail.googleId !== googleAccountId) {
      throw new LinkError('ACCOUNT_CONFLICT', 409, 'This email is already linked to a different Google account.');
    }
    if (!byEmail.isVerified) {
      throw new LinkError(
        'ACCOUNT_NOT_VERIFIED',
        409,
        'An account with this email is waiting for email verification. Verify it with the code we emailed you, or reset your password, then continue with Google.'
      );
    }
    byEmail.googleId = googleAccountId;
    if (!byEmail.profilePic && baUser.image) byEmail.profilePic = baUser.image;
    await byEmail.save();
    return { user: byEmail, created: false, linked: true };
  }

  const user = new User({
    fullName: (baUser.name || email.split('@')[0] || 'Traveller').slice(0, 50),
    username: await generateUniqueUsername(User, email, baUser.name),
    email,
    googleId: googleAccountId,
    profilePic: baUser.image || '',
    isVerified: true,
    // Unusable random password (hashed by the model's pre-save hook). The user
    // can set a real one later with "Forgot password".
    password: crypto.randomBytes(32).toString('hex'),
    termsAcceptedAt: now(),
  });
  try {
    await user.save();
  } catch (err) {
    if (err && err.code === 11000) {
      // Two exchanges raced for the same new identity; the other one won.
      const existing = await User.findOne({ $or: [{ googleId: googleAccountId }, { email }] });
      if (existing && (existing.googleId === googleAccountId)) {
        return { user: existing, created: false, linked: false };
      }
    }
    if (err && err.name === 'ValidationError') {
      throw new LinkError('PROFILE_INVALID', 422, 'We could not create a Taatom profile from this Google account.');
    }
    throw err;
  }
  return { user, created: true, linked: false };
}

/* ------------------------------------------------------------------ */
/* Request helpers                                                     */
/* ------------------------------------------------------------------ */

/** Better Auth session for this request, or null. Never throws for a bad/expired cookie. */
async function getRequestSession(req) {
  const auth = await getAuth();
  const { fromNodeHeaders } = await getNodeHelpers();
  return auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
}

async function findGoogleAccountId(auth, baUserId) {
  const ctx = await auth.$context;
  const accounts = await ctx.internalAdapter.findAccounts(baUserId);
  const google = (accounts || []).find((a) => a.providerId === 'google');
  return google ? google.accountId : null;
}

async function setTaatomLink(auth, baUserId, taatomUserId) {
  const ctx = await auth.$context;
  await ctx.internalAdapter.updateUser(baUserId, { taatomUserId: String(taatomUserId) });
}

/**
 * Native (iOS / Android) Google sign-in: the app obtains a Google ID token with
 * the platform's own account picker and sends it here. Better Auth verifies the
 * token (Google signature, issuer, expiry, audience = one of our client IDs,
 * optional nonce) and records the identity in ba_users / ba_accounts exactly as
 * the web redirect flow does.
 *
 * The mobile app authenticates with the existing Taatom JWT (Bearer), not with a
 * Better Auth cookie, so the short-lived Better Auth session created by the
 * sign-in is deleted again by the caller once the JWT is issued.
 *
 * @returns {Promise<{ baUser: object, sessionToken: string }>}
 */
async function signInWithGoogleIdToken({ idToken, nonce }) {
  const auth = await getAuth();
  let result;
  try {
    result = await auth.api.signInSocial({
      body: { provider: 'google', idToken: { token: idToken, ...(nonce ? { nonce } : {}) } },
    });
  } catch (err) {
    const status = err && (err.statusCode || err.status);
    if (status === 401 || status === 403 || status === 'UNAUTHORIZED' || status === 'FORBIDDEN') {
      throw new LinkError('INVALID_GOOGLE_TOKEN', 401, 'Google sign-in could not be verified. Please try again.');
    }
    throw err;
  }
  if (!result || !result.token) {
    throw new LinkError('INVALID_GOOGLE_TOKEN', 401, 'Google sign-in could not be verified. Please try again.');
  }
  const ctx = await auth.$context;
  const found = await ctx.internalAdapter.findSession(result.token);
  if (!found || !found.user) {
    throw new LinkError('SESSION_MISSING', 401, 'Google sign-in session was not created. Please try again.');
  }
  return { baUser: found.user, sessionToken: result.token };
}

async function deleteSessionByToken(sessionToken) {
  if (!sessionToken) return;
  try {
    const auth = await getAuth();
    const ctx = await auth.$context;
    await ctx.internalAdapter.deleteSession(sessionToken);
  } catch (err) {
    logger.warn('Could not delete Better Auth session', { name: err && err.name });
  }
}

/**
 * Revoke the Better Auth session (if any) and expire its cookies on `res`.
 * Best effort: logout must still succeed when Better Auth is down or unconfigured.
 */
async function revokeRequestSession(req, res) {
  const cookieHeader = req.headers.cookie || '';
  if (!/taatom\.session_token=/.test(cookieHeader)) return false;
  try {
    const auth = await getAuth();
    const { fromNodeHeaders } = await getNodeHelpers();
    const result = await auth.api.signOut({ headers: fromNodeHeaders(req.headers), returnHeaders: true });
    const setCookies = result && result.headers && typeof result.headers.getSetCookie === 'function'
      ? result.headers.getSetCookie()
      : [];
    if (setCookies.length) res.append('Set-Cookie', setCookies);
    return true;
  } catch (err) {
    logger.warn('Better Auth sign-out failed (session cookie cleared by expiry only)', { code: err && err.code, name: err && err.name });
    return false;
  }
}

module.exports = {
  getAuth,
  closeAuth,
  getNodeHelpers,
  isConfigured,
  resolveTaatomUser,
  getRequestSession,
  findGoogleAccountId,
  setTaatomLink,
  revokeRequestSession,
  signInWithGoogleIdToken,
  deleteSessionByToken,
  LinkError,
  // exported for tests
  _usernameBase: usernameBase,
};
