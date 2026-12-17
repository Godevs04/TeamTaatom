/** Normalize emails the same way User.email stores them (trim + lowercase). */
function normalizeAuthEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function normalizeAuthUsername(username) {
  return String(username || '').trim().toLowerCase();
}

module.exports = { normalizeAuthEmail, normalizeAuthUsername };
