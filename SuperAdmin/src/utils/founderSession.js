/**
 * SuperAdmin session flag (non-secret). The JWT lives in an httpOnly cookie.
 * Legacy localStorage `founder_token` is cleared on mark/clear; Bearer still
 * works during migration if an old token remains until logout.
 */
const SESSION_FLAG = 'founder_session';

export function markFounderSession() {
  try {
    sessionStorage.setItem(SESSION_FLAG, '1');
  } catch {
    // ignore quota / private mode
  }
  try {
    localStorage.removeItem('founder_token');
  } catch {
    // ignore
  }
}

export function clearFounderSession() {
  try {
    sessionStorage.removeItem(SESSION_FLAG);
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem('founder_token');
  } catch {
    // ignore
  }
}

export function hasFounderSession() {
  try {
    if (sessionStorage.getItem(SESSION_FLAG) === '1') return true;
  } catch {
    // ignore
  }
  try {
    return Boolean(localStorage.getItem('founder_token'));
  } catch {
    return false;
  }
}

/** Legacy Bearer token if still present (migration only). Prefer cookie. */
export function getLegacyFounderToken() {
  try {
    return localStorage.getItem('founder_token');
  } catch {
    return null;
  }
}
