const {
  ApiError, FieldValue,
  applyCors,
  getAdminFirestore,
  sendJson,
  verifySecureRequest,
} = require('./apiSecurity');

const USER_ID_PATTERN = /^\d{1,20}$/;
const { readXpStatistics } = require('../functions/src/xpStatsRead');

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

    const result = await readXpStatistics({
      db: getAdminFirestore(), FieldValue, uid: identity.uid, playerId: userId,
      error: (status, code) => new ApiError(status, code),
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
