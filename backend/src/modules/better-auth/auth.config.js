/**
 * Better Auth configuration (web Google sign-in, milestone 1).
 *
 * Pure builder: takes the environment and returns the options object passed to
 * `betterAuth()`. Kept free of side effects so it can be unit-tested without a
 * database or the ESM-only better-auth package.
 *
 * Architecture (see docs/auth/better-auth-web.md):
 *   browser ──► www.taatom.com/api/auth/*  (Next.js rewrite, same origin)
 *           ──► Express /api/auth/*        (Better Auth handler)
 *           ──► MongoDB (ba_* collections, same database as the app)
 *
 * Better Auth owns the Google identity (ba_users / ba_accounts) and its own
 * session (ba_sessions). The existing Taatom session (the `authToken` JWT
 * cookie used by every API route and the socket) is issued from that session
 * by POST /api/v1/auth/session/exchange — see auth.service.js.
 */

const BASE_PATH = '/api/auth';

/** Collections are prefixed so they can never collide with the app's own `users` etc. */
const MODEL_NAMES = Object.freeze({
  user: 'ba_users',
  session: 'ba_sessions',
  account: 'ba_accounts',
  verification: 'ba_verifications',
});

const DAY = 60 * 60 * 24;

const stripSlash = (value) => (typeof value === 'string' ? value.trim().replace(/\/+$/, '') : '');

/**
 * Origins allowed to start a sign-in and to be used as callback targets.
 * Explicit allow-list only (no wildcards). Apex and www variants of the web
 * origins are both trusted because taatom.com and www.taatom.com both serve
 * the web app.
 */
function buildTrustedOrigins(env) {
  const out = new Set();
  const add = (value) => {
    const origin = stripSlash(value);
    if (!origin || !/^https?:\/\//i.test(origin)) return;
    out.add(origin.toLowerCase());
    if (/^https:\/\/www\./i.test(origin)) out.add(origin.replace(/^https:\/\/www\./i, 'https://').toLowerCase());
    else if (/^https:\/\//i.test(origin)) out.add(origin.replace(/^https:\/\//i, 'https://www.').toLowerCase());
  };
  add(env.BETTER_AUTH_URL);
  add(env.WEB_FRONTEND_URL);
  add(env.FRONTEND_URL);
  String(env.BETTER_AUTH_TRUSTED_ORIGINS || '')
    .split(',')
    .forEach(add);
  if (env.NODE_ENV !== 'production') {
    add('http://localhost:3001');
  }
  return [...out];
}

/**
 * Google OAuth client for the web flow. BETTER_AUTH_GOOGLE_CLIENT_ID/SECRET take
 * precedence so the web client can differ from the one the mobile flow uses
 * (GOOGLE_CLIENT_ID/SECRET). The pair is never mixed: if the dedicated ID is
 * set, the dedicated secret is required too.
 */
function googleCredentials(env) {
  const dedicated = String(env.BETTER_AUTH_GOOGLE_CLIENT_ID || '').trim();
  if (dedicated) {
    return {
      clientId: dedicated,
      clientSecret: String(env.BETTER_AUTH_GOOGLE_CLIENT_SECRET || '').trim(),
      idVar: 'BETTER_AUTH_GOOGLE_CLIENT_ID',
      secretVar: 'BETTER_AUTH_GOOGLE_CLIENT_SECRET',
    };
  }
  return {
    clientId: String(env.GOOGLE_CLIENT_ID || '').trim(),
    clientSecret: String(env.GOOGLE_CLIENT_SECRET || '').trim(),
    idVar: 'GOOGLE_CLIENT_ID',
    secretVar: 'GOOGLE_CLIENT_SECRET',
  };
}

/**
 * Every Google client ID whose ID tokens Better Auth accepts. The web client
 * comes first (it is the one used for the redirect flow); the native iOS and
 * Android client IDs from BETTER_AUTH_GOOGLE_NATIVE_CLIENT_IDS follow, so an ID
 * token minted for the mobile app (aud = any of these) verifies too.
 */
function googleAudiences(env) {
  const web = googleCredentials(env).clientId;
  const native = String(env.BETTER_AUTH_GOOGLE_NATIVE_CLIENT_IDS || '')
    .split(',')
    .map((v) => v.trim())
    .filter((v) => v && v !== web);
  return web ? [web, ...native] : native;
}

/** Which required variables are missing (names only — never values). */
function missingConfig(env) {
  const google = googleCredentials(env);
  const missing = ['BETTER_AUTH_SECRET', 'BETTER_AUTH_URL'].filter((key) => !String(env[key] || '').trim());
  if (!google.clientId) missing.push(google.idVar);
  if (!google.clientSecret) missing.push(google.secretVar);
  if (env.BETTER_AUTH_SECRET && String(env.BETTER_AUTH_SECRET).length < 32) {
    missing.push('BETTER_AUTH_SECRET (must be at least 32 characters)');
  }
  return missing;
}

/**
 * Where the browser lands after Google. Must be a path on the web app; the
 * page there calls the exchange endpoint and routes the user on.
 */
function webUrl(env, path) {
  const base = stripSlash(env.WEB_FRONTEND_URL) || stripSlash(env.BETTER_AUTH_URL);
  return `${base}${path}`;
}

/**
 * @param {NodeJS.ProcessEnv} env
 * @param {{ database: unknown, logger?: { info: Function, warn: Function, error: Function } }} deps
 */
function buildAuthOptions(env, deps = {}) {
  const isProduction = env.NODE_ENV === 'production';
  const baseURL = stripSlash(env.BETTER_AUTH_URL);

  return {
    appName: 'Taatom',
    baseURL,
    basePath: BASE_PATH,
    secret: env.BETTER_AUTH_SECRET,
    database: deps.database,
    trustedOrigins: buildTrustedOrigins(env),

    // Existing email/password sign-in stays on /api/v1/auth/signin.
    emailAndPassword: { enabled: false },

    socialProviders: {
      google: {
        // String for web-only; array (web first) once native client IDs are set.
        clientId: googleAudiences(env).length > 1 ? googleAudiences(env) : googleCredentials(env).clientId,
        clientSecret: googleCredentials(env).clientSecret,
        // Better Auth requests openid + email + profile by default; nothing more
        // (no Gmail or Drive scopes) is added here.
        prompt: 'select_account',
      },
    },

    user: {
      modelName: MODEL_NAMES.user,
      additionalFields: {
        // Link to the existing Taatom `users` document. Server-set only:
        // `input: false` means no client request can write it.
        taatomUserId: { type: 'string', required: false, input: false },
      },
    },
    session: {
      modelName: MODEL_NAMES.session,
      expiresIn: 30 * DAY, // matches the 30-day Taatom JWT
      updateAge: DAY, // sliding renewal at most once a day
      freshAge: DAY,
    },
    account: {
      modelName: MODEL_NAMES.account,
      // Linking a second provider to a Better Auth user is not needed in this
      // milestone; keep it off so nothing links silently.
      accountLinking: { enabled: false },
    },
    verification: { modelName: MODEL_NAMES.verification },

    rateLimit: {
      enabled: true,
      window: 60,
      max: 60,
      storage: 'database',
      modelName: 'ba_rate_limits',
      customRules: {
        '/sign-in/social': { window: 60, max: 10 },
        '/callback/*': { window: 60, max: 20 },
      },
    },

    advanced: {
      cookiePrefix: 'taatom',
      // __Secure- prefixed, Secure cookies in production (HTTPS only).
      useSecureCookies: isProduction,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax', // must be lax: the OAuth callback is a cross-site top-level redirect
        secure: isProduction,
        path: '/',
      },
      ipAddress: {
        // The web app reaches the API through the Next.js proxy (and nginx in
        // production), which append to x-forwarded-for. Multi-hop values are only
        // trusted when the hops are listed in BETTER_AUTH_TRUSTED_PROXIES.
        ipAddressHeaders: ['x-forwarded-for'],
        trustedProxies: String(env.BETTER_AUTH_TRUSTED_PROXIES || '')
          .split(',')
          .map((v) => v.trim())
          .filter(Boolean),
      },
    },

    // Failed OAuth callbacks (cancelled consent, bad state, …) land back on the
    // web login page with ?error=<code> instead of a raw JSON error.
    onAPIError: {
      errorURL: webUrl(env, '/auth/login'),
      onError: (error) => {
        if (deps.logger) {
          deps.logger.warn('Better Auth API error', {
            name: error && error.name,
            status: error && (error.status || error.statusCode),
            code: error && error.body && error.body.code,
          });
        }
      },
    },

    telemetry: { enabled: false },
  };
}

module.exports = {
  BASE_PATH,
  MODEL_NAMES,
  buildAuthOptions,
  buildTrustedOrigins,
  missingConfig,
  googleCredentials,
  googleAudiences,
  webUrl,
};
