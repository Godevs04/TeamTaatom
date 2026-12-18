/**
 * Express wiring for Better Auth.
 *
 *  - mountBetterAuthHandler(app): Better Auth's own endpoints under /api/auth/*
 *    (sign-in/social, callback/google, get-session, sign-out, …). Must be mounted
 *    BEFORE express.json(), per the official Express integration, because the
 *    handler reads the raw request body itself.
 *
 *  - bridgeRouter (mounted at /api/v1/auth/session after body parsing):
 *      GET  /providers  -> which social providers are available (no secrets)
 *      POST /exchange   -> verified Better Auth session -> Taatom authToken cookie
 */

const express = require('express');
const jwt = require('jsonwebtoken');
const User = require('../../models/User');
const logger = require('../../utils/logger');
const { setAuthToken } = require('../../utils/authHelpers');
const { endpointLimiters } = require('../../middleware/rateLimit');
const { buildTrustedOrigins, BASE_PATH } = require('./auth.config');
const service = require('./auth.service');

const JWT_EXPIRES_IN = '30d'; // same as authController.generateToken

function mountBetterAuthHandler(app) {
  let handlerPromise = null;
  const getHandler = () => {
    if (!handlerPromise) {
      handlerPromise = Promise.all([service.getAuth(), service.getNodeHelpers()]).then(([auth, node]) =>
        node.toNodeHandler(auth)
      );
      handlerPromise.catch(() => {
        handlerPromise = null;
      });
    }
    return handlerPromise;
  };

  app.all(`${BASE_PATH}/*`, async (req, res, next) => {
    if (!service.isConfigured()) {
      return res.status(503).json({ error: 'Unavailable', code: 'BETTER_AUTH_NOT_CONFIGURED', message: 'Google sign-in is not available right now.' });
    }
    try {
      const handler = await getHandler();
      return await handler(req, res);
    } catch (err) {
      logger.error('Better Auth handler unavailable', { code: err && err.code, name: err && err.name, message: err && err.message });
      if (res.headersSent) return next(err);
      return res.status(503).json({ error: 'Unavailable', code: 'AUTH_UNAVAILABLE', message: 'Sign-in is temporarily unavailable. Please try again.' });
    }
  });
}

/** Browser requests must come from a trusted web origin (defence against login CSRF). */
function requireTrustedOrigin(req, res, next) {
  const origin = String(req.headers.origin || '').replace(/\/+$/, '').toLowerCase();
  const trusted = buildTrustedOrigins(process.env);
  if (!origin || !trusted.includes(origin)) {
    logger.warn('Better Auth exchange rejected: untrusted origin', { origin: origin || '(none)' });
    return res.status(403).json({ error: 'Forbidden', code: 'UNTRUSTED_ORIGIN', message: 'Request origin is not allowed.' });
  }
  return next();
}

const bridgeRouter = express.Router();

bridgeRouter.get('/providers', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ google: service.isConfigured() });
});

bridgeRouter.post('/exchange', endpointLimiters.signin, requireTrustedOrigin, async (req, res) => {
  if (!service.isConfigured()) {
    return res.status(503).json({ error: 'Unavailable', code: 'BETTER_AUTH_NOT_CONFIGURED', message: 'Google sign-in is not available right now.' });
  }
  let session;
  try {
    session = await service.getRequestSession(req);
  } catch (err) {
    logger.error('Better Auth session lookup failed', { code: err && err.code, name: err && err.name, message: err && err.message });
    return res.status(503).json({ error: 'Unavailable', code: 'AUTH_UNAVAILABLE', message: 'Sign-in is temporarily unavailable. Please try again.' });
  }
  if (!session || !session.user) {
    return res.status(401).json({ error: 'Access denied', code: 'SESSION_MISSING', message: 'Your Google sign-in session was not found or has expired. Please try again.' });
  }

  return completeGoogleSignIn(req, res, session.user, {
    onRefuse: () => service.revokeRequestSession(req, res),
  });
});

/**
 * Shared by web (exchange) and mobile (native): map the verified Better Auth
 * identity to a Taatom user and issue the existing Taatom session — httpOnly
 * cookie for web, token in the body for the apps (setAuthToken decides).
 */
async function completeGoogleSignIn(req, res, baUser, { onRefuse, channel = 'web' }) {
  try {
    const auth = await service.getAuth();
    const googleAccountId = await service.findGoogleAccountId(auth, baUser.id);
    const { user, created, linked } = await service.resolveTaatomUser({ baUser, googleAccountId }, { User });
    if (baUser.taatomUserId !== String(user._id)) {
      await service.setTaatomLink(auth, baUser.id, user._id);
    }

    user.lastLogin = new Date();
    await user.save();

    const token = jwt.sign({ userId: user._id }, process.env.JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
    const tokenResponse = setAuthToken(res, token, req);

    logger.info('Google sign-in via Better Auth', { userId: String(user._id), created, linked, channel });
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({
      message: 'Google sign-in successful',
      created,
      linked,
      ...tokenResponse, // web: cookie only (dev LAN fallback adds token); apps: token in body
      user: await user.getPublicProfile(),
    });
  } catch (err) {
    // Do not leave a Better Auth session behind for an identity we refused.
    if (onRefuse) await onRefuse();
    if (err instanceof service.LinkError) {
      logger.warn('Google sign-in refused', { code: err.code, channel });
      return res.status(err.status).json({ error: 'Sign-in refused', code: err.code, message: err.message });
    }
    logger.error('Google sign-in failed', { name: err && err.name, message: err && err.message, channel });
    return res.status(500).json({ error: 'Internal server error', code: 'EXCHANGE_FAILED', message: 'We could not complete Google sign-in. Please try again.' });
  }
}

/**
 * POST /api/v1/auth/session/google-native  { idToken, nonce? }
 * For the iOS / Android apps (native Google Sign-In). Returns { token, user }
 * like POST /auth/signin does for the apps.
 */
bridgeRouter.post('/google-native', endpointLimiters.signin, async (req, res) => {
  if (!service.isConfigured()) {
    return res.status(503).json({ error: 'Unavailable', code: 'BETTER_AUTH_NOT_CONFIGURED', message: 'Google sign-in is not available right now.' });
  }
  const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken.trim() : '';
  const nonce = typeof req.body?.nonce === 'string' ? req.body.nonce.trim() : undefined;
  // A Google ID token is a compact JWS: three base64url parts, a few KB at most.
  if (!idToken || idToken.length > 8192 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(idToken)) {
    return res.status(400).json({ error: 'Invalid request', code: 'ID_TOKEN_REQUIRED', message: 'A Google ID token is required.' });
  }
  if (nonce !== undefined && (nonce.length === 0 || nonce.length > 256)) {
    return res.status(400).json({ error: 'Invalid request', code: 'INVALID_NONCE', message: 'Invalid nonce.' });
  }

  let identity;
  try {
    identity = await service.signInWithGoogleIdToken({ idToken, nonce });
  } catch (err) {
    if (err instanceof service.LinkError) {
      logger.warn('Native Google sign-in rejected', { code: err.code });
      return res.status(err.status).json({ error: 'Sign-in refused', code: err.code, message: err.message });
    }
    logger.error('Native Google sign-in failed', { name: err && err.name, message: err && err.message });
    return res.status(503).json({ error: 'Unavailable', code: 'AUTH_UNAVAILABLE', message: 'Sign-in is temporarily unavailable. Please try again.' });
  }

  try {
    return await completeGoogleSignIn(req, res, identity.baUser, { channel: 'native' });
  } finally {
    // The apps use the Taatom JWT; the Better Auth session is not needed afterwards.
    await service.deleteSessionByToken(identity.sessionToken);
  }
});

module.exports = { mountBetterAuthHandler, bridgeRouter, requireTrustedOrigin, completeGoogleSignIn };
