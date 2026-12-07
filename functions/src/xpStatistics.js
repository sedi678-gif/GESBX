const { z } = require('zod');
const {
  db,
  secureCallable,
  requireOwnedPlayer,
} = require('./security');

const schema = z.object({
  userId: z.string().regex(/^\\d{1,20}$/),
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
 * XP history is calculated on Firebase from the server-owned XP ledger.
 * Positive ledger entries count as XP earned; negative entries are XP spent
 * and are deliberately excluded from the earned-XP totals.
 */
async function getXpStatistics({ uid, payload }) {
  const owned = await requireOwnedPlayer(uid, payload.userId);
  const now = Date.now();
  const todayKey = bakuDayKey(now);
  const todayStartUtc = Date.parse(`${todayKey}T00:00:00.000Z`) - BAKU_OFFSET_MS;
  const dayKeys = Array.from({ length: PERIOD_DAYS }, (_, index) => (
    bakuDayKey(todayStartUtc - (PERIOD_DAYS - 1 - index) * DAY_MS)
  ));
  const dayTotals = new Map(dayKeys.map((key) => [key, 0]));

  // Only the fields needed for the calculation are read from the ledger.
  const ledgerSnapshot = await db.collection('xp_ledger')
    .where('playerId', '==', owned.playerId)
    .select('amount', 'createdAt')
    .get();

  let lifetimeEarnedXp = 0;
  for (const ledgerDoc of ledgerSnapshot.docs) {
    const entry = ledgerDoc.data() || {};
    const amount = Math.trunc(Number(entry.amount) || 0);
    if (amount <= 0) continue;

    lifetimeEarnedXp += amount;
    const createdAt = timestampMillis(entry.createdAt);
    if (!createdAt) continue;
    const key = bakuDayKey(createdAt);
    if (dayTotals.has(key)) dayTotals.set(key, dayTotals.get(key) + amount);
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
