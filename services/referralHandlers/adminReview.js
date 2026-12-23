'use strict';

const crypto = require('node:crypto');
const {
  ApiError, FieldValue, applyCors, getAdminFirestore, sendJson, verifySecureRequest,
} = require('../apiSecurity');
const {
  getLifetimeEarnedXpTx, REFERRAL_XP_THRESHOLD, REFERRAL_REWARD_XP,
  isXpEnabled, writeXpLedgerTx,
} = require('../../functions/src/xpEngine');
const { settlePendingReferralsForPlayer } = require('../xpReferralAutomation');

const ADMIN_PROFILE_ID = '98';
const REFERRAL_ID = /^[A-Za-z0-9_-]{12,100}$/;
const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const operationDocId = (uid, operationId) => sha256(String(uid) + ':' + String(operationId)).slice(0, 48);
const storedXp = (player) => {
  const value = Number(player?.xp);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 10) / 10 : 0;
};

async function assertSuperAdmin(db, uid) {
  const adminSnap = await db.doc('users/' + ADMIN_PROFILE_ID).get();
  const admin = adminSnap.data() || {};
  if (!adminSnap.exists || admin.firebaseUid !== uid || admin.role !== 'super_admin' || admin.isAdmin !== true) {
    throw new ApiError(403, 'ADMIN_REVIEW_FORBIDDEN');
  }
}

async function listPendingReviewsCore(req, res) {
  const payload = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  if (Object.keys(payload).length !== 1 || payload.kind !== 'referrals') throw new ApiError(400, 'INVALID_REQUEST');
  const identity = await verifySecureRequest(req, 'listPendingReviews', payload, {
    uidLimit: { max: 10, windowMs: 60_000 },
  });
  const db = getAdminFirestore();
  await assertSuperAdmin(db, identity.uid);
  const snapshot = await db.collection('referrals')
    .where('status', '==', 'pending_review')
    .orderBy('createdAtMillis', 'desc')
    .limit(100)
    .get();
  return sendJson(res, 200, snapshot.docs.map((doc) => {
    const item = doc.data() || {};
    return {
      id: doc.id,
      referralId: doc.id,
      inviterPlayerId: item.inviterPlayerId,
      referredPlayerId: item.referredPlayerId,
      status: item.status,
      rewardXp: item.rewardXp,
      riskFlags: Array.isArray(item.riskFlags) ? item.riskFlags : [],
      createdAtMillis: item.createdAtMillis,
      eligibleAt: item.eligibleAt,
    };
  }));
}

async function reviewReferralCore(req, res) {
  const payload = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
  const allowed = new Set(['referralId', 'decision', 'note']);
  if (Object.keys(payload).some((key) => !allowed.has(key))
    || !REFERRAL_ID.test(String(payload.referralId || ''))
    || !['approve', 'reject'].includes(payload.decision)
    || (payload.note !== undefined && (typeof payload.note !== 'string' || payload.note.length > 500))) {
    throw new ApiError(400, 'INVALID_REQUEST');
  }
  const identity = await verifySecureRequest(req, 'reviewReferral', payload, {
    requireIdempotency: true, uidLimit: { max: 30, windowMs: 60_000 },
  });
  const db = getAdminFirestore();
  await assertSuperAdmin(db, identity.uid);

  const referralRef = db.doc('referrals/' + payload.referralId);
  const operationRef = db.doc('operation_ledger/' + operationDocId(identity.uid, identity.operationId));
  const now = Date.now();
  let inviterPlayerId = '';
  const result = await db.runTransaction(async (tx) => {
    const operationSnap = await tx.get(operationRef);
    if (operationSnap.exists) return operationSnap.data()?.result || {};
    const referralSnap = await tx.get(referralRef);
    if (!referralSnap.exists) throw new ApiError(404, 'REFERRAL_NOT_FOUND');
    const referral = referralSnap.data() || {};
    if (referral.status !== 'pending_review') throw new ApiError(409, 'REFERRAL_ALREADY_REVIEWED');
    if (payload.decision === 'approve' && now < Number(referral.eligibleAt)) {
      throw new ApiError(409, 'REFERRAL_WAITING_PERIOD');
    }

    let resultValue;
    let inviter = null;
    let notificationRef = null;
    let notificationSnap = null;
    if (payload.decision === 'approve') {
      const inviterRef = db.doc('players/' + referral.inviterPlayerId);
      const inviterUserRef = db.doc('users/' + referral.inviterPlayerId);
      const referredRef = db.doc('players/' + referral.referredPlayerId);
      const [inviterSnap, inviterUserSnap, referredSnap] = await Promise.all([
        tx.get(inviterRef), tx.get(inviterUserRef), tx.get(referredRef),
      ]);
      if (!inviterSnap.exists || !inviterUserSnap.exists
        || inviterSnap.data()?.firebaseUid !== referral.inviterUid
        || inviterUserSnap.data()?.firebaseUid !== referral.inviterUid) {
        throw new ApiError(409, 'REFERRAL_INVITER_INVALID');
      }
      if (!referredSnap.exists) throw new ApiError(409, 'REFERRAL_INVITEE_MISSING');
      inviter = inviterSnap.data() || {};
      inviterPlayerId = String(referral.inviterPlayerId);
      const referred = referredSnap.data() || {};
      const needsLifetimeBackfill = referred.xpLifetimeVersion !== 1
        || !Number.isFinite(Number(referred.lifetimeXpEarned));
      const referredXp = await getLifetimeEarnedXpTx({
        tx, db, playerId: String(referral.referredPlayerId), player: referred,
      });
      const deterministicId = 'referral_' + payload.referralId;
      const xpLedgerRef = db.doc('xp_ledger/' + operationDocId(referral.inviterUid, deterministicId));
      const notificationId = sha256('referral_reward:' + payload.referralId).slice(0, 40);
      notificationRef = db.doc('user_notifications/' + referral.inviterPlayerId + '/items/' + notificationId);
      const [previousXp, notificationSnapshot] = await Promise.all([
        tx.get(xpLedgerRef), tx.get(notificationRef),
      ]);
      notificationSnap = notificationSnapshot;
      if (needsLifetimeBackfill) {
        tx.set(db.doc('players/' + referral.referredPlayerId), {
          lifetimeXpEarned: referredXp,
          xpLifetimeVersion: 1, lifetimeXpBackfilledAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      if (referredXp < REFERRAL_XP_THRESHOLD || !isXpEnabled(inviter)
        || inviter.banned === true || inviter.frozen === true
        || inviterUserSnap.data()?.banned === true || inviterUserSnap.data()?.frozen === true) {
        resultValue = {
          referralId: referralRef.id, status: 'pending', rewardXp: 0,
          currentXp: referredXp, xpThreshold: REFERRAL_XP_THRESHOLD,
          rewardPending: true, approved: true,
        };
      } else if (!previousXp.exists) {
        const nextXp = storedXp(inviter) + REFERRAL_REWARD_XP;
        resultValue = { referralId: referralRef.id, status: 'active', rewardXp: REFERRAL_REWARD_XP };
        tx.update(inviterRef, { updatedAt: now });
        writeXpLedgerTx({
          tx, db, FieldValue, ref: xpLedgerRef,
          input: {
            uid: referral.inviterUid,
            playerId: String(referral.inviterPlayerId),
            name: inviter.displayName || inviter.username || inviter.name || String(referral.inviterPlayerId),
            allianceId: inviter.allianceId || '',
            allianceName: inviter.allianceName || '',
            operationId: deterministicId,
            type: 'referral_reward',
            amount: REFERRAL_REWARD_XP,
            xpAfter: nextXp,
            source: payload.referralId,
            result: resultValue,
          },
          now,
        });
      } else {
        resultValue = { referralId: referralRef.id, status: 'active', rewardXp: 0, duplicate: true };
      }
    } else {
      resultValue = { referralId: referralRef.id, status: 'rejected', rewardXp: 0 };
    }

    if (resultValue.status === 'active' && notificationRef && !notificationSnap?.exists) {
      tx.create(notificationRef, {
        type: 'referral_reward',
        title: '1 000 XP qazandın!',
        body: 'Dəvət etdiyin istifadəçi 8 000 XP həddinə çatdı. 1 000 XP balansına əlavə edildi.',
        senderId: 'system',
        senderName: 'GESBX',
        referralId: payload.referralId,
        referredPlayerId: referral.referredPlayerId,
        rewardXp: REFERRAL_REWARD_XP,
        route: '/profile/xp',
        eventId: 'referral_reward_' + payload.referralId,
        createdAt: FieldValue.serverTimestamp(),
        read: false,
      });
    }
    tx.update(referralRef, {
      status: resultValue.status,
      reviewedAt: now,
      reviewerUid: identity.uid,
      reviewNote: String(payload.note || '').trim(),
      rewardGrantedAt: resultValue.status === 'active' ? now : null,
      rewardXp: resultValue.status === 'active' ? REFERRAL_REWARD_XP : 0,
      rewardPending: resultValue.status === 'pending' && resultValue.approved === true,
    });
    tx.create(operationRef, {
      authUid: identity.uid, operationId: identity.operationId,
      action: 'reviewReferral', result: resultValue,
      createdAt: FieldValue.serverTimestamp(),
    });
    return resultValue;
  });

  if (result.status === 'active' && inviter?.hasAppliedReferral === true && inviterPlayerId) {
    await settlePendingReferralsForPlayer(db, inviterPlayerId, { referred: true }).catch((error) => {
      console.error('[XP referral automation] admin approval chain failed:', error?.message || error);
    });
  }
  return sendJson(res, 200, result);
}

async function runAdminReferralHandler(req, res, handler) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  }
  try {
    return await handler(req, res);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const known = new Set([
      'AUTH_HEADERS_REQUIRED', 'AUTH_TOKEN_INVALID', 'APP_CHECK_INVALID',
      'AUTH_OR_APP_CHECK_REQUIRED', 'RATE_LIMITED', 'SECURITY_CONFIGURATION_MISSING',
      'INVALID_REQUEST', 'ADMIN_REVIEW_FORBIDDEN', 'REFERRAL_NOT_FOUND',
      'REFERRAL_ALREADY_REVIEWED', 'REFERRAL_WAITING_PERIOD', 'REFERRAL_INVITER_INVALID',
      'REFERRAL_INVITEE_MISSING',
    ]);
    const code = known.has(error?.code) ? error.code : 'REFERRAL_REVIEW_FAILED';
    if (status >= 500) console.error('[Vercel referral admin] request failed:', error?.message || error);
    return sendJson(res, status, { error: code });
  }
}

module.exports = {
  listPendingReviews: (req, res) => runAdminReferralHandler(req, res, listPendingReviewsCore),
  reviewReferral: (req, res) => runAdminReferralHandler(req, res, reviewReferralCore),
};
