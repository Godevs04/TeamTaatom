/**
 * A like implies the post was seen. Views must never be below likes
 * in scoring, snapshots, or stored counters.
 */
function coerceViewsAtLeastLikes(views, likes) {
  const likeN = Math.max(0, Math.round(Number(likes) || 0));
  const viewN = Math.max(0, Math.round(Number(views) || 0));
  return { likes: likeN, views: Math.max(viewN, likeN) };
}

module.exports = { coerceViewsAtLeastLikes };
