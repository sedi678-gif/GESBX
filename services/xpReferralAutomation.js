'use strict';

const crypto = require('node:crypto');
const { FieldValue } = require('./firebaseAdmin');
const { REFERRAL_XP_THRESHOLD, REFERRAL_REWARD_XP, getLifetimeEarnedXpTx, isXpEnabled, writeXpLedgerTx } = require('../functions/src/xpEngine');

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const operationDocId = (uid, operationId) => sha256(String(uid) + ':' + String(operationId)).slice(0, 48);
function isValidPlayerId(value) {
  return /^\d{1,20}$/.test(String(value || ''));
}

const storedXp = (player) => {
  const value = Number(player?.xp);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 10) / 10 : 0;
};

async function settleOneReferral(db, referralId) {
  const referralRef = db.doc('referrals/' + referralId);
  const now = Date.now();
  const result = await db.runTransaction(async (tx) => {
    const referralSnap = await tx.get(referralRef);
    if (!referralSnap.exists) return { settled: false, reason: 'referral_missing' };
    const referral = referralSnap.data() || {};
    if (referral.riskFlags?.includes('shared_installation')) return { settled: false, reason: 'shared_installation' };
    if (referral.status !== 'pending') return { settled: false, reason: 'not_pending' };

    const inviteeRef = db.doc('players/' + referral.referredPlayerId);
    const inviterRef = db.doc('players/' + referral.inviterPlayerId);
    const inviterUserRef = db.doc('users/' + referral.inviterPlayerId);
    const deterministicId = 'referral_activate_' + referralId;
    const ledgerRef = db.doc('xp_ledger/' + operationDocId(referral.inviterUid, deterministicId));
    const notificationId = sha256('referral_reward:' + referralId).slice(0, 40);
    const notificationRef = db.doc('user_notifications/' + referral.inviterPlayerId + '/items/' + notificationId);

    const [inviteeSnap, inviterSnap, inviterUserSnap, ledgerSnap, notificationSnap] = await Promise.all([
      tx.get(inviteeRef), tx.get(inviterRef), tx.get(inviterUserRef), tx.get(ledgerRef), tx.get(notificationRef),
    ]);
    if (!inviteeSnap.exists || !inviterSnap.exists || !inviterUserSnap.exists) {
      return { settled: false, reason: 'profile_missing' };
    }

    const invitee = inviteeSnap.data() || {};
    const inviter = inviterSnap.data() || {};
    const inviterUser = inviterUserSnap.data() || {};
    if (invitee.firebaseUid !== referral.referredUid
      || inviter.firebaseUid !== referral.inviterUid
      || inviterUser.firebaseUid !== referral.inviterUid) {
      return { settled: false, reason: 'profile_link_mismatch' };
    }

    const needsBackfill = invitee.xpLifetimeVersion !== 1
      || !Number.isFinite(Number(invitee.lifetimeXpEarned));
    const lifetimeXp = await getLifetimeEarnedXpTx({
      tx, db, playerId: referral.referredPlayerId, player: invitee,
    });
    if (needsBackfill) {
      tx.set(inviteeRef, {
        lifetimeXpEarned: lifetimeXp,
        xpLifetimeVersion: 1, lifetimeXpBackfilledAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    }
    if (lifetimeXp < REFERRAL_XP_THRESHOLD) {
      return { settled: false, reason: 'threshold_not_reached', lifetimeXp };
    }

    if (!isXpEnabled(inviter) || inviter.banned === true || inviter.frozen === true
      || inviterUser.banned === true || inviterUser.frozen === true) {
      tx.update(referralRef, {
        thresholdReachedAt: Number(referral.thresholdReachedAt) || now,
        referredXpAtThreshold: lifetimeXp,
        rewardPending: true,
        updatedAt: now,
      });
      return { settled: false, reason: 'inviter_xp_disabled', lifetimeXp };
    }

    if (!ledgerSnap.exists) {
      const nextXp = storedXp(inviter) + REFERRAL_REWARD_XP;
      const result = {
        referralId, status: 'active', rewardXp: REFERRAL_REWARD_XP,
        xpAfter: nextXp, automatic: true,
      };
      tx.update(inviterRef, { updatedAt: now });
      writeXpLedgerTx({
        tx, db, FieldValue, ref: ledgerRef,
        input: {
          uid: referral.inviterUid,
          playerId: referral.inviterPlayerId,
          name: inviter.displayName || inviter.username || inviter.name || referral.inviterPlayerId,
          allianceId: inviter.allianceId || '',
          allianceName: inviter.allianceName || '',
          operationId: deterministicId,
          type: 'referral_reward',
          amount: REFERRAL_REWARD_XP,
          xpAfter: nextXp,
          source: referralId,
          result,
        },
        now,
      });
    }

    tx.update(referralRef, {
      status: 'active',
      thresholdReachedAt: Number(referral.thresholdReachedAt) || now,
      activatedAt: Number(referral.activatedAt) || now,
      rewardGrantedAt: Number(referral.rewardGrantedAt) || now,
      rewardXp: REFERRAL_REWARD_XP,
      rewardPending: false,
      referredXpAtThreshold: lifetimeXp,
      updatedAt: now,
    });
    if (!notificationSnap.exists) {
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
        eventId: 'referral_reward_' + referralId,
        createdAt: FieldValue.serverTimestamp(),
        read: false,
      });
    }
    return {
      settled: true, referralId, rewardXp: REFERRAL_REWARD_XP,
      chainPlayerId: inviter.hasAppliedReferral === true ? String(referral.inviterPlayerId) : '',
    };
  });
  if (result?.settled && result.chainPlayerId) {
    await settlePendingReferralsForPlayer(db, result.chainPlayerId, { referred: true });
  }
  return result;
}

async function settlePendingReferralsForPlayer(db, playerId, options = {}) {
  const id = String(playerId || '');
  const referred = options.referred === true;
  const inviter = options.inviter === true;
  if (!isValidPlayerId(id) || (!referred && !inviter)) return [];
  const queries = [];
  if (referred) queries.push(db.collection('referrals')
    .where('referredPlayerId', '==', id).where('status', '==', 'pending').get());
  if (inviter) queries.push(db.collection('referrals')
    .where('inviterPlayerId', '==', id).where('status', '==', 'pending').get());
  const snapshots = await Promise.all(queries);
  const ids = new Set();
  snapshots.forEach((snapshot) => snapshot.forEach((doc) => {
    // Once the inviter is XP-OFF, the referred user's future XP events should
    // not retry the same pending reward. Re-enabling the inviter explicitly
    // queries this pending referral again.
    if (doc.data()?.status !== 'pending') return;
    if (referred && !inviter && doc.data()?.rewardPending === true) return;
    ids.add(doc.id);
  }));
  const results = [];
  for (const referralId of ids) results.push(await settleOneReferral(db, referralId));
  return results;
}

module.exports = { settlePendingReferralsForPlayer, settleOneReferral, isValidPlayerId };
