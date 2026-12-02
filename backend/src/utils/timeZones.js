/**
 * Light IANA timezone helpers for community events.
 */

function isValidTimeZone(tz) {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function normalizeTimeZone(tz, fallback = 'UTC') {
  if (isValidTimeZone(tz)) return String(tz).trim();
  if (isValidTimeZone(fallback)) return String(fallback).trim();
  return 'UTC';
}

module.exports = {
  isValidTimeZone,
  normalizeTimeZone,
};
