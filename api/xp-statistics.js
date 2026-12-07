const {
  ApiError,
  applyCors,
  getAdminFirestore,
  sendJson,
  verifySecureRequest,
} = require('../services/apiSecurity');

const USER_ID_PATTERN = /^\\d{1,20}$/;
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
    const dayKeys = Array.from({ length: PERIOD_DAYS }, (_, index) => (
      new Date(Date.parse(`${todayKey}T00:00:00.000Z`) - (PERIOD_DAYS - 1 - index) * DAY_MS)
        .toISOString()
        .slice(0, 10)
    ));

    // The profile XP tile itself is driven by these daily leaderboard entries.
    // Read the same source for each day so the history always matches the tile.
    const dailySnapshots = await Promise.all(dayKeys.map((dayKey) => (
      db.doc(`xp_leaderboard_daily/${dayKey}/entries/${userId}`).get()
    )));
    const days = dailySnapshots.map((snapshot, index) => ({
      date: dayKeys[index],
      xp: snapshot.exists ? positiveXp(snapshot.data()?.score) : 0,
    }));
    const periodEarnedXp = days.reduce((sum, item) => sum + item.xp, 0);

    const [ledgerSnapshot, postRewardsSnapshot] = await Promise.all([
      db.collection('xp_ledger').where('playerId', '==', userId)
        .select('amount', 'type', 'source').get(),
      db.collection('xp_post_rewards').where('userId', '==', userId)
        .select('amount', 'postId').get(),
    ]);

    let lifetimeEarnedXp = 0;
    const rewardedPostIds = new Set();
    for (const rewardDoc of postRewardsSnapshot.docs) {
      const reward = rewardDoc.data() || {};
      const postId = String(reward.postId || '');
      if (postId) rewardedPostIds.add(postId);
      lifetimeEarnedXp += positiveXp(reward.amount);
    }
    for (const ledgerDoc of ledgerSnapshot.docs) {
      const entry = ledgerDoc.data() || {};
      if (entry.type === 'post_create'
        || (entry.source && rewardedPostIds.has(String(entry.source)))) continue;
      lifetimeEarnedXp += positiveXp(entry.amount);
    }

    return sendJson(res, 200, {
      playerId: userId,
      lifetimeEarnedXp,
      periodEarnedXp,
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
