'use strict';

const crypto = require('node:crypto');
const {
  ApiError, FieldValue, applyCors, getAdminFirestore, sendJson,
  verifySecureRequest, verifyIdentityAndAppCheck, header,
} = require('./apiSecurity');
const {
  calculateViewXp, isXpEnabled,
  bakuDayKey, bakuWeekKey,
  VIEW_DAILY_LIMIT, writeXpLedgerTx,
} = require('../functions/src/xpEngine');
const { boostOptions, boostQuote, replayBoost, boostExpiry, boostVideoError, boostDocumentId } = require('../functions/src/discoverBoostPolicy');
const { readAllianceXpRanking } = require('../functions/src/xpAllianceRanking');
const { settlePendingReferralsForPlayer } = require('./xpReferralAutomation');

const sha256 = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');
const operationDocId = (uid, operationId) => sha256(String(uid) + ':' + String(operationId)).slice(0, 48);
const USER_ID = /^\d{1,20}$/;
const POST_ID = /^[A-Za-z0-9_-]{1,150}$/;
const MATCH_ID = /^[A-Za-z0-9_-]{1,180}$/;
const burstBuckets = new Map();

function storedXp(player) {
  const value = Number(player?.xp);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 10) / 10 : 0;
}

function assertBurstLimit(uid, action, max = 120) {
  const key = uid + ':' + action;
  const now = Date.now();
  const recent = (burstBuckets.get(key) || []).filter((stamp) => now - stamp < 60_000);
  if (recent.length >= max) throw new ApiError(429, 'RATE_LIMITED');
  recent.push(now);
  burstBuckets.set(key, recent);
  if (burstBuckets.size > 5000) {
    for (const [entryKey, stamps] of burstBuckets) {
      if (!stamps.length || now - stamps[stamps.length - 1] > 120_000) burstBuckets.delete(entryKey);
    }
  }
}

function validatePayload(payload, required, optional = []) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new ApiError(400, 'INVALID_REQUEST');
  const allowed = new Set([...required, ...optional]);
  if (required.some((key) => !Object.prototype.hasOwnProperty.call(payload, key))
    || Object.keys(payload).some((key) => !allowed.has(key))) {
    throw new ApiError(400, 'INVALID_REQUEST');
  }
}

async function recordPostView(req, res, payload) {
  validatePayload(payload, ['userId', 'postId', 'rewardEligible'], ['ownerId']);
  const userId = String(payload.userId || '');
  const postId = String(payload.postId || '');
  if (!USER_ID.test(userId) || !POST_ID.test(postId) || typeof payload.rewardEligible !== 'boolean'
    || (payload.ownerId !== undefined && !USER_ID.test(String(payload.ownerId)))) {
    throw new ApiError(400, 'INVALID_REQUEST');
  }

  const identity = await verifyIdentityAndAppCheck(req);
  const installationId = header(req, 'x-firebase-installation-id').trim();
  if (!/^[A-Za-z0-9_-]{8,200}$/.test(installationId)) throw new ApiError(401, 'AUTH_HEADERS_REQUIRED');
  assertBurstLimit(identity.uid, 'recordPostView', 120);

  const db = getAdminFirestore();
  const now = Date.now();
  const dayKey = bakuDayKey(now);
  const dedupeId = sha256(identity.uid + ':' + userId + ':' + postId + ':' + dayKey).slice(0, 48);
  const dedupeRef = db.doc('post_view_dedup/' + dedupeId);
  const socialEventRef = db.doc('social_counter_events/view-created-' + dedupeId);
  const rewardRef = db.doc('xp_view_rewards/' + dedupeId);
  const playerRef = db.doc('players/' + userId);
  const userRef = db.doc('users/' + userId);
  const postRef = db.doc('posts/' + postId);
  const counterRef = db.doc('xp_view_counters/' + userId + '_' + dayKey);

  const result = await db.runTransaction(async (tx) => {
    const [dedupeSnap, rewardSnap, socialEventSnap, playerSnap, userSnap, postSnap] = await Promise.all([
      tx.get(dedupeRef), tx.get(rewardRef), tx.get(socialEventRef), tx.get(playerRef), tx.get(userRef), tx.get(postRef),
    ]);
    if (rewardSnap.exists) {
      return { recorded: false, duplicate: true, xp: 0 };
    }
    if (!playerSnap.exists || !userSnap.exists || !postSnap.exists) throw new ApiError(404, 'POST_NOT_FOUND');

    const player = playerSnap.data() || {};
    const user = userSnap.data() || {};
    const post = postSnap.data() || {};
    if (player.firebaseUid !== identity.uid || user.firebaseUid !== identity.uid) {
      throw new ApiError(403, 'PROFILE_LINK_MISMATCH');
    }
    if (!player.identityVerifiedAt || player.frozen === true || player.banned === true
      || user.frozen === true || user.banned === true) {
      throw new ApiError(403, 'PROFILE_UNAVAILABLE');
    }
    const postOwnerId = String(post.userId || '');
    if (!USER_ID.test(postOwnerId) || postOwnerId === userId
      || (payload.ownerId && String(payload.ownerId) !== postOwnerId)
      || post.moderationStatus !== 'approved'
      || !['image', 'video'].includes(post.mediaType)) {
      throw new ApiError(409, 'VIEW_NOT_ELIGIBLE');
    }

    const ownerRef = db.doc('users/' + postOwnerId);
    const ownerSnap = await tx.get(ownerRef);
    let award = 0;
    let viewNumber = null;
    let dailyXp = null;
    let xpAfter = storedXp(player);
    let overDailyLimit = false;
    if (payload.rewardEligible) {
      const dailySnap = await tx.get(counterRef);
      const daily = dailySnap.exists ? dailySnap.data() || {} : {};
      const currentDailyViews = Math.max(0, Math.trunc(Number(daily.viewsCount ?? daily.count) || 0));
      viewNumber = currentDailyViews + 1;
      dailyXp = Math.round((Number(daily.earnedXp) || 0) * 10) / 10;
      overDailyLimit = viewNumber > VIEW_DAILY_LIMIT;
      if (!overDailyLimit) {
        award = isXpEnabled(player) ? calculateViewXp(viewNumber) : 0;
        dailyXp = Math.round((dailyXp + award) * 10) / 10;
        xpAfter = storedXp(player) + award;
      } else {
        viewNumber = VIEW_DAILY_LIMIT;
      }
    }

    if (!socialEventSnap.exists) {
      tx.create(socialEventRef, {
        userId: postOwnerId, field: 'viewsReceived', delta: 1,
        createdAt: FieldValue.serverTimestamp(),
      });
      tx.update(postRef, { views: FieldValue.increment(1), lastViewMarker: dedupeId });
      if (ownerSnap.exists) {
        tx.set(ownerRef, { viewsReceived: FieldValue.increment(1), updatedAt: now }, { merge: true });
      }
    }
    if (payload.rewardEligible && !dedupeSnap.exists) {
      tx.create(dedupeRef, {
        viewerId: userId, viewerUid: identity.uid, postId, ownerId: postOwnerId,
        dayKey, createdAt: FieldValue.serverTimestamp(), source: 'post',
      });
    }

    if (payload.rewardEligible) {
      if (overDailyLimit) {
        tx.create(rewardRef, {
          viewerId: userId, viewerUid: identity.uid, postId, ownerId: postOwnerId,
          dayKey, viewNumber: VIEW_DAILY_LIMIT + 1, amount: 0, reason: 'daily_limit_reached',
          createdAt: FieldValue.serverTimestamp(),
        });
        return {
          recorded: true, xp: 0, dailyViews: VIEW_DAILY_LIMIT, dailyXp,
          dayKey, mediaType: post.mediaType, capped: true, shouldCheckReferral: false,
        };
      }
      const reason = !isXpEnabled(player) ? 'xp_mode_disabled'
        : award > 0 ? (post.mediaType === 'image' ? 'image_view' : 'video_view')
          : 'no_reward';
      const response = {
        xp: award, dailyViews: viewNumber, dailyXp, dayKey,
        mediaType: post.mediaType, capped: viewNumber >= VIEW_DAILY_LIMIT,
      };
      tx.create(rewardRef, {
        viewerId: userId, viewerUid: identity.uid, postId, ownerId: postOwnerId,
        dayKey, viewNumber, amount: award, reason, createdAt: FieldValue.serverTimestamp(),
      });
      tx.set(counterRef, {
        playerId: userId, dayKey, viewsCount: viewNumber, earnedXp: dailyXp,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      if (award > 0) tx.update(playerRef, { updatedAt: now });
      const operationId = 'post_image_view_' + dedupeId;
      const ledgerRef = db.doc('xp_ledger/' + operationDocId(identity.uid, operationId));
      if (award > 0) {
        writeXpLedgerTx({
          tx, db, FieldValue, ref: ledgerRef,
          input: {
            uid: identity.uid, playerId: userId,
            name: player.displayName || player.username || player.name || userId,
            allianceId: player.allianceId || '', allianceName: player.allianceName || '',
            operationId, type: post.mediaType === 'video' ? 'video_view' : 'image_view', amount: award, xpAfter,
            source: postId, result: response,
          },
          now,
        });
      }
      return { recorded: true, ...response, xpAfter, shouldCheckReferral: award > 0 && player.hasAppliedReferral === true };
    }
    return { recorded: true, xp: 0, countedForXp: false, shouldCheckReferral: false };
  });

  if (result.shouldCheckReferral) {
    await settlePendingReferralsForPlayer(db, userId, { referred: true }).catch((error) => {
      console.error('[XP referral automation] view reward settlement failed:', error?.message || error);
    });
  }
  const { shouldCheckReferral, ...response } = result;
  return response;
}

async function getDiscoverBoostOptions(req, payload) {
  validatePayload(payload, ['userId']);
  const userId = String(payload.userId || '');
  if (!USER_ID.test(userId)) throw new ApiError(400, 'INVALID_REQUEST');
  const identity = await verifySecureRequest(req, 'getDiscoverBoostOptions', payload, {
    uidLimit: { max: 10, windowMs: 60_000 },
  });
  const db = getAdminFirestore();
  const [playerSnap, userSnap] = await Promise.all([
    db.doc('players/' + userId).get(), db.doc('users/' + userId).get(),
  ]);
  if (!playerSnap.exists || !userSnap.exists
    || playerSnap.data()?.firebaseUid !== identity.uid || userSnap.data()?.firebaseUid !== identity.uid) {
    throw new ApiError(403, 'PROFILE_LINK_MISMATCH');
  }
  const player = playerSnap.data() || {};
  const user = userSnap.data() || {};
  if (player.frozen || player.banned || player.deleted || user.frozen || user.banned || user.deleted) throw new ApiError(403, 'PROFILE_UNAVAILABLE');
  if (!player.identityVerifiedAt) throw new ApiError(409,'PROFILE_NOT_VERIFIED');
  return boostOptions(player);
}

async function purchaseDiscoverBoost(req, payload) {
  validatePayload(payload, ['userId', 'postId', 'durationMs'], ['expectedCost']);
  const postId = payload.postId;
  const userId = String(payload.userId || '');
  const durationMs = payload.durationMs;
  const expectedCost = payload.expectedCost;
  if (!USER_ID.test(userId) || typeof postId !== 'string' || !/^[A-Za-z0-9_-]{1,150}$/.test(postId) || !Number.isSafeInteger(durationMs) || durationMs < 10_000 || durationMs > 15 * 60_000 || (expectedCost !== undefined && (!Number.isSafeInteger(expectedCost) || expectedCost <= 0))) {
    throw new ApiError(400, 'INVALID_REQUEST');
  }
  const identity = await verifySecureRequest(req, 'purchaseDiscoverBoost', payload, {
    requireIdempotency: true, uidLimit: { max: 5, windowMs: 60_000 },
  });
  const db = getAdminFirestore();
  const operationId = identity.operationId;
  const ledgerRef = db.doc('xp_ledger/' + operationDocId(identity.uid, operationId));
  const playerRef = db.doc('players/' + userId);
  const userRef = db.doc('users/' + userId);
  const boostRef = db.doc('discover_boosts/' + boostDocumentId(userId, postId));

  return db.runTransaction(async (tx) => {
    const [ledgerSnap, playerSnap, userSnap, boostSnap, postSnap] = await Promise.all([
      tx.get(ledgerRef), tx.get(playerRef), tx.get(userRef), tx.get(boostRef), tx.get(db.doc("posts/" + postId)),
    ]);

    if (!playerSnap.exists || !userSnap.exists
      || playerSnap.data()?.firebaseUid !== identity.uid || userSnap.data()?.firebaseUid !== identity.uid) {
      throw new ApiError(403, 'PROFILE_LINK_MISMATCH');
    }
    const player = playerSnap.data() || {};
    if (ledgerSnap.exists) {
      const receipt = replayBoost(ledgerSnap.data(), userId, durationMs, expectedCost, postId);
      if (!receipt) throw new ApiError(409,'BOOST_OPERATION_MISMATCH');
      return receipt;
    }
    if (!player.identityVerifiedAt) throw new ApiError(409, 'PROFILE_NOT_VERIFIED');
    const user = userSnap.data() || {};
    if (player.frozen || player.banned || player.deleted || user.frozen || user.banned || user.deleted) throw new ApiError(403, 'PROFILE_UNAVAILABLE');
    const now = Date.now();
    const quote = boostQuote(player, durationMs, expectedCost, now);
    if (quote.error) throw new ApiError(409, quote.error);
    const cost = quote.cost, xpAfter = quote.xpRemaining;
    const existingUntil = Number(boostSnap.data()?.until) || 0;
    const until = boostExpiry(existingUntil, durationMs, now);
    const videoError = boostVideoError(postSnap.data(), userId, until);
    if (videoError) throw new ApiError(409, videoError);
    const result = { until, xpRemaining: xpAfter, durationMs, cost, postId };
    tx.update(playerRef, { updatedAt: now });
    tx.set(boostRef, { userId, postId, until, updatedAt: now, source: 'xp' }, { merge: true });
    writeXpLedgerTx({
      tx, db, FieldValue, ref: ledgerRef,
      input: {
        uid: identity.uid, playerId: userId,
        name: player.displayName || player.username || player.name || userId,
        allianceId: player.allianceId || '', allianceName: player.allianceName || '',
        operationId, type: 'discover_boost_purchase', amount: -cost,
        xpAfter, source: 'discover_' + durationMs + 'ms', result,
      },
      now,
    });
    return result;
  });
}

async function settleArenaMatchXp(req, payload, authenticatedIdentity) {
  validatePayload(payload, ['matchId']);
  const matchId = String(payload.matchId || '');
  if (!MATCH_ID.test(matchId)) throw new ApiError(400, 'INVALID_REQUEST');
  const identity = authenticatedIdentity || await verifyIdentityAndAppCheck(req);
  if (!authenticatedIdentity) {
    const installationId = header(req, 'x-firebase-installation-id').trim();
    if (!/^[A-Za-z0-9_-]{8,200}$/.test(installationId)) throw new ApiError(401, 'AUTH_HEADERS_REQUIRED');
    assertBurstLimit(identity.uid, 'settleArenaMatchXp', 120);
  }

  const db = getAdminFirestore();
  const { processArenaMatchXp } = require('../functions/src/arenaSettlement');
  const result = await processArenaMatchXp({ db, FieldValue, matchId, uid: identity.uid, error: (status,code) => new ApiError(status,code) });
  for (const playerId of result.referralCandidates) {
    await settlePendingReferralsForPlayer(db, playerId, { referred: true }).catch(error => {
      console.error('[XP referral automation] battle settlement failed:', error?.message || error);
    });
  }
  return { matchId, settledTicks: result.settledTicks };
}

let arenaEngineCache = null;
function getArenaEngine() {
  if (arenaEngineCache) return arenaEngineCache;
  try {
    // Execute the exact combat engine used by the app inside the trusted Vercel
    // Node function. The client only submits a card choice, never damage or score.
    require('tsx/cjs');
    arenaEngineCache = {
      applyArenaCardPlay: require('../app/game/arena/match/loadout.ts').applyArenaCardPlay,
      chooseOfflineArenaMove: require('../app/game/arena/match/offlineAi.ts').chooseOfflineArenaMove,
      serverActiveUsers: require('../app/game/arena/match/effects/engine.ts').serverActiveUsers,
      emptyArenaEffects: require('../app/game/arena/match/effects/types.ts').emptyArenaEffects,
      publicAuditCardId: require('../app/game/arena/match/effects/interaction.ts').publicAuditCardId,
      advanceMatchTurn: require('../app/game/arena/match/turnOrder.ts').advanceMatchTurn,
      officialArenaFinishReason: require('../app/game/arena/match/completion.ts').officialArenaFinishReason,
      applyArenaMatchCompletion: require('../app/game/arena/match/completion.ts').applyArenaMatchCompletion,
    };
    return arenaEngineCache;
  } catch (error) {
    console.error('[Arena move API] combat engine load failed:', error?.message || error);
    throw new ApiError(503, 'ARENA_ENGINE_UNAVAILABLE');
  }
}

function writeArenaMoveAudit(tx, db, before, after, playerId, actorPlayerId, cardId, mode, actionId, now) {
  const engine = getArenaEngine();
  const hidden = Boolean(after.effects?.lastPlay?.hidden);
  const opponentId = Array.isArray(before.homePlayerIds) && before.homePlayerIds.includes(playerId)
    ? before.awayPlayerIds.find((id) => typeof id === 'string' && id) || ''
    : before.homePlayerIds.find((id) => typeof id === 'string' && id) || '';
  const beforeUses = before.loadouts?.[playerId]?.cards?.find((card) => card.cardId === cardId)?.remaining ?? 0;
  const afterUses = after.loadouts?.[playerId]?.cards?.find((card) => card.cardId === cardId)?.remaining ?? 0;
  tx.set(db.doc('arena_matches/' + before.matchId + '/audit/' + actionId), {
    matchId: before.matchId,
    playerId,
    actorPlayerId,
    cardId: engine.publicAuditCardId(cardId, hidden),
    mode: hidden ? null : mode ?? null,
    timestamp: now,
    energyBefore: before.players?.[playerId]?.energy ?? 0,
    energyAfter: after.players?.[playerId]?.energy ?? 0,
    usesBefore: beforeUses,
    usesAfter: afterUses,
    effectType: hidden ? 'Gizli kart' : after.effects?.lastSummary || '',
    damage: after.effects?.lastPlay?.damage ?? 0,
    targetPlayer: opponentId,
    result: hidden ? 'Gizli kart' : after.effects?.lastSummary || '',
    actionId,
    events: after.effects?.lastEvents ?? ['CARD_PLAYED', 'CARD_EFFECT_FINALIZED'],
  }, { merge: true });
}

function writeArenaFinalReceipt(tx, db, match, now) {
  const result = match.result;
  if (!result || result.status !== 'COMPLETED') return;
  const base = 'arena_matches/' + match.matchId;
  tx.set(db.doc(base + '/result/final'), { ...result, type:'BATTLE_COMPLETED', eventType:'BATTLE_COMPLETED',
    timestamp:now, participantIds:match.participantIds || [] }, {merge:true});
  tx.set(db.doc(base + '/audit/' + result.resultId), {
    matchId:match.matchId,playerId:match.createdBy,cardId:'',timestamp:now,energyBefore:0,energyAfter:0,
    usesBefore:0,usesAfter:0,effectType:'BATTLE_COMPLETED',damage:result.finalDamage,
    actionId:result.resultId,result:'BATTLE_COMPLETED',
  }, {merge:true});
}
async function playArenaCard(req, payload) {
  validatePayload(payload, ['matchId', 'playerId', 'cardId', 'actionId'], ['mode']);
  const matchId = String(payload.matchId || '');
  const playerId = String(payload.playerId || '');
  const cardId = String(payload.cardId || '');
  const actionId = String(payload.actionId || '');
  if (!MATCH_ID.test(matchId) || !USER_ID.test(playerId)
    || !/^[A-Za-z0-9_-]{1,64}$/.test(cardId)
    || !/^[A-Za-z0-9_-]{8,64}$/.test(actionId)) {
    throw new ApiError(400, 'INVALID_REQUEST');
  }

  const identity = await verifySecureRequest(req, 'playArenaCard', payload, {
    requireIdempotency: true,
    uidLimit: { max: 60, windowMs: 60_000 },
  });
  const db = getAdminFirestore();
  const matchRef = db.doc('arena_matches/' + matchId);
  const proofRef = db.doc('solo_arena_matches/' + matchId);
  const engine = getArenaEngine();
  const now = Date.now();

  const result = await db.runTransaction(async (tx) => {
    const [matchSnap, proofSnap] = await Promise.all([tx.get(matchRef), tx.get(proofRef)]);
    if (!matchSnap.exists || !proofSnap.exists) throw new ApiError(404, 'MATCH_NOT_FOUND');
    const raw = matchSnap.data() || {};
    const proof = proofSnap.data() || {};
    if (raw.matchType !== 'solo_random' || raw.gameMode !== '1v1') {
      throw new ApiError(409, 'MATCH_MODE_NOT_SUPPORTED');
    }

    const authUids = Array.isArray(proof.authUids) ? proof.authUids : [];
    const playerIds = Array.isArray(proof.playerIds) ? proof.playerIds : [];
    const authIndex = authUids.findIndex((uid) => uid === identity.uid);
    if (authIndex < 0 || playerIds[authIndex] !== playerId) {
      throw new ApiError(403, 'MATCH_ACCESS_DENIED');
    }
    const homeId = String((raw.homePlayerIds || []).find((id) => typeof id === 'string' && id) || '');
    const awayId = String((raw.awayPlayerIds || []).find((id) => typeof id === 'string' && id) || '');
    if (!USER_ID.test(homeId) || !USER_ID.test(awayId)
      || playerIds[0] !== homeId || playerIds[1] !== awayId) {
      throw new ApiError(409, 'MATCH_PROOF_INVALID');
    }
    const offlineOpponentId = String(raw.offlineOpponentId || '');
    if (offlineOpponentId && (
      authIndex !== 0 || proof.offlineOpponentId !== offlineOpponentId
      || playerId !== homeId || offlineOpponentId !== awayId
    )) {
      throw new ApiError(403, 'MATCH_ACCESS_DENIED');
    }

    const [playerSnap, userSnap] = await Promise.all([
      tx.get(db.doc('players/' + playerId)),
      tx.get(db.doc('users/' + playerId)),
    ]);
    const player = playerSnap.exists ? playerSnap.data() || {} : {};
    const user = userSnap.exists ? userSnap.data() || {} : {};
    if (!playerSnap.exists || !userSnap.exists
      || player.firebaseUid !== identity.uid || user.firebaseUid !== identity.uid
      || player.banned === true || player.frozen === true
      || user.banned === true || user.frozen === true) {
      throw new ApiError(403, 'PROFILE_UNAVAILABLE');
    }

    const match = {
      ...raw,
      matchId,
      effects: { ...engine.emptyArenaEffects(), ...(raw.effects || {}) },
      scoreHistory: Array.isArray(raw.scoreHistory) ? raw.scoreHistory : [],
      usedActionIds: raw.usedActionIds && typeof raw.usedActionIds === 'object' ? raw.usedActionIds : {},
      sideScores: {
        home: Math.max(0, Math.trunc(Number(raw.sideScores?.home) || 0)),
        away: Math.max(0, Math.trunc(Number(raw.sideScores?.away) || 0)),
      },
    };
    if (match.status !== 'active' || match.phase !== 'combat') throw new ApiError(409, 'MATCH_NOT_ACTIVE');
    if (match.currentTurn !== playerId) throw new ApiError(409, 'NOT_YOUR_TURN');
    if (match.usedActionIds[actionId] === true) return match;

    let next;
    try {
      const opponentSide = match.players[playerId]?.side === 'home' ? 'away' : 'home';
      next = engine.applyArenaCardPlay({
        match,
        playerId,
        cardId,
        actionId,
        serverNow: now,
        mode: payload.mode,
        activeUsers: engine.serverActiveUsers(match, {}, opponentSide),
      });
    } catch (error) {
      throw new ApiError(409, 'ARENA_MOVE_REJECTED', error?.message || 'ARENA_MOVE_REJECTED');
    }
    writeArenaMoveAudit(tx, db, match, next, playerId, playerId, cardId, payload.mode, actionId, now);

    if (offlineOpponentId && next.status === 'active' && next.currentTurn === offlineOpponentId) {
      const aiMove = engine.chooseOfflineArenaMove(next, offlineOpponentId);
      if (aiMove) {
        const aiActionId = 'ai_' + crypto.createHash('sha256')
          .update(matchId + ':' + next.turnSeq + ':' + offlineOpponentId)
          .digest('hex').slice(0, 40);
        const beforeAi = next;
        try {
          next = engine.applyArenaCardPlay({
            match: beforeAi,
            playerId: offlineOpponentId,
            cardId: aiMove.cardId,
            actionId: aiActionId,
            serverNow: now,
            mode: aiMove.mode,
            activeUsers: engine.serverActiveUsers(beforeAi, {}, 'home'),
          });
        } catch (error) {
          throw new ApiError(409, 'OFFLINE_AI_MOVE_REJECTED', error?.message || 'OFFLINE_AI_MOVE_REJECTED');
        }
        writeArenaMoveAudit(tx, db, beforeAi, next, offlineOpponentId, 'SERVER_AI', aiMove.cardId, aiMove.mode, aiActionId, now);
      } else {
        next = engine.advanceMatchTurn(next, now);
      }
    }

    if (raw.xpSettlementVersion === 2 && engine.officialArenaFinishReason(next)) {
      next = engine.applyArenaMatchCompletion(next, now);
      writeArenaFinalReceipt(tx, db, next, now);
    }
    tx.update(matchRef, next);
    return next;
  });
  if (result.scoreHistory?.length) {
    await settleArenaMatchXp(req, { matchId }, identity).catch(error =>
      console.error('[Arena XP] server settlement retry required:', error?.code || error?.message));
  }
  return result;
}

async function completeSoloArenaXp(req, payload) {
  validatePayload(payload, ['matchId']);
  const matchId = String(payload.matchId || '');
  if (!MATCH_ID.test(matchId)) throw new ApiError(400, 'INVALID_REQUEST');
  const identity = await verifySecureRequest(req, 'completeSoloArenaXp', payload, { uidLimit: { max: 20, windowMs: 60_000 } });
  const db = getAdminFirestore(), engine = getArenaEngine();
  const ref = db.doc('arena_matches/' + matchId), proofRef = db.doc('solo_arena_matches/' + matchId);
  const match = await db.runTransaction(async tx => {
    const [snapshot, proof] = await Promise.all([tx.get(ref),tx.get(proofRef)]);
    const m = snapshot.data();
    if (!m || !proof.exists || !proof.data().authUids?.includes(identity.uid)) throw new ApiError(403,'MATCH_ACCESS_DENIED');
    if (m.matchType !== 'solo_random' || m.gameMode !== '1v1' || m.xpSettlementVersion !== 2) throw new ApiError(409,'MATCH_MODE_NOT_SUPPORTED');
    if (m.status === 'closed') return m;
    if (!engine.officialArenaFinishReason(m)) throw new ApiError(409,'MATCH_NOT_ACTIVE');
    const now=Date.now();
    const next = engine.applyArenaMatchCompletion(m,now);
    writeArenaFinalReceipt(tx,db,next,now);
    tx.update(ref,next);
    return next;
  });
  await settleArenaMatchXp(req,{matchId},identity);
  return match;
}

module.exports = async function xpApiHandler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  }
  const action = String(req.query?.action || '');
  try {
    const payload = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    let result;
    if (action === 'getAllianceXpRanking') {
      validatePayload(payload, []);
      await verifySecureRequest(req, action, payload, { uidLimit: { max: 20, windowMs: 60_000 } });
      const weekKey = bakuWeekKey();
      result = { weekKey, rows: await readAllianceXpRanking(getAdminFirestore(), weekKey) };
    }
    else if (action === 'recordPostView') result = await recordPostView(req, res, payload);
    else if (action === 'getDiscoverBoostOptions') {
      result = await getDiscoverBoostOptions(req, payload);
    } else if (action === 'purchaseDiscoverBoost') result = await purchaseDiscoverBoost(req, payload);
    else if (action === 'settleArenaMatchXp') result = await settleArenaMatchXp(req, payload);
    else if (action === 'completeSoloArenaXp') result = await completeSoloArenaXp(req, payload);
    else if (action === 'playArenaCard') result = await playArenaCard(req, payload);
    else throw new ApiError(400, 'INVALID_XP_ACTION');
    return sendJson(res, 200, result);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const known = new Set([
      'AUTH_HEADERS_REQUIRED', 'AUTH_TOKEN_INVALID', 'APP_CHECK_INVALID', 'APP_CHECK_PROJECT_MISMATCH',
      'AUTH_OR_APP_CHECK_REQUIRED', 'FIREBASE_SERVICE_ACCOUNT_MISSING', 'FIREBASE_SERVICE_ACCOUNT_INVALID',
      'FIREBASE_SERVICE_ACCOUNT_PROJECT_MISMATCH', 'FIREBASE_AUTH_VERIFIER_UNAVAILABLE',
      'RATE_LIMITED', 'SECURITY_CONFIGURATION_MISSING', 'INVALID_REQUEST', 'PROFILE_LINK_MISMATCH',
      'PROFILE_NOT_VERIFIED', 'PROFILE_UNAVAILABLE', 'POST_NOT_FOUND', 'VIEW_NOT_ELIGIBLE',
      'XP_MODE_DISABLED', 'BOOST_DURATION_INVALID', 'BOOST_PRICE_CHANGED', 'BOOST_OPERATION_MISMATCH', 'BOOST_VIDEO_INVALID', 'BOOST_VIDEO_EXPIRES', 'INSUFFICIENT_XP', 'MATCH_NOT_FOUND',
      'MATCH_ACCESS_DENIED', 'MATCH_PROOF_INVALID', 'MATCH_MODE_NOT_SUPPORTED',
      'MATCH_NOT_ACTIVE', 'NOT_YOUR_TURN', 'ARENA_MOVE_REJECTED', 'OFFLINE_AI_MOVE_REJECTED',
      'ARENA_ENGINE_UNAVAILABLE',
    ]);
    const code = known.has(error.code) ? error.code : 'XP_SERVER_UNAVAILABLE';
    if (status >= 500) console.error('[XP Vercel API] request failed:', error?.message || error);
    return sendJson(res, status, { error: code });
  }
};
