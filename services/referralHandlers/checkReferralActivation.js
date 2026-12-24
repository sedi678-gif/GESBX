const crypto = require('node:crypto');
const {
  ApiError,
  FieldValue,
  applyCors,
  getAdminFirestore,
  sendJson,
  verifySecureRequest,
} = require('../apiSecurity');

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const { writeXpLedgerTx, isXpEnabled, getLifetimeEarnedXpTx, REFERRAL_XP_THRESHOLD, REFERRAL_REWARD_XP } = require('../../functions/src/xpEngine');
const storedXp = (player) => {
  const xp = Number(player?.xp);
  return Number.isFinite(xp) && xp >= 0 ? Math.round(xp * 10) / 10 : 0;
};

module.exports = async function checkReferralActivationHandler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  }

  try {
    const payload = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body
      : {};
    const identity = await verifySecureRequest(req, 'checkReferralActivation', payload, {
      requireIdempotency: true,
      uidLimit: { max: 10, windowMs: 60_000 },
    });
    const referralId = String(payload.referralId || '').trim();
    if (!/^[A-Za-z0-9_-]{12,100}$/.test(referralId) || Object.keys(payload).length !== 1) {
      throw new ApiError(400, 'INVALID_REQUEST');
    }

    const db = getAdminFirestore();
    const operationId = req.get('Idempotency-Key') || req.headers['idempotency-key'];
    const operationRef = db.doc('operation_ledger/' + sha256(identity.uid + ':' + operationId).slice(0, 48));
    const referralRef = db.doc('referrals/' + referralId);
    const result = await db.runTransaction(async (tx) => {
      const operationSnap = await tx.get(operationRef);
      if (operationSnap.exists) return operationSnap.data().result;

      const referralSnap = await tx.get(referralRef);
      if (!referralSnap.exists) throw new ApiError(404, 'REFERRAL_NOT_FOUND');
      const referral = referralSnap.data() || {};
      if (referral.inviterUid !== identity.uid) throw new ApiError(403, 'REFERRAL_NOT_OWNED');
      if (referral.status === 'active') {
        return { referralId, status: 'active', alreadyActive: true };
      }
      if (referral.riskFlags?.includes('shared_installation')) throw new ApiError(409, 'REFERRAL_REJECTED');
      if (referral.status === 'rejected') throw new ApiError(409, 'REFERRAL_REJECTED');

      const referredPlayerRef = db.doc('players/' + referral.referredPlayerId);
      const inviterPlayerRef = db.doc('players/' + referral.inviterPlayerId);
      const inviterUserRef = db.doc('users/' + referral.inviterPlayerId);
      const [referredPlayerSnap, inviterPlayerSnap, inviterUserSnap] = await Promise.all([
        tx.get(referredPlayerRef),
        tx.get(inviterPlayerRef),
        tx.get(inviterUserRef),
      ]);
      if (!referredPlayerSnap.exists) throw new ApiError(404, 'REFERRAL_RECRUITED_PROFILE_MISSING');
      const referredPlayer = referredPlayerSnap.data() || {};
      const needsLifetimeBackfill = referredPlayer.xpLifetimeVersion !== 1 || !Number.isFinite(Number(referredPlayer.lifetimeXpEarned));
      const referredXp = await getLifetimeEarnedXpTx({
        tx, db, playerId: referral.referredPlayerId, player: referredPlayer,
      });
      const threshold = REFERRAL_XP_THRESHOLD;
      if (referredXp < threshold) {
        if (needsLifetimeBackfill) tx.set(referredPlayerRef, {
          lifetimeXpEarned: referredXp, xpLifetimeVersion: 1, lifetimeXpBackfilledAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        const response = {
          referralId, status: 'pending', xpThreshold: threshold, currentXp: referredXp,
          progressPercent: Math.round((referredXp / threshold) * 100), notActive: true,
        };
        tx.create(operationRef, {
          authUid: identity.uid, operationId, action: 'checkReferralActivation',
          result: response, createdAt: FieldValue.serverTimestamp(),
        });
        return response;
      }
      if (!inviterPlayerSnap.exists || !inviterUserSnap.exists) throw new ApiError(404, 'REFERRAL_INVITER_PROFILE_MISSING');

      const deterministicId = 'referral_activate_' + referralId;
      const xpLedgerRef = db.doc('xp_ledger/' + sha256(referral.inviterUid + ':' + deterministicId).slice(0, 48));
      const notificationId = sha256('referral_reward:' + referralId).slice(0, 40);
      const notificationRef = db.doc(`user_notifications/${referral.inviterPlayerId}/items/${notificationId}`);
      const [previousXpSnap, notificationSnap] = await Promise.all([
        tx.get(xpLedgerRef), tx.get(notificationRef),
      ]);
      if (previousXpSnap.exists) {
        if (needsLifetimeBackfill) tx.set(referredPlayerRef, { lifetimeXpEarned: referredXp, xpLifetimeVersion: 1, lifetimeXpBackfilledAt: FieldValue.serverTimestamp() }, { merge: true });
        return { referralId, status: 'active', alreadyActive: true, duplicate: true };
      }
      if (needsLifetimeBackfill) tx.set(referredPlayerRef, { lifetimeXpEarned: referredXp, xpLifetimeVersion: 1, lifetimeXpBackfilledAt: FieldValue.serverTimestamp() }, { merge: true });

      const inviterPlayer = inviterPlayerSnap.data() || {};
      const inviterUser = inviterUserSnap.data() || {};
      const inviterXpEnabled = isXpEnabled(inviterPlayer)
        && inviterPlayer.banned !== true && inviterPlayer.frozen !== true
        && inviterUser.firebaseUid === referral.inviterUid
        && inviterUser.banned !== true && inviterUser.frozen !== true;
      const rewardXp = inviterXpEnabled ? REFERRAL_REWARD_XP : 0;
      const nextXp = storedXp(inviterPlayer) + rewardXp;
      const now = Date.now();
      const response = {
        referralId,
        status: inviterXpEnabled ? 'active' : 'pending',
        rewardXp,
        xpAfter: nextXp,
        thresholdReached: true,
        rewardPending: !inviterXpEnabled,
        activatedAt: inviterXpEnabled ? now : null,
      };
      if (rewardXp > 0) {
        tx.update(inviterPlayerRef, { updatedAt: now });
        writeXpLedgerTx({
          tx, db, FieldValue, ref: xpLedgerRef,
          input: {
            uid: referral.inviterUid,
            playerId: referral.inviterPlayerId,
            name: String(inviterPlayer.displayName || inviterPlayer.username || inviterPlayer.name || referral.inviterPlayerId),
            allianceId: inviterPlayer.allianceId || '',
            allianceName: inviterPlayer.allianceName || '',
            operationId: deterministicId,
            type: 'referral_reward',
            amount: rewardXp,
            xpAfter: nextXp,
            source: referralId,
            result: response,
          },
          now,
        });
      }
      if (rewardXp > 0 && !notificationSnap.exists) {
        tx.create(notificationRef, {
          type: 'referral_reward',
          title: '1 000 XP qazandın!',
          body: 'Dəvət etdiyin istifadəçi 8 000 XP həddinə çatdı. 1 000 XP balansına əlavə edildi.',
          senderId: 'system',
          senderName: 'GESBX',
          referralId,
          referredPlayerId: referral.referredPlayerId,
          rewardXp: REFERRAL_REWARD_XP,
          route: '/profile/xp',
          eventId: `referral_reward_${referralId}`,
          createdAt: FieldValue.serverTimestamp(),
          read: false,
        });
      }
      tx.update(referralRef, {
        status: response.status,
        thresholdReachedAt: now,
        activatedAt: response.activatedAt,
        activatedByUid: identity.uid,
        rewardXp,
        rewardPending: !inviterXpEnabled,
      });
      tx.create(operationRef, {
        authUid: identity.uid,
        operationId,
        action: 'checkReferralActivation',
        result: response,
        createdAt: FieldValue.serverTimestamp(),
      });
      return response;
    });

    return sendJson(res, 200, result);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const knownCodes = new Set([
      'AUTH_HEADERS_REQUIRED', 'AUTH_TOKEN_INVALID', 'APP_CHECK_INVALID',
      'APP_CHECK_PROJECT_MISMATCH', 'AUTH_OR_APP_CHECK_REQUIRED',
      'FIREBASE_SERVICE_ACCOUNT_MISSING', 'FIREBASE_SERVICE_ACCOUNT_INVALID',
      'FIREBASE_SERVICE_ACCOUNT_PROJECT_MISMATCH', 'FIREBASE_AUTH_VERIFIER_UNAVAILABLE',
      'RATE_LIMITED', 'SECURITY_CONFIGURATION_MISSING', 'INVALID_REQUEST',
      'REFERRAL_NOT_FOUND', 'REFERRAL_NOT_OWNED', 'REFERRAL_REJECTED',
      'REFERRAL_RECRUITED_PROFILE_MISSING', 'REFERRAL_INVITER_PROFILE_MISSING',
    ]);
    const code = knownCodes.has(error.code) ? error.code : 'REFERRAL_ACTIVATION_UNAVAILABLE';
    if (status >= 500) console.error('check-referral-activation failed:', error.message);
    return sendJson(res, status, { error: code });
  }
};
