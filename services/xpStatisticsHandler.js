const { AggregateField } = require('firebase-admin/firestore');

const {
  ApiError,
  applyCors,
  getAdminFirestore,
  sendJson,
  verifySecureRequest,
} = require('./apiSecurity');

const USER_ID_PATTERN = /^\d{1,20}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const BAKU_OFFSET_MS = 4 * 60 * 60 * 1000;
const PERIOD_DAYS = 30;
// XP history is requested repeatedly while navigating profile panels. A brief
// per-warm-instance cache avoids re-reading 30 daily documents on every open.
const statisticsCache = new Map();
const STATISTICS_CACHE_TTL_MS = 5_000;

function bakuDayKey(timestampMs) {
  return new Date(timestampMs + BAKU_OFFSET_MS).toISOString().slice(0, 10);
}

function positiveXp(value) {
  return Math.max(0, Math.round((Number(value) || 0) * 10) / 10);
}

module.exports = async function xpStatisticsHandler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  }

  try {
    const payload = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body
      : {};
    const identity = await verifySecureRequest(req, 'getXpStatistics', payload, {
      uidLimit: { max: 20, windowMs: 60_000 },
    });
    const userId = String(payload.userId || '').trim();
    if (!USER_ID_PATTERN.test(userId) || Object.keys(payload).length !== 1) {
      throw new ApiError(400, 'INVALID_REQUEST');
    }

    const cacheKey = identity.uid + ':' + userId;
    const cached = statisticsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return sendJson(res, 200, cached.value);
    }
    if (cached) statisticsCache.delete(cacheKey);

    const db = getAdminFirestore();
    const [playerSnap, userSnap] = await Promise.all([
      db.doc(`players/${userId}`).get(),
      db.doc(`users/${userId}`).get(),
    ]);
    if (!playerSnap.exists || !userSnap.exists) throw new ApiError(404, 'PROFILE_NOT_FOUND');
    if (playerSnap.data()?.firebaseUid !== identity.uid || userSnap.data()?.firebaseUid !== identity.uid) {
      throw new ApiError(403, 'PROFILE_OWNER_MISMATCH');
    }
    if (playerSnap.data()?.frozen === true || playerSnap.data()?.banned === true || userSnap.data()?.frozen === true || userSnap.data()?.banned === true) {
      throw new ApiError(403, 'PROFILE_UNAVAILABLE');
    }

    const now = Date.now();
    const todayKey = bakuDayKey(now);
    const monthKey = todayKey.slice(0, 7);
    const dayKeys = Array.from({ length: PERIOD_DAYS }, (_, index) => (
      new Date(Date.parse(`${todayKey}T00:00:00.000Z`) - (PERIOD_DAYS - 1 - index) * DAY_MS)
        .toISOString()
        .slice(0, 10)
    ));
    const monthDayKeys = Array.from(
      { length: Number(todayKey.slice(8, 10)) },
      (_, index) => `${monthKey}-${String(index + 1).padStart(2, '0')}`,
    );
    // The rolling 30-day window already contains every current-month day
    // except the 1st when today is the 31st. Read only that extra day.
    const trackedDayKeys = Array.from(new Set([...dayKeys, monthDayKeys[0]]));

    // Use Firestore aggregation for lifetime totals instead of downloading the
    // user's entire XP ledger on every profile visit. The daily leaderboard
    // documents already hold the per-day totals needed for the visible chart.
    const [ledgerAggregate, postLedgerAggregate, postRewardsAggregate, dailySnapshots] = await Promise.all([
      db.collection('xp_ledger')
        .where('playerId', '==', userId)
        .where('amount', '>', 0)
        .aggregate({ total: AggregateField.sum('amount') })
        .get(),
      db.collection('xp_ledger')
        .where('playerId', '==', userId)
        .where('type', '==', 'post_create')
        .aggregate({ total: AggregateField.sum('amount') })
        .get(),
      db.collection('xp_post_rewards')
        .where('userId', '==', userId)
        .where('amount', '>', 0)
        .aggregate({ total: AggregateField.sum('amount') })
        .get(),
      Promise.all(trackedDayKeys.map((dayKey) => (
        db.doc(`xp_leaderboard_daily/${dayKey}/entries/${userId}`).get()
      ))),
    ]);

    const totalLedgerXp = positiveXp(ledgerAggregate.data()?.total);
    const postLedgerXp = positiveXp(postLedgerAggregate.data()?.total);
    const postRewardXp = positiveXp(postRewardsAggregate.data()?.total);
    const nonPostLedgerXp = Math.max(0, totalLedgerXp - postLedgerXp);
    const lifetimeEarnedXp = nonPostLedgerXp + Math.max(postLedgerXp, postRewardXp);

    // Daily leaderboard entries are maintained transactionally alongside XP
    // ledger writes. Read only the 30 visible days instead of scanning history.
    const dailyByKey = new Map();
    dailySnapshots.forEach((snapshot, index) => {
      const dayKey = trackedDayKeys[index];
      const dailyData = snapshot.exists ? snapshot.data() || {} : {};
      const storedScore = snapshot.exists ? positiveXp(dailyData.earnedXp ?? dailyData.score) : 0;
      const total = storedScore;
      dailyByKey.set(dayKey, total);
    });

    const days = dayKeys.map((date) => ({
      date,
      xp: dailyByKey.get(date) || 0,
    }));
    const periodEarnedXp = days.reduce((sum, item) => sum + item.xp, 0);
    const monthEarnedXp = monthDayKeys.reduce(
      (sum, date) => sum + (dailyByKey.get(date) || 0),
      0,
    );

    const result = {
      playerId: userId,
      lifetimeEarnedXp,
      periodEarnedXp,
      monthEarnedXp,
      monthKey,
      periodDays: PERIOD_DAYS,
      days,
      calculatedAt: now,
    };
    if (statisticsCache.size > 1000) {
      const currentTime = Date.now();
      for (const [key, entry] of statisticsCache) {
        if (entry.expiresAt <= currentTime) statisticsCache.delete(key);
      }
    }
    statisticsCache.set(cacheKey, {
      value: result,
      expiresAt: Date.now() + STATISTICS_CACHE_TTL_MS,
    });
    return sendJson(res, 200, result);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const known = new Set([
      'AUTH_HEADERS_REQUIRED', 'AUTH_TOKEN_INVALID', 'APP_CHECK_INVALID',
      'APP_CHECK_PROJECT_MISMATCH', 'AUTH_OR_APP_CHECK_REQUIRED',
      'FIREBASE_SERVICE_ACCOUNT_MISSING', 'FIREBASE_SERVICE_ACCOUNT_INVALID',
      'FIREBASE_SERVICE_ACCOUNT_PROJECT_MISMATCH', 'FIREBASE_AUTH_VERIFIER_UNAVAILABLE',
      'PLAY_INTEGRITY_REQUIRED', 'PLAY_INTEGRITY_NOT_CONFIGURED',
      'PLAY_INTEGRITY_REJECTED', 'PLAY_INTEGRITY_UNAVAILABLE', 'RATE_LIMITED',
      'SECURITY_CONFIGURATION_MISSING', 'INVALID_REQUEST', 'PROFILE_NOT_FOUND',
      'PROFILE_OWNER_MISMATCH', 'PROFILE_UNAVAILABLE',
    ]);
    const rawCode = String(error.code || '').toLowerCase();
    const code = known.has(error.code)
      ? error.code
      : (rawCode.includes('resource-exhausted') || rawCode === '8'
        ? 'FIRESTORE_QUOTA_EXCEEDED'
        : 'XP_STATISTICS_UNAVAILABLE');
    if (status >= 500) console.error('[XP statistics API] failed:', error.message);
    return sendJson(res, status, { error: code });
  }
};
