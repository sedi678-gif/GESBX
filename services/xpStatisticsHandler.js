const {
  ApiError,
  applyCors,
  getAdminFirestore,
  sendJson,
  verifySecureRequest,
  FieldValue,
} = require('./apiSecurity');

const USER_ID_PATTERN = /^\d{1,20}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const BAKU_OFFSET_MS = 4 * 60 * 60 * 1000;
const PERIOD_DAYS = 30;

function bakuDayKey(timestampMs) {
  return new Date(timestampMs + BAKU_OFFSET_MS).toISOString().slice(0, 10);
}

function positiveXp(value) {
  return Math.max(0, Math.trunc(Number(value) || 0));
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

    const db = getAdminFirestore();
    const [playerSnap, userSnap] = await Promise.all([
      db.doc(`players/${userId}`).get(),
      db.doc(`users/${userId}`).get(),
    ]);
    if (!playerSnap.exists || !userSnap.exists) throw new ApiError(404, 'PROFILE_NOT_FOUND');
    if (playerSnap.data()?.firebaseUid !== identity.uid || userSnap.data()?.firebaseUid !== identity.uid) {
      throw new ApiError(403, 'PROFILE_OWNER_MISMATCH');
    }
    if (playerSnap.data()?.frozen === true || userSnap.data()?.frozen === true || userSnap.data()?.banned === true) {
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

    const [ledgerSnapshot, postRewardsSnapshot, dailySnapshots] = await Promise.all([
      db.collection('xp_ledger').where('playerId', '==', userId)
        .select('amount', 'type', 'source', 'createdAt').get(),
      db.collection('xp_post_rewards').where('userId', '==', userId)
        .select('amount', 'postId', 'createdAt').get(),
      Promise.all(trackedDayKeys.map((dayKey) => (
        db.doc(`xp_leaderboard_daily/${dayKey}/entries/${userId}`).get()
      ))),
    ]);

    const dailyTotals = new Map(trackedDayKeys.map((key) => [key, 0]));
    let lifetimeEarnedXp = 0;
    const addEarnedXp = (rawAmount, createdAt) => {
      const amount = positiveXp(rawAmount);
      if (amount <= 0) return;
      lifetimeEarnedXp += amount;
      const createdAtMs = createdAt && typeof createdAt.toMillis === 'function'
        ? createdAt.toMillis()
        : Number(createdAt) || 0;
      if (!createdAtMs) return;
      const key = bakuDayKey(createdAtMs);
      if (dailyTotals.has(key)) dailyTotals.set(key, dailyTotals.get(key) + amount);
    };

    // Post rewards are canonical records. Their matching ledger entries are
    // intentionally excluded below to avoid counting each post twice.
    const rewardedPostIds = new Set();
    for (const rewardDoc of postRewardsSnapshot.docs) {
      const reward = rewardDoc.data() || {};
      const postId = String(reward.postId || '');
      if (postId) rewardedPostIds.add(postId);
      addEarnedXp(reward.amount, reward.createdAt);
    }
    for (const ledgerDoc of ledgerSnapshot.docs) {
      const entry = ledgerDoc.data() || {};
      if (entry.type === 'post_create'
        || (entry.source && rewardedPostIds.has(String(entry.source)))) continue;
      addEarnedXp(entry.amount, entry.createdAt);
    }

    // The ledger is the source of truth. Keep an existing daily leaderboard
    // score as a legacy fallback, and repair missing/under-counted entries so
    // the profile tile and the history page display the same daily total.
    const dailyByKey = new Map();
    const repairBatch = db.batch();
    let repairCount = 0;
    const player = playerSnap.data() || {};
    const playerName = String(player.displayName || player.username || player.name || userId).slice(0, 64);
    dailySnapshots.forEach((snapshot, index) => {
      const dayKey = trackedDayKeys[index];
      const ledgerTotal = dailyTotals.get(dayKey) || 0;
      const storedScore = snapshot.exists ? positiveXp(snapshot.data()?.score) : 0;
      const total = Math.max(ledgerTotal, storedScore);
      dailyByKey.set(dayKey, total);
      if (ledgerTotal > storedScore) {
        repairBatch.set(snapshot.ref, {
          playerId: userId,
          name: playerName,
          score: ledgerTotal,
          dayKey,
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        repairCount += 1;
      }
    });
    if (repairCount > 0) await repairBatch.commit();

    const days = dayKeys.map((date) => ({
      date,
      xp: dailyByKey.get(date) || 0,
    }));
    const periodEarnedXp = days.reduce((sum, item) => sum + item.xp, 0);
    const monthEarnedXp = monthDayKeys.reduce(
      (sum, date) => sum + (dailyByKey.get(date) || 0),
      0,
    );

    return sendJson(res, 200, {
      playerId: userId,
      lifetimeEarnedXp,
      periodEarnedXp,
      monthEarnedXp,
      monthKey,
      periodDays: PERIOD_DAYS,
      days,
      calculatedAt: now,
    });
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
    const code = known.has(error.code) ? error.code : 'XP_STATISTICS_UNAVAILABLE';
    if (status >= 500) console.error('[XP statistics API] failed:', error.message);
    return sendJson(res, status, { error: code });
  }
};
