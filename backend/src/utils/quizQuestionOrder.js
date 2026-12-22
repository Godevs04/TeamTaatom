const crypto = require('crypto');

function shuffleIds(ids) {
  const next = ids.map((id) => String(id));
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

/**
 * Keep a participant's existing order, drop removed questions, and append any
 * questions that were not part of the saved order.
 */
function resolveQuestionOrder(questionIds, savedOrder) {
  const currentIds = questionIds.map((id) => String(id));
  const current = new Set(currentIds);
  const kept = [];
  const seen = new Set();

  for (const id of savedOrder || []) {
    const key = String(id);
    if (!current.has(key) || seen.has(key)) continue;
    kept.push(key);
    seen.add(key);
  }

  const missing = currentIds.filter((id) => !seen.has(id));
  if (!kept.length) return shuffleIds(currentIds);
  if (!missing.length) return kept;
  return kept.concat(shuffleIds(missing));
}

function orderQuestions(questions, orderIds) {
  const byId = new Map(questions.map((q) => [String(q._id), q]));
  const ordered = [];
  for (const id of orderIds) {
    const question = byId.get(String(id));
    if (!question) continue;
    ordered.push(question);
    byId.delete(String(id));
  }
  for (const question of byId.values()) ordered.push(question);
  return ordered;
}

module.exports = {
  shuffleIds,
  resolveQuestionOrder,
  orderQuestions,
};
