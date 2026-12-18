/**
 * Better Auth (web Google sign-in): configuration and account-linking rules.
 * Pure unit tests — no database and no ESM import of better-auth.
 */

const { buildAuthOptions, buildTrustedOrigins, missingConfig, googleCredentials, googleAudiences, MODEL_NAMES } = require('../modules/better-auth/auth.config');
const { resolveTaatomUser, LinkError, _usernameBase } = require('../modules/better-auth/auth.service');

const SECRET = 'x'.repeat(48);
const prodEnv = {
  NODE_ENV: 'production',
  BETTER_AUTH_SECRET: SECRET,
  BETTER_AUTH_URL: 'https://www.taatom.com',
  WEB_FRONTEND_URL: 'https://www.taatom.com',
  FRONTEND_URL: 'https://taatom.com',
  GOOGLE_CLIENT_ID: 'id.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'secret',
};

describe('Better Auth config', () => {
  test('production options: secure cookies, lax SameSite, prefixed collections, no email/password', () => {
    const o = buildAuthOptions(prodEnv, { database: {} });
    expect(o.baseURL).toBe('https://www.taatom.com');
    expect(o.basePath).toBe('/api/auth');
    expect(o.advanced.useSecureCookies).toBe(true);
    expect(o.advanced.defaultCookieAttributes).toMatchObject({ httpOnly: true, sameSite: 'lax', secure: true });
    expect(o.emailAndPassword.enabled).toBe(false);
    expect(o.user.modelName).toBe(MODEL_NAMES.user);
    expect(Object.values(MODEL_NAMES).every((n) => n.startsWith('ba_'))).toBe(true);
    expect(o.user.additionalFields.taatomUserId.input).toBe(false);
    expect(o.socialProviders.google.prompt).toBe('select_account');
    expect(o.socialProviders.google.scope).toBeUndefined(); // defaults only: openid email profile
    expect(o.rateLimit.enabled).toBe(true);
    expect(o.session.expiresIn).toBe(30 * 24 * 60 * 60);
    expect(o.onAPIError.errorURL).toBe('https://www.taatom.com/auth/login');
  });

  test('trusted origins are an explicit list (apex + www), no localhost or wildcards in production', () => {
    const origins = buildTrustedOrigins(prodEnv);
    expect(origins).toEqual(expect.arrayContaining(['https://www.taatom.com', 'https://taatom.com']));
    expect(origins.some((o) => o.includes('*'))).toBe(false);
    expect(origins.some((o) => o.includes('localhost'))).toBe(false);
    expect(buildTrustedOrigins({ ...prodEnv, NODE_ENV: 'development' })).toContain('http://localhost:3001');
  });

  test('missing or weak configuration is reported by name only', () => {
    expect(missingConfig(prodEnv)).toEqual([]);
    const missing = missingConfig({ ...prodEnv, GOOGLE_CLIENT_SECRET: '', BETTER_AUTH_SECRET: 'short' });
    expect(missing).toEqual(expect.arrayContaining(['GOOGLE_CLIENT_SECRET', 'BETTER_AUTH_SECRET (must be at least 32 characters)']));
    expect(missing.join(' ')).not.toContain('short');
  });

  test('dedicated web Google client wins, and is never mixed with the mobile secret', () => {
    const env = { ...prodEnv, BETTER_AUTH_GOOGLE_CLIENT_ID: 'web.apps.googleusercontent.com', BETTER_AUTH_GOOGLE_CLIENT_SECRET: 'websecret' };
    expect(googleCredentials(env)).toMatchObject({ clientId: 'web.apps.googleusercontent.com', clientSecret: 'websecret' });
    expect(buildAuthOptions(env, {}).socialProviders.google.clientId).toBe('web.apps.googleusercontent.com');
    const half = { ...prodEnv, BETTER_AUTH_GOOGLE_CLIENT_ID: 'web.apps.googleusercontent.com' };
    expect(googleCredentials(half).clientSecret).toBe('');
    expect(missingConfig(half)).toContain('BETTER_AUTH_GOOGLE_CLIENT_SECRET');
    expect(googleCredentials(prodEnv).clientId).toBe('id.apps.googleusercontent.com');
  });

  test('native iOS/Android client IDs are accepted ID-token audiences, web client first', () => {
    const env = { ...prodEnv, BETTER_AUTH_GOOGLE_CLIENT_ID: 'web', BETTER_AUTH_GOOGLE_CLIENT_SECRET: 's', BETTER_AUTH_GOOGLE_NATIVE_CLIENT_IDS: ' ios , android,web,' };
    expect(googleAudiences(env)).toEqual(['web', 'ios', 'android']);
    expect(buildAuthOptions(env, {}).socialProviders.google.clientId).toEqual(['web', 'ios', 'android']);
    expect(buildAuthOptions({ ...env, BETTER_AUTH_GOOGLE_NATIVE_CLIENT_IDS: '' }, {}).socialProviders.google.clientId).toBe('web');
  });
});

/* Minimal in-memory stand-in for the Mongoose User model. */
function fakeUserModel(seed = []) {
  const rows = seed.map((r) => ({ ...r }));
  const wrap = (row) =>
    row && Object.assign(row, {
      save: jest.fn(async function save() { return this; }),
    });
  const match = (row, q) =>
    Object.entries(q).every(([k, v]) => (k === '$or' ? v.some((sub) => match(row, sub)) : row[k] === v));
  function User(data) {
    Object.assign(this, data, { _id: `new_${rows.length + 1}` });
    this.save = jest.fn(async () => {
      if (rows.some((r) => r.email === this.email || (this.googleId && r.googleId === this.googleId))) {
        const err = new Error('dup');
        err.code = 11000;
        throw err;
      }
      rows.push(this);
      return this;
    });
  }
  User.findById = jest.fn(async (id) => wrap(rows.find((r) => String(r._id) === String(id))) || null);
  User.findOne = jest.fn(async (q) => wrap(rows.find((r) => match(r, q))) || null);
  User.exists = jest.fn(async (q) => rows.some((r) => match(r, q)));
  User.rows = rows;
  return User;
}

const identity = (over = {}) => ({
  baUser: { id: 'ba1', email: 'kavin@taatom.com', emailVerified: true, name: 'Kavin Kumar K', image: 'https://lh3.googleusercontent.com/a/x', ...over },
  googleAccountId: 'google-sub-1',
});

describe('resolveTaatomUser (account linking rules)', () => {
  test('creates a new verified user with a generated username and an unusable random password', async () => {
    const User = fakeUserModel();
    const { user, created } = await resolveTaatomUser(identity(), { User, now: () => new Date('2026-12-18T00:00:00Z') });
    expect(created).toBe(true);
    expect(user).toMatchObject({ email: 'kavin@taatom.com', googleId: 'google-sub-1', isVerified: true, username: 'kavin' });
    expect(user.password).toMatch(/^[a-f0-9]{64}$/);
    expect(user.password).not.toBe('google_oauth_placeholder');
    expect(user.termsAcceptedAt).toEqual(new Date('2026-12-18T00:00:00Z'));
    expect(user.role).toBeUndefined();
  });

  test('finds the existing user by googleId first', async () => {
    const User = fakeUserModel([{ _id: 'u1', email: 'other@taatom.com', googleId: 'google-sub-1', isVerified: true }]);
    const { user, created, linked } = await resolveTaatomUser(identity(), { User });
    expect(user._id).toBe('u1');
    expect(created).toBe(false);
    expect(linked).toBe(false);
  });

  test('links a verified email account and keeps its id', async () => {
    const User = fakeUserModel([{ _id: 'u2', email: 'kavin@taatom.com', isVerified: true, profilePic: '' }]);
    const { user, linked } = await resolveTaatomUser(identity(), { User });
    expect(user._id).toBe('u2');
    expect(linked).toBe(true);
    expect(user.googleId).toBe('google-sub-1');
    expect(user.save).toHaveBeenCalled();
  });

  test('refuses to take over an account whose email is not yet verified', async () => {
    const User = fakeUserModel([{ _id: 'u3', email: 'kavin@taatom.com', isVerified: false }]);
    await expect(resolveTaatomUser(identity(), { User })).rejects.toMatchObject({ code: 'ACCOUNT_NOT_VERIFIED', status: 409 });
    expect(User.rows[0].googleId).toBeUndefined();
  });

  test('refuses when the email is linked to a different Google account', async () => {
    const User = fakeUserModel([{ _id: 'u4', email: 'kavin@taatom.com', isVerified: true, googleId: 'someone-else' }]);
    await expect(resolveTaatomUser(identity(), { User })).rejects.toBeInstanceOf(LinkError);
    await expect(resolveTaatomUser(identity(), { User })).rejects.toMatchObject({ code: 'ACCOUNT_CONFLICT' });
  });

  test('refuses a Google identity whose email Google did not verify', async () => {
    const User = fakeUserModel();
    await expect(resolveTaatomUser(identity({ emailVerified: false }), { User })).rejects.toMatchObject({ code: 'GOOGLE_EMAIL_UNVERIFIED', status: 403 });
    expect(User.rows).toHaveLength(0);
  });

  test('picks a free username when the base is taken', async () => {
    const User = fakeUserModel([{ _id: 'u5', email: 'a@b.com', username: 'kavin', isVerified: true }]);
    const { user } = await resolveTaatomUser(identity(), { User });
    expect(user.username).toMatch(/^kavin_\d{4}$/);
  });

  test('username base is sanitised and length-limited', () => {
    expect(_usernameBase('Kavin.Kumar+trips@gmail.com')).toBe('kavin_kumar_tri'); // 15-char base leaves room for a _NNNN suffix
    expect(_usernameBase('a@x.com')).toHaveLength(3);
    expect(_usernameBase('averyveryveryverylongname@x.com').length).toBeLessThanOrEqual(15);
  });
});
