'use strict';
const { isXpEnabled, isVipBoostRate, BOOST_STANDARD_SECONDS_PER_100_XP, BOOST_VIP_SECONDS_PER_100_XP, roundXp } = require('./xpEngine');

function boostOptions(player, now = Date.now()) {
  const isVip = isVipBoostRate(player, now);
  const unit = isVip ? BOOST_VIP_SECONDS_PER_100_XP : BOOST_STANDARD_SECONDS_PER_100_XP;
  const seconds = isVip ? [15, 30, 45, 60, 120, 180, 240, 300] : [10, 20, 30, 60, 120, 180, 240, 300];
  return { isVip, xpModeEnabled: isXpEnabled(player), options: seconds.map(s => ({
    durationMs: s * 1000, cost: s / unit * 100, label: s < 60 ? s + ' saniyə' : s / 60 + ' dəqiqə'
  })) };
}
function boostQuote(player, durationMs, expectedCost, now = Date.now()) {
  if (!isXpEnabled(player)) return { error: 'XP_MODE_DISABLED' };
  if (!Number.isSafeInteger(durationMs) || durationMs < 10000 || durationMs > 15 * 60000) return { error: 'BOOST_DURATION_INVALID' };
  const unit = (isVipBoostRate(player, now) ? BOOST_VIP_SECONDS_PER_100_XP : BOOST_STANDARD_SECONDS_PER_100_XP) * 1000;
  if (durationMs % unit) return { error: 'BOOST_DURATION_INVALID' };
  const cost = durationMs / unit * 100;
  if (expectedCost !== undefined && expectedCost !== cost) return { error: 'BOOST_PRICE_CHANGED' };
  const balance = Math.max(0, roundXp(player?.xp));
  if (balance < cost) return { error: 'INSUFFICIENT_XP' };
  return { cost, xpRemaining: roundXp(balance - cost) };
}
function replayBoost(entry, playerId, durationMs, expectedCost, postId) {
  return entry?.type === 'discover_boost_purchase' && String(entry.playerId) === String(playerId)
    && entry.result?.postId === postId && entry.result?.durationMs === durationMs && (expectedCost === undefined || entry.result.cost === expectedCost)
    ? entry.result : null;
}
function boostDocumentId(userId, postId) { return 'video_' + userId + '_' + postId; }
function boostExpiry(existingUntil, durationMs, now = Date.now()) {
  return Math.max(now, Number.isFinite(existingUntil) ? existingUntil : 0) + durationMs;
}
function boostVideoError(post, playerId, until) {
  if (!post || String(post.userId) !== String(playerId) || post.moderationStatus !== 'approved'
    || post.mediaType !== 'video' || typeof post.mediaUrl !== 'string' || !post.mediaUrl
    || !Number.isFinite(Number(post.createdAt))) return 'BOOST_VIDEO_INVALID';
  if (!Number.isFinite(Number(post.expiresAt)) || Number(post.expiresAt) <= until) return 'BOOST_VIDEO_EXPIRES';
  return null;
}
module.exports = { boostOptions, boostQuote, replayBoost, boostExpiry, boostVideoError, boostDocumentId };
