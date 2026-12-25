const crypto = require('node:crypto');
const {
  ApiError,
  FieldValue,
  Timestamp,
  appCheckRequestHash,
  applyCors,
  enforceClientRateLimits,
  getAdminAppCheck,
  getAdminAuth,
  getAdminFirestore,
  getClientIp,
  sendJson,
  verifyPlayIntegrity,
} = require('../services/apiSecurity');

// Optional blanket verification in addition to per-action attestation.
const PLAY_INTEGRITY_ENABLED = process.env.PLAY_INTEGRITY_ALL_ACTIONS === '1';

function digest(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

module.exports = async function mintMobileAppCheckTokenHandler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(res, 405, { error: 'method_not_allowed' });
  }

  // The WebView cancels after 15s. Fail before that deadline without
  // issuing any token when verification or nonce reservation stalls.
  const deadline = Date.now() + 12000;
  async function withinDeadline(stage, operation) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new ApiError(503, 'TIMEOUT_' + stage);
    let timer;
    try {
      return await Promise.race([
        operation(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new ApiError(503, 'TIMEOUT_' + stage)), remaining);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  try {
    const authorization = String(req.headers.authorization || '');
    const tokenMatch = authorization.match(/^Bearer\s+(.+)$/i);
    if (!tokenMatch) return sendJson(res, 401, { error: 'auth_required' });
    const decoded = await withinDeadline('AUTH', () => getAdminAuth().verifyIdToken(tokenMatch[1], true));

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const { challenge, integrityToken, installationId } = body;
    if (typeof challenge !== 'string' || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(challenge)
      || (PLAY_INTEGRITY_ENABLED && (typeof integrityToken !== 'string' || integrityToken.length < 20 || integrityToken.length > 20_000))
      || typeof installationId !== 'string' || !/^[A-Za-z0-9_-]{8,200}$/.test(installationId)) {
      return sendJson(res, 400, { error: 'invalid_request' });
    }

    // These are public Firebase/Android application identifiers, not secrets.
    // Keep safe project-specific defaults so Vercel env omissions do not disable
    // Android App Check token minting for this registered app.
    const androidAppId = String(
      process.env.ANDROID_FIREBASE_APP_ID || '1:810938425668:android:c77397b67d2f0b44d6f711'
    ).trim();
    const packageName = String(
      process.env.PLAY_INTEGRITY_PACKAGE_NAME || 'az.gesbx.app'
    ).trim();
    if (!androidAppId.includes(':android:') || !packageName) {
      return sendJson(res, 503, { error: 'android_app_check_not_configured' });
    }

    if (PLAY_INTEGRITY_ENABLED) {
      await withinDeadline('INTEGRITY', () => verifyPlayIntegrity(
        integrityToken,
        packageName,
        appCheckRequestHash(decoded.uid, challenge, installationId),
      ));
    }
    const uidHash = digest(decoded.uid).slice(0, 32);
    const challengeHash = digest(challenge);
    const nonceRef = getAdminFirestore().doc(`app_check_nonces/${uidHash}_${challengeHash}`);
    const now = Date.now();
    // Keep installation, IP, and per-user throttles plus one-time nonce
    // protection in a single Firestore transaction instead of two serial
    // transactions on every App Check token request.
    await withinDeadline('FIRESTORE', () => enforceClientRateLimits(decoded.uid, installationId, getClientIp(req), 'mintMobileAppCheckToken', {
      max: 120,
      windowMs: 60 * 60 * 1000,
    }, {
      ref: nonceRef,
      conflictCode: 'NONCE_REUSED',
      data: {
        authUid: decoded.uid,
        challengeHash,
        expiresAt: Timestamp.fromMillis(now + 24 * 60 * 60 * 1000),
        createdAt: FieldValue.serverTimestamp(),
      },
    }));

    const created = await withinDeadline('APP_CHECK', () => getAdminAppCheck().createToken(androidAppId, { ttlMillis: 60 * 60 * 1000 }));
    return sendJson(res, 200, { token: created.token, expireTimeMillis: Date.now() + created.ttlMillis });
  } catch (error) {
    const authFailure = String(error?.code || '').startsWith('auth/');
    const status = error instanceof ApiError ? error.status : (authFailure ? 401 : 503);
    const responseCode = status === 429
      ? 'rate_limited'
      : status === 409
        ? 'nonce_reused'
        : status === 401
          ? 'auth_required'
          : status >= 500
            ? 'app_check_unavailable'
            : 'integrity_rejected';
    if (status >= 500) {
      console.error('[App Check token mint failed]', {
        code: String(error?.code || 'unknown'),
        message: error instanceof Error ? error.message : String(error),
      });
    }
    return sendJson(res, status, { error: responseCode });
  }
};
