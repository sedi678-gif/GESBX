const { z } = require('zod');
const { isXpEnabled, BOOST_STANDARD_SECONDS_PER_100_XP, BOOST_VIP_SECONDS_PER_100_XP } = require('./xpEngine');
const {
  db, HttpsError, secureCallable, getOwnedPlayer, requireOwnedPlayer, readOperation,
  ensureRateLimitTx, writeXpLedger, storedXp,
} = require('./security');

const schema = z.object({
  userId: z.string().regex(/^\d{1,20}$/),
  durationMs: z.number().int().min(10_000).max(15 * 60_000),
}).strict();

function vipBoostRate(player, now) {
  const cosmeticsVipUntil = Number(player?.cosmetics?.vip?.expiresAt) || 0;
  const vipUntil = Math.max(
    Number(player?.vipExpiresAt) || 0,
    Number(player?.creatorPanelExpiresAt) || 0,
    cosmeticsVipUntil,
  );
  return player?.userPlan === 'VIP_PRO'
    && player?.hasVipPass === true
    && (player?.isVipLifetime === true || vipUntil > now);
}

const optionsSchema = z.object({
  userId: z.string().regex(/^\d{1,20}$/),
}).strict();

async function getDiscoverBoostOptions({ uid, payload }) {
  const owned = await requireOwnedPlayer(uid, payload.userId);
  const isVip = vipBoostRate(owned.player, Date.now());
  const unitSeconds = isVip ? BOOST_VIP_SECONDS_PER_100_XP : BOOST_STANDARD_SECONDS_PER_100_XP;
  const seconds = isVip
    ? [15, 30, 45, 60, 120, 180, 240, 300]
    : [10, 20, 30, 60, 120, 180, 240, 300];
  return {
    isVip,
    xpModeEnabled: owned.player.proPanelActive !== true && owned.player.xpModeEnabled !== false,
    options: seconds.map((durationSeconds) => ({
      durationMs: durationSeconds * 1000,
      cost: (durationSeconds / unitSeconds) * 100,
      label: durationSeconds < 60 ? durationSeconds + ' saniyə' : (durationSeconds / 60) + ' dəqiqə',
    })),
  };
}

async function purchaseDiscoverBoost({ uid, payload, operationId, rateLimit }) {
  const now = Date.now();
  return db.runTransaction(async (tx) => {
    const ledger = await readOperation(tx, uid, operationId, 'xp_ledger');
    if (ledger.data) return ledger.data.result;
    const rate = await ensureRateLimitTx(tx, uid, 'purchaseDiscoverBoost', rateLimit, now);
    const owned = await getOwnedPlayer(uid, payload.userId, tx);
    if (!isXpEnabled(owned.player)) throw new HttpsError('failed-precondition', 'XP rejimi bağlıdır.');
    const balance = storedXp(owned.player);
    const durationMs = payload.durationMs;
    const vip = vipBoostRate(owned.player, now);
    const secondsPerHundredXp = vip ? BOOST_VIP_SECONDS_PER_100_XP : BOOST_STANDARD_SECONDS_PER_100_XP;
    const unitMs = secondsPerHundredXp * 1000;
    if (durationMs % unitMs !== 0) throw new HttpsError('invalid-argument', `Bu hesab üçün boost müddəti ${secondsPerHundredXp} saniyənin qatları olmalıdır.`);
    const cost = (durationMs / unitMs) * 100;
    if (balance < cost) throw new HttpsError('failed-precondition', `Bu boost üçün ${cost} XP lazımdır.`);

    const boostRef = db.doc(`discover_boosts/${owned.playerId}`);
    const boostSnap = await tx.get(boostRef);
    const existingUntil = boostSnap.exists ? Number(boostSnap.data().until) : 0;
    const until = Math.max(now, Number.isFinite(existingUntil) ? existingUntil : 0) + durationMs;
    const xpAfter = balance - cost;
    const result = { until, xpRemaining: xpAfter, durationMs, cost };

    tx.set(owned.playerRef, { xp: xpAfter, updatedAt: now }, { merge: true });
    tx.set(boostRef, { userId: owned.playerId, until, updatedAt: now, source: 'xp' }, { merge: true });
    writeXpLedger(tx, ledger.ref, {
      uid, playerId: owned.playerId, name: owned.player.displayName || owned.player.username || owned.player.name || owned.playerId,
      allianceId: owned.player.allianceId || '', allianceName: owned.player.allianceName || '', operationId,
      type: 'discover_boost_purchase', amount: -cost, xpAfter,
      source: `discover_${durationMs}ms`, result, now,
    });
    tx.set(rate.ref, rate.next);
    return result;
  });
}

exports.purchaseDiscoverBoost = secureCallable('purchaseDiscoverBoost', schema, purchaseDiscoverBoost, { max: 5, windowMs: 60_000 });
exports.getDiscoverBoostOptions = secureCallable('getDiscoverBoostOptions', optionsSchema, getDiscoverBoostOptions, { max: 10, windowMs: 60_000 });
