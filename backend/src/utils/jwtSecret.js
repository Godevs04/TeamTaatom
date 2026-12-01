/**
 * Fail closed: never sign/verify with a hardcoded fallback secret.
 */
function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || typeof secret !== 'string' || !secret.trim()) {
    throw new Error('JWT_SECRET environment variable is required');
  }
  return secret;
}

module.exports = { getJwtSecret };
