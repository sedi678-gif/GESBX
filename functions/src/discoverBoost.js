const { z } = require('zod');
const { boostOptions, boostQuote, replayBoost, boostExpiry, boostVideoError, boostDocumentId } = require('./discoverBoostPolicy');
const {
  db, HttpsError, secureCallable, getOwnedPlayer, requireOwnedPlayer, readOperation,
  ensureRateLimitTx, writeXpLedger,
} = require('./security');

const schema = z.object({
  userId: z.string().regex(/^\d{1,20}$/),
  postId: z.string().regex(/^[A-Za-z0-9_-]{1,150}$/),
  durationMs: z.number().int().min(10_000).max(15 * 60_000),
  expectedCost: z.number().int().positive().optional(),
}).strict();


const optionsSchema = z.object({
  userId: z.string().regex(/^\d{1,20}$/),
}).strict();

async function getDiscoverBoostOptions({ uid, payload }) {
  const owned = await requireOwnedPlayer(uid, payload.userId);
  return boostOptions(owned.player);
}

async function purchaseDiscoverBoost({ uid, payload, operationId, rateLimit }) {
  return db.runTransaction(async (tx) => {
    const now = Date.now();
    const ledger = await readOperation(tx, uid, operationId, 'xp_ledger');
    const owned = await getOwnedPlayer(uid, payload.userId, tx);
    if (ledger.data) {
      const receipt = replayBoost(ledger.data, owned.playerId, payload.durationMs, payload.expectedCost, payload.postId);
      if (!receipt) throw new HttpsError('failed-precondition','BOOST_OPERATION_MISMATCH');
      return receipt;
    }
    const rate = await ensureRateLimitTx(tx, uid, 'purchaseDiscoverBoost', rateLimit, now);
    const durationMs = payload.durationMs;
    const quote = boostQuote(owned.player, durationMs, payload.expectedCost, now);
    if (quote.error) throw new HttpsError('failed-precondition',quote.error);
    const cost = quote.cost, xpAfter = quote.xpRemaining;
    const boostRef = db.doc(`discover_boosts/${boostDocumentId(owned.playerId, payload.postId)}`);
    const [boostSnap, postSnap] = await Promise.all([tx.get(boostRef), tx.get(db.doc("posts/" + payload.postId))]);
    const until = boostExpiry(Number(boostSnap.data()?.until) || 0, durationMs, now);
    const videoError = boostVideoError(postSnap.data(), owned.playerId, until);
    if (videoError) throw new HttpsError('failed-precondition', videoError);
    const result = { until, xpRemaining: xpAfter, durationMs, cost, postId: payload.postId };

    tx.set(owned.playerRef, { updatedAt: now }, { merge: true });
    tx.set(boostRef, { userId: owned.playerId, postId: payload.postId, until, updatedAt: now, source: 'xp' }, { merge: true });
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
