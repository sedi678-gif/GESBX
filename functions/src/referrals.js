const crypto = require('node:crypto');
const { z } = require('zod');
const {
  db,
  FieldValue,
  HttpsError,
  secureCallable,
  operationDocId,
  getOwnedPlayer,
  ensureRateLimitTx,
  writeXpLedger,
  storedXp,
  adminUid,
  riskHash,
  RISK_HASH_SECRET,
  REFERRAL_CODE_SECRET,
  ADMIN_UIDS,
} = require('./security');
const { getLifetimeEarnedXpTx, REFERRAL_XP_THRESHOLD, REFERRAL_REWARD_XP, isXpEnabled } = require('./xpEngine');

const playerIdSchema = z.string().regex(/^\d{1,20}$/);
const codeSchema = z.string().trim().min(6).max(20).transform((value) => value.toUpperCase());
const getCodeSchema = z.object({ userId: playerIdSchema, installationId: z.string().min(8).max(160).optional() }).strict();
const applySchema = z.object({ userId: playerIdSchema, code: codeSchema, installationId: z.string().min(8).max(160).optional() }).strict();
const reviewSchema = z.object({ referralId: z.string().min(12).max(100), decision: z.enum(['approve', 'reject']), note: z.string().trim().max(500).optional() }).strict();
const checkActivationSchema = z.object({ referralId: z.string().min(12).max(100) }).strict();
const getMyReferralsSchema = z.object({ userId: playerIdSchema }).strict();

function referralCode(uid) {
  const salt = String(REFERRAL_CODE_SECRET.value() || RISK_HASH_SECRET.value() || '').trim();
  if (!salt) throw new HttpsError('failed-precondition', 'Referral kodu üçün REFERRAL_CODE_SECRET təyin edilməlidir.');
  return crypto.createHmac('sha256', salt).update(`referral:${uid}`).digest('hex').slice(0, 10).toUpperCase();
}

async function getMyReferralCode({ uid, payload, operationId, rateLimit, ip }) {
  const code = referralCode(uid);
  const codeRef = db.doc(`referral_codes/${code}`);
  const operationRef = db.doc(`operation_ledger/${operationDocId(uid, operationId)}`);
  const now = Date.now();
  const ipHash = riskHash(ip, 'ip');
  const installationHash = riskHash(payload.installationId, 'installation');
  return db.runTransaction(async (tx) => {
    const operationSnap = await tx.get(operationRef);
    if (operationSnap.exists) return operationSnap.data().result;
    const rate = await ensureRateLimitTx(tx, uid, 'getMyReferralCode', rateLimit, now);
    const owned = await getOwnedPlayer(uid, payload.userId, tx);
    const existing = await tx.get(codeRef);
    if (existing.exists && existing.data().authUid !== uid) throw new HttpsError('already-exists', 'Referral kodu toqquşması baş verdi.');
    tx.set(codeRef, {
      authUid: uid,
      playerId: owned.playerId,
      installationHash: installationHash || null,
      ipHash: ipHash || null,
      createdAt: existing.exists ? existing.data().createdAt : FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    const result = { code };
    tx.create(operationRef, { authUid: uid, operationId, action: 'getMyReferralCode', result, createdAt: FieldValue.serverTimestamp() });
    tx.set(rate.ref, rate.next);
    return result;
  });
}

async function applyReferral({ uid, authToken, payload, operationId, rateLimit, ip }) {
  if (authToken.email_verified !== true) throw new HttpsError('failed-precondition', 'Referral üçün təsdiqlənmiş email tələb olunur.');
  const code = payload.code;
  const codeRef = db.doc(`referral_codes/${code}`);
  const referralRef = db.doc(`referrals/${operationDocId(uid, 'one-referral')}`);
  const operationRef = db.doc(`operation_ledger/${operationDocId(uid, operationId)}`);
  const now = Date.now();
  const dayKey = new Date(now).toISOString().slice(0, 10);
  const inviterLimitRef = db.doc(`referral_daily_limits/${operationDocId(code, dayKey)}`);
  const ipHash = riskHash(ip, 'ip');
  const installationHash = riskHash(payload.installationId, 'installation');

  return db.runTransaction(async (tx) => {
    const operationSnap = await tx.get(operationRef);
    if (operationSnap.exists) return operationSnap.data().result;
    const rate = await ensureRateLimitTx(tx, uid, 'applyReferral', rateLimit, now);
    const referred = await getOwnedPlayer(uid, payload.userId, tx);
    const [codeSnap, priorReferral, inviterLimitSnap] = await Promise.all([
      tx.get(codeRef), tx.get(referralRef), tx.get(inviterLimitRef),
    ]);
    if (!codeSnap.exists) throw new HttpsError('not-found', 'Referral kodu tapılmadı.');
    if (priorReferral.exists) throw new HttpsError('already-exists', 'Bu hesab artıq referral ilə qeydiyyatdan keçib.');
    const inviter = codeSnap.data();
    if (inviter.authUid === uid || inviter.playerId === referred.playerId) {
      throw new HttpsError('failed-precondition', 'Öz referral kodundan istifadə edə bilməzsən.');
    }
    const inviterRefs = [
      db.doc(`players/${inviter.playerId}`),
      db.doc(`users/${inviter.playerId}`),
    ];
    const [inviterPlayer, inviterUser] = await Promise.all(inviterRefs.map((ref) => tx.get(ref)));
    if (!inviterPlayer.exists || !inviterUser.exists || inviterPlayer.data().firebaseUid !== inviter.authUid || inviterUser.data().firebaseUid !== inviter.authUid) {
      throw new HttpsError('failed-precondition', 'Dəvət edən hesab təsdiqlənmir.');
    }
    const dailyCount = inviterLimitSnap.exists ? Number(inviterLimitSnap.data().count) || 0 : 0;
    if (dailyCount >= 5) throw new HttpsError('resource-exhausted', 'Dəvət edən hesabın gündəlik referral limiti dolub.');

    const riskFlags = [];
    if (!RISK_HASH_SECRET.value()) riskFlags.push('risk_hash_secret_missing');
    if (ipHash && inviter.ipHash && ipHash === inviter.ipHash) riskFlags.push('shared_ip');
    if (installationHash && inviter.installationHash && installationHash === inviter.installationHash) riskFlags.push('shared_installation');
    const result = { referralId: referralRef.id, status: 'pending', xpThreshold: REFERRAL_XP_THRESHOLD };
    tx.set(db.doc(`players/${referred.playerId}`), { hasAppliedReferral: true, updatedAt: now }, { merge: true });
    tx.create(referralRef, {
      inviterUid: inviter.authUid,
      inviterPlayerId: inviter.playerId,
      referredUid: uid,
      referredPlayerId: referred.playerId,
      code,
      dateKey: dayKey,
      status: 'pending',
      xpThreshold: REFERRAL_XP_THRESHOLD,
      rewardXp: REFERRAL_REWARD_XP,
      riskFlags,
      ipHash,
      installationHash,
      createdAtMillis: now,
      createdAt: FieldValue.serverTimestamp(),
      activatedAt: null,
    });
    tx.set(inviterLimitRef, { count: dailyCount + 1, dateKey: dayKey, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.create(operationRef, { authUid: uid, operationId, action: 'applyReferral', result, createdAt: FieldValue.serverTimestamp() });
    tx.set(rate.ref, rate.next);
    return result;
  });
}

async function reviewReferral({ uid, payload, operationId, rateLimit }) {
  if (!await adminUid(uid)) throw new HttpsError('permission-denied', 'Admin icazəsi tələb olunur.');
  const referralRef = db.doc(`referrals/${payload.referralId}`);
  const operationRef = db.doc(`operation_ledger/${operationDocId(uid, operationId)}`);
  const now = Date.now();
  return db.runTransaction(async (tx) => {
    const operationSnap = await tx.get(operationRef);
    if (operationSnap.exists) return operationSnap.data().result;
    const rate = await ensureRateLimitTx(tx, uid, 'reviewReferral', rateLimit, now);
    const referralSnap = await tx.get(referralRef);
    if (!referralSnap.exists) throw new HttpsError('not-found', 'Referral qeydi tapılmadı.');
    const referral = referralSnap.data();
    if (referral.status !== 'pending_review') throw new HttpsError('failed-precondition', 'Referral artıq yoxlanılıb.');
    if (payload.decision === 'approve' && now < Number(referral.eligibleAt)) {
      throw new HttpsError('failed-precondition', 'Referral üçün 7 günlük gözləmə müddəti tamamlanmayıb.');
    }

    let playerRef = null;
    let xpLedgerRef = null;
    let notificationRef = null;
    let notificationSnap = null;
    let result;
    if (payload.decision === 'approve') {
      playerRef = db.doc(`players/${referral.inviterPlayerId}`);
      const userRef = db.doc(`users/${referral.inviterPlayerId}`);
      const referredPlayerRef = db.doc(`players/${referral.referredPlayerId}`);
      const [playerSnap, userSnap, referredSnap] = await Promise.all([
        tx.get(playerRef), tx.get(userRef), tx.get(referredPlayerRef),
      ]);
      if (!playerSnap.exists || !userSnap.exists || playerSnap.data().firebaseUid !== referral.inviterUid || userSnap.data().firebaseUid !== referral.inviterUid) {
        throw new HttpsError('failed-precondition', 'Mükafat alacaq hesab təsdiqlənmir.');
      }
      if (!referredSnap.exists) throw new HttpsError('failed-precondition', 'Dəvət edilən istifadəçi profili tapılmadı.');
      const referredPlayer = referredSnap.data() || {};
      const needsLifetimeBackfill = referredPlayer.xpLifetimeVersion !== 1 || !Number.isFinite(Number(referredPlayer.lifetimeXpEarned));
      const referredXp = await getLifetimeEarnedXpTx({
        tx, db, playerId: referral.referredPlayerId, player: referredPlayer,
      });
      const deterministicId = `referral_${payload.referralId}`;
      xpLedgerRef = db.doc(`xp_ledger/${operationDocId(referral.inviterUid, deterministicId)}`);
      const notificationId = crypto.createHash('sha256').update(`referral_reward:${payload.referralId}`).digest('hex').slice(0, 40);
      notificationRef = db.doc(`user_notifications/${referral.inviterPlayerId}/items/${notificationId}`);
      const [previousXp, notificationSnapshot] = await Promise.all([tx.get(xpLedgerRef), tx.get(notificationRef)]);
      notificationSnap = notificationSnapshot;
      if (referredXp < REFERRAL_XP_THRESHOLD) {
        result = {
          referralId: referralRef.id, status: 'pending', rewardXp: 0,
          currentXp: referredXp, xpThreshold: REFERRAL_XP_THRESHOLD,
          rewardPending: true, approved: true,
        };
        if (needsLifetimeBackfill) tx.set(referredPlayerRef, {
          lifetimeXpEarned: referredXp, xpLifetimeVersion: 1, lifetimeXpBackfilledAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      } else if (!isXpEnabled(playerSnap.data())) {
        result = {
          referralId: referralRef.id, status: 'pending', rewardXp: 0,
          currentXp: referredXp, xpThreshold: REFERRAL_XP_THRESHOLD,
          rewardPending: true, approved: true,
        };
        if (needsLifetimeBackfill) tx.set(referredPlayerRef, {
          lifetimeXpEarned: referredXp, xpLifetimeVersion: 1, lifetimeXpBackfilledAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      } else {
        if (needsLifetimeBackfill) tx.set(referredPlayerRef, {
          lifetimeXpEarned: referredXp, xpLifetimeVersion: 1, lifetimeXpBackfilledAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        if (!previousXp.exists) {
          const nextXp = storedXp(playerSnap.data()) + REFERRAL_REWARD_XP;
          result = { referralId: referralRef.id, status: 'active', rewardXp: REFERRAL_REWARD_XP };
          tx.update(playerRef, { updatedAt: now });
          writeXpLedger(tx, xpLedgerRef, {
            uid: referral.inviterUid,
            playerId: referral.inviterPlayerId,
            name: playerSnap.data().displayName || playerSnap.data().username || playerSnap.data().name || referral.inviterPlayerId,
            allianceId: playerSnap.data().allianceId || '',
            allianceName: playerSnap.data().allianceName || '',
            operationId: deterministicId,
            type: 'referral_reward',
            amount: REFERRAL_REWARD_XP,
            xpAfter: nextXp,
            source: payload.referralId,
            result,
            now,
          });
        } else {
          result = { referralId: referralRef.id, status: 'active', rewardXp: 0, duplicate: true };
        }
      }
    } else {
      result = { referralId: referralRef.id, status: 'rejected', rewardXp: 0 };
    }
    if (result.status === 'active' && notificationRef && !notificationSnap?.exists) {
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
        eventId: `referral_reward_${payload.referralId}`,
        createdAt: FieldValue.serverTimestamp(),
        read: false,
      });
    }
    tx.update(referralRef, {
      status: result.status,
      reviewedAt: now,
      reviewerUid: uid,
      reviewNote: payload.note || '',
      rewardGrantedAt: result.status === 'active' ? now : null,
      rewardXp: result.status === 'active' ? REFERRAL_REWARD_XP : 0,
      rewardPending: result.status === 'pending' && result.approved === true,
    });
    tx.create(operationRef, { authUid: uid, operationId, action: 'reviewReferral', result, createdAt: FieldValue.serverTimestamp() });
    tx.set(rate.ref, rate.next);
    return result;
  });
}

async function checkReferralActivation({ uid, payload, operationId, rateLimit }) {
  const now = Date.now();
  const referralRef = db.doc(`referrals/${payload.referralId}`);
  const operationRef = db.doc(`operation_ledger/${operationDocId(uid, operationId)}`);

  return db.runTransaction(async (tx) => {
    const operationSnap = await tx.get(operationRef);
    if (operationSnap.exists) return operationSnap.data().result;

    const rate = await ensureRateLimitTx(tx, uid, 'checkReferralActivation', rateLimit, now);
    const referralSnap = await tx.get(referralRef);
    if (!referralSnap.exists) throw new HttpsError('not-found', 'Referral qeydi tapılmadı.');
    const referral = referralSnap.data();

    if (referral.inviterUid !== uid) throw new HttpsError('permission-denied', 'Bu referral sizin dəvətiniz deyil.');
    if (referral.status === 'active') return { referralId: referralRef.id, status: 'active', alreadyActive: true };
    if (referral.status === 'rejected') throw new HttpsError('failed-precondition', 'Referral rədd edilib.');

    const referredPlayerRef = db.doc(`players/${referral.referredPlayerId}`);
    const referredPlayerSnap = await tx.get(referredPlayerRef);
    if (!referredPlayerSnap.exists) throw new HttpsError('not-found', 'Dəvət edilən Oyuncu tapılmadı.');

    const referredPlayer = referredPlayerSnap.data() || {};
    const needsLifetimeBackfill = referredPlayer.xpLifetimeVersion !== 1 || !Number.isFinite(Number(referredPlayer.lifetimeXpEarned));
    const referredXp = await getLifetimeEarnedXpTx({
      tx, db, playerId: referral.referredPlayerId, player: referredPlayer,
    });
    if (referredXp < REFERRAL_XP_THRESHOLD) {
      if (needsLifetimeBackfill) tx.set(referredPlayerRef, { lifetimeXpEarned: referredXp, xpLifetimeVersion: 1, lifetimeXpBackfilledAt: FieldValue.serverTimestamp() }, { merge: true });
      const result = {
        referralId: referralRef.id,
        status: 'pending',
        xpThreshold: REFERRAL_XP_THRESHOLD,
        currentXp: referredXp,
        progressPercent: Math.min(100, Math.round((referredXp / REFERRAL_XP_THRESHOLD) * 100)),
        notActive: true,
      };
      tx.create(operationRef, { authUid: uid, operationId, action: 'checkReferralActivation', result, createdAt: FieldValue.serverTimestamp() });
      tx.set(rate.ref, rate.next);
      return result;
    }

    const inviterPlayerRef = db.doc(`players/${referral.inviterPlayerId}`);
    const inviterPlayerSnap = await tx.get(inviterPlayerRef);
    if (!inviterPlayerSnap.exists) throw new HttpsError('not-found', 'Dəvət edən Oyuncu tapılmadı.');

    const deterministicId = `referral_activate_${payload.referralId}`;
    const xpLedgerRef = db.doc(`xp_ledger/${operationDocId(referral.inviterUid, deterministicId)}`);
    const previousXp = await tx.get(xpLedgerRef);
    if (previousXp.exists) {
      if (needsLifetimeBackfill) tx.set(referredPlayerRef, { lifetimeXpEarned: referredXp, xpLifetimeVersion: 1, lifetimeXpBackfilledAt: FieldValue.serverTimestamp() }, { merge: true });
      return { referralId: referralRef.id, status: 'active', alreadyActive: true, duplicate: true };
    }
    if (needsLifetimeBackfill) tx.set(referredPlayerRef, { lifetimeXpEarned: referredXp, xpLifetimeVersion: 1, lifetimeXpBackfilledAt: FieldValue.serverTimestamp() }, { merge: true });

    const inviterPlayer = inviterPlayerSnap.data() || {};
    if (!isXpEnabled(inviterPlayer)) {
      const result = {
        referralId: referralRef.id, status: 'pending', rewardXp: 0,
        thresholdReached: true, rewardPending: true,
      };
      tx.update(referralRef, { thresholdReachedAt: now, rewardPending: true });
      tx.create(operationRef, { authUid: uid, operationId, action: 'checkReferralActivation', result, createdAt: FieldValue.serverTimestamp() });
      tx.set(rate.ref, rate.next);
      return result;
    }
    const nextXp = storedXp(inviterPlayer) + REFERRAL_REWARD_XP;
    const result = {
      referralId: referralRef.id,
      status: 'active',
      rewardXp: REFERRAL_REWARD_XP,
      xpAfter: nextXp,
      activatedAt: now,
    };

    tx.update(inviterPlayerRef, { updatedAt: now });
    writeXpLedger(tx, xpLedgerRef, {
      uid: referral.inviterUid,
      playerId: referral.inviterPlayerId,
      name: inviterPlayerSnap.data().displayName || inviterPlayerSnap.data().username || inviterPlayerSnap.data().name || referral.inviterPlayerId,
      allianceId: inviterPlayerSnap.data().allianceId || '',
      operationId: deterministicId,
      type: 'referral_reward',
      amount: REFERRAL_REWARD_XP,
      xpAfter: nextXp,
      source: payload.referralId,
      result,
      now,
    });

    tx.update(referralRef, {
      status: 'active',
      activatedAt: now,
      activatedByUid: uid,
      rewardXp: REFERRAL_REWARD_XP,
    });

    tx.create(operationRef, { authUid: uid, operationId, action: 'checkReferralActivation', result, createdAt: FieldValue.serverTimestamp() });
    tx.set(rate.ref, rate.next);
    return result;
  });
}

async function getMyReferrals({ uid, payload, operationId, rateLimit }) {
  const now = Date.now();
  const operationRef = db.doc(`operation_ledger/${operationDocId(uid, operationId)}`);

  return db.runTransaction(async (tx) => {
    const operationSnap = await tx.get(operationRef);
    if (operationSnap.exists) return operationSnap.data().result;

    const rate = await ensureRateLimitTx(tx, uid, 'getMyReferrals', rateLimit, now);
    const owned = await getOwnedPlayer(uid, payload.userId, tx);
    const referralsSnap = await tx.get(
      db.collection('referrals').where('inviterPlayerId', '==', owned.playerId),
    );
    const referrals = [];
    referralsSnap.forEach((doc) => {
      referrals.push({ id: doc.id, ...doc.data() });
    });

    const enrichedWithBackfill = await Promise.all(referrals.map(async (ref) => {
      const referredSnap = await tx.get(db.doc(`players/${ref.referredPlayerId}`));
      const referredData = referredSnap.exists ? referredSnap.data() || {} : {};
      const needsBackfill = referredSnap.exists && (referredData.xpLifetimeVersion !== 1 || !Number.isFinite(Number(referredData.lifetimeXpEarned)));
      const referredXp = referredSnap.exists
        ? await getLifetimeEarnedXpTx({ tx, db, playerId: ref.referredPlayerId, player: referredData })
        : 0;
      return {
        ...ref,
        referredXp,
        needsBackfill,
        progressPercent: Math.round((referredXp / REFERRAL_XP_THRESHOLD) * 100),
        isActive: ref.status === 'active',
        isPending: ref.status === 'pending',
        rewardEarned: ref.status === 'active' ? Number(ref.rewardXp || 0) : 0,
      };
    }));
    enrichedWithBackfill.forEach((item) => {
      if (item.needsBackfill) tx.set(db.doc(`players/${item.referredPlayerId}`), {
        lifetimeXpEarned: item.referredXp, xpLifetimeVersion: 1, lifetimeXpBackfilledAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    });
    const enriched = enrichedWithBackfill.map(row => { const item = { ...row }; delete item.needsBackfill; return item; });

    enriched.sort((a, b) => (b.createdAtMillis || 0) - (a.createdAtMillis || 0));

    const totalEarnings = enriched.filter((r) => r.isActive).reduce((sum, r) => sum + r.rewardEarned, 0);
    const activeCount = enriched.filter((r) => r.isActive).length;
    const pendingCount = enriched.filter((r) => r.isPending).length;

    const result = {
      referrals: enriched,
      totalEarnings,
      activeCount,
      pendingCount,
      walletActivated: Number(owned.player.walletActivatedAt) > 0,
      walletActivatedAt: Number(owned.player.walletActivatedAt) || 0,
      xpThreshold: REFERRAL_XP_THRESHOLD,
    };

    tx.create(operationRef, { authUid: uid, operationId, action: 'getMyReferrals', result, createdAt: FieldValue.serverTimestamp() });
    tx.set(rate.ref, rate.next);
    return result;
  });
}


async function settleThresholdReferral(referralId) {
  const referralRef = db.doc(`referrals/${referralId}`);
  const now = Date.now();
  return db.runTransaction(async (tx) => {
    const referralSnap = await tx.get(referralRef);
    if (!referralSnap.exists) return { settled: false, reason: 'referral_missing' };
    const referral = referralSnap.data() || {};
    if (referral.riskFlags?.includes('shared_installation')) return { settled: false, reason: 'shared_installation' };
    if (referral.status !== 'pending') return { settled: false, reason: 'not_pending' };

    const inviteeRef = db.doc(`players/${referral.referredPlayerId}`);
    const inviterRef = db.doc(`players/${referral.inviterPlayerId}`);
    const inviterUserRef = db.doc(`users/${referral.inviterPlayerId}`);
    const deterministicId = `referral_activate_${referralId}`;
    const ledgerRef = db.doc(`xp_ledger/${operationDocId(referral.inviterUid, deterministicId)}`);
    const notificationId = crypto.createHash('sha256').update(`referral_reward:${referralId}`).digest('hex').slice(0, 40);
    const notificationRef = db.doc(`user_notifications/${referral.inviterPlayerId}/items/${notificationId}`);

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

    const inviterUserEligible = inviterUser.banned !== true && inviterUser.frozen !== true;
    if (!isXpEnabled(inviter) || inviter.banned === true || inviter.frozen === true || !inviterUserEligible) {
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
        referralId,
        status: 'active',
        rewardXp: REFERRAL_REWARD_XP,
        xpAfter: nextXp,
        automatic: true,
      };
      tx.update(inviterRef, { updatedAt: now });
      writeXpLedger(tx, ledgerRef, {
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
        eventId: `referral_reward_${referralId}`,
        createdAt: FieldValue.serverTimestamp(),
        read: false,
      });
    }
    return { settled: true, referralId, rewardXp: REFERRAL_REWARD_XP };
  });
}

async function settlePendingReferralsForPlayer(playerId, options = {}) {
  const safePlayerId = String(playerId || '');
  if (!/^\d{1,20}$/.test(safePlayerId)) return [];
  const queries = [];
  if (options.referred === true) {
    queries.push(db.collection('referrals')
      .where('referredPlayerId', '==', safePlayerId)
      .where('status', '==', 'pending').get());
  }
  if (options.inviter === true) {
    queries.push(db.collection('referrals')
      .where('inviterPlayerId', '==', safePlayerId)
      .where('status', '==', 'pending').get());
  }
  const snapshots = await Promise.all(queries);
  const referralIds = new Set();
  snapshots.forEach((snapshot) => snapshot.forEach((doc) => referralIds.add(doc.id)));
  return Promise.all([...referralIds].map((id) => settleThresholdReferral(id)));
}

const onReferralPlayerUpdated = onDocumentUpdated(
  { document: 'players/{playerId}', retry: true },
  async (event) => {
    const before = event.data?.before?.data() || {};
    const after = event.data?.after?.data() || {};
    const playerId = String(event.params.playerId || '');
    if (!/^\d{1,20}$/.test(playerId)) return;

    const lifetimeBefore = Number(before.lifetimeXpEarned) || 0;
    const lifetimeAfter = Number(after.lifetimeXpEarned) || 0;
    const crossedReferralThreshold = lifetimeAfter >= REFERRAL_XP_THRESHOLD
      && lifetimeBefore < REFERRAL_XP_THRESHOLD;
    const referralAppliedNow = before.hasAppliedReferral !== true && after.hasAppliedReferral === true;
    const modeEnabledNow = !isXpEnabled(before) && isXpEnabled(after);
    if (!crossedReferralThreshold && !referralAppliedNow && !modeEnabledNow) return;

    const queries = [];
    if ((crossedReferralThreshold || referralAppliedNow) && after.hasAppliedReferral === true) {
      queries.push(db.collection('referrals')
        .where('referredPlayerId', '==', playerId)
        .where('status', '==', 'pending')
        .get());
    }
    if (modeEnabledNow) {
      queries.push(db.collection('referrals')
        .where('inviterPlayerId', '==', playerId)
        .where('status', '==', 'pending')
        .get());
    }
    const snapshots = await Promise.all(queries);
    const referralIds = new Set();
    snapshots.forEach((snapshot) => snapshot.forEach((doc) => referralIds.add(doc.id)));
    if (!referralIds.size) return;
    await Promise.all([...referralIds].map((id) => settleThresholdReferral(id)));
  },
);

const referralSecrets = [REFERRAL_CODE_SECRET];
const getMyReferralCodeCallable = secureCallable('getMyReferralCode', getCodeSchema, getMyReferralCode, { max: 10, windowMs: 60_000 }, referralSecrets);
const applyReferralCallable = secureCallable('applyReferral', applySchema, applyReferral, { max: 3, windowMs: 24 * 60 * 60 * 1000 }, referralSecrets);
const reviewReferralCallable = secureCallable('reviewReferral', reviewSchema, reviewReferral, { max: 30, windowMs: 60_000 }, [REFERRAL_CODE_SECRET, ADMIN_UIDS]);
const checkReferralActivationCallable = secureCallable('checkReferralActivation', checkActivationSchema, checkReferralActivation, { max: 10, windowMs: 60_000 }, referralSecrets);
const getMyReferralsCallable = secureCallable('getMyReferrals', getMyReferralsSchema, getMyReferrals, { max: 10, windowMs: 60_000 }, referralSecrets);

module.exports = {
  getMyReferralCode: getMyReferralCodeCallable,
  applyReferral: applyReferralCallable,
  reviewReferral: reviewReferralCallable,
  checkReferralActivation: checkReferralActivationCallable,
  getMyReferrals: getMyReferralsCallable,
  onReferralPlayerUpdated,
  settlePendingReferralsForPlayer,
};
