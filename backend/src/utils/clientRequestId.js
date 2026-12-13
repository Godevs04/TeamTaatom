/**
 * Client-generated keys so a double-tap / retry cannot insert two documents.
 */

function normalizeClientRequestId(raw) {
  const s = String(raw || '').trim().slice(0, 64);
  return s.length >= 8 ? s : '';
}

function readClientRequestId(req) {
  if (!req) return '';
  return normalizeClientRequestId(
    req.body?.clientRequestId ||
      req.body?.idempotencyKey ||
      req.get?.('Idempotency-Key') ||
      req.get?.('idempotency-key')
  );
}

function sortedPairKey(a, b) {
  const ids = [String(a || ''), String(b || '')].filter(Boolean).sort();
  if (ids.length !== 2 || ids[0] === ids[1]) return '';
  return `${ids[0]}:${ids[1]}`;
}

module.exports = {
  normalizeClientRequestId,
  readClientRequestId,
  sortedPairKey,
};
