import logger from './logger';
import {
  markFounderSession,
  clearFounderSession,
  hasFounderSession,
} from './founderSession';

/**
 * Mark authenticated session. JWT is stored in an httpOnly cookie by the API —
 * do not put tokens in localStorage.
 */
export const setAuthToken = (token) => {
  if (token === undefined || token === null) {
    logger.error('❌ No session marker provided');
    return false;
  }
  markFounderSession();
  logger.debug('✅ Founder session marked (httpOnly cookie)');
  return true;
};

export const checkAuthToken = () => {
  const ok = hasFounderSession();
  logger.debug('Founder session:', ok ? 'Present' : 'Not found');
  return ok;
};

export const clearAuthToken = () => {
  clearFounderSession();
  logger.debug('🗑️ Founder session cleared');
};
