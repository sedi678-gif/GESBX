const { z } = require('zod');
const {
  db,
  secureCallable,
  requireOwnedPlayer,
} = require('./security');

const schema = z.object({
  userId: z.string().regex(/^\d{1,20}$/),
}).strict();

const DAY_MS = 24 * 60 * 60 * 1000;
const BAKU_OFFSET_MS = 4 * 60 * 60 * 1000;
const PERIOD_DAYS = 30;

function bakuDayKey(timestampMs) {
  return new Date(timestampMs + BAKU_OFFSET_MS).toISOString().slice(0, 10);
}

function timestampMillis(value) {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
}

/**
 * XP statistics are calculated from server-owned records.
 * Post rewards are read from xp_post_rewards (the canonical post-award
 * record), while all other earned XP comes from xp_ledger. Post ledger
 * entries are excluded to prevent counting the same post reward twice.
 */
async function getXpStatistics({ uid, payload }) {
  const owned = await requireOwnedPlayer(uid, payload.userId);
  const now = Date.now();
  const todayKey = bakuDayKey(now);
  const monthKey = todayKey.slice(0, 7);
  const dayKeys = Array.from({ length: PERIOD_DAYS }, (_, index) => (
    new Date(Date.parse(`${todayKey}T00:00:00.000Z`) - (PERIOD_DAYS - 1 - index) * DAY_MS)
      .toISOString()
      .slice(0, 10)
  ));
  const dayTotals = new Map(dayKeys.map((key) => [key, 0]));

  const [ledgerSnapshot, postRewardsSnapshot] = await Promise.all([
    db.collection('xp_ledger')
      .where('playerId', '==', owned.playerId)
      .select('amount', 'createdAt', 'type', 'source')
      .get(),
    db.collection('xp_post_rewards')
      .where('userId', '==', owned.playerId)
      .select('amount', 'createdAt', 'postId')
      .get(),
  ]);

  let lifetimeEarnedXp = 0;
  let monthEarnedXp = 0;
  const addEarnedXp = (rawAmount, createdAt) => {
    const amount = Math.max(0, Math.round((Number(rawAmount) || 0) * 10) / 10);
    if (amount <= 0) return;
    lifetimeEarnedXp += amount;
    const createdAtMs = timestampMillis(createdAt);
    if (!createdAtMs) return;
    const key = bakuDayKey(createdAtMs);
    if (dayTotals.has(key)) dayTotals.set(key, dayTotals.get(key) + amount);
    if (key.startsWith(monthKey)) monthEarnedXp += amount;
  };

  // Post rewards are counted from their own reward records so they remain
  // visible even if an older/missing XP-ledger entry exists.
  const rewardedPostIds = new Set();
  for (const rewardDoc of postRewardsSnapshot.docs) {
    const reward = rewardDoc.data() || {};
    const postId = String(reward.postId || rewardDoc.id || '');
    if (postId) rewardedPostIds.add(postId);
    addEarnedXp(reward.amount, reward.createdAt);
  }

  const legacyPostLedgerEntries = [];
  for (const ledgerDoc of ledgerSnapshot.docs) {
    const entry = ledgerDoc.data() || {};
    if (entry.type === 'post_create') {
      legacyPostLedgerEntries.push(entry);
      continue;
    }
    if (entry.source && rewardedPostIds.has(String(entry.source))) continue;
    addEarnedXp(entry.amount, entry.createdAt);
  }
  for (const entry of legacyPostLedgerEntries) {
    if (entry.source && rewardedPostIds.has(String(entry.source))) continue;
    addEarnedXp(entry.amount, entry.createdAt);
  }

  const days = dayKeys.map((date) => ({
    date,
    xp: dayTotals.get(date) || 0,
  }));
  const periodEarnedXp = days.reduce((sum, item) => sum + item.xp, 0);

  return {
    playerId: owned.playerId,
    lifetimeEarnedXp,
    periodEarnedXp,
    monthEarnedXp,
    monthKey,
    periodDays: PERIOD_DAYS,
    days,
    calculatedAt: now,
  };
}

exports.getXpStatistics = secureCallable(
  'getXpStatistics',
  schema,
  getXpStatistics,
  { max: 10, windowMs: 60_000 },
);
