'use strict';

const crypto = require('node:crypto');
const {
  ApiError, FieldValue, applyCors, getAdminFirestore, sendJson,
  verifySecureRequest, verifyIdentityAndAppCheck, header,
} = require('./apiSecurity');
const {
  calculateViewXp, isXpEnabled, isVipBoostRate,
  calculateDamageTransfer, bakuDayKey, bakuWeekKey,
  BOOST_STANDARD_SECONDS_PER_100_XP, BOOST_VIP_SECONDS_PER_100_XP,
  VIEW_DAILY_LIMIT, writeXpLedgerTx,
} = require('../functions/src/xpEngine');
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
      if (award > 0) tx.update(playerRef, { xp: xpAfter, updatedAt: now });
      const operationId = 'post_image_view_' + dedupeId;
      const ledgerRef = db.doc('xp_ledger/' + operationDocId(identity.uid, operationId));
      if (award > 0) {
        writeXpLedgerTx({
          tx, db, FieldValue, ref: ledgerRef,
          input: {
            uid: identity.uid, playerId: userId,
            name: player.displayName || player.username || player.name || userId,
            allianceId: player.allianceId || '', allianceName: player.allianceName || '',
            operationId, type: 'image_view', amount: award, xpAfter,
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
  const vip = isVipBoostRate(player, Date.now());
  const unitSeconds = vip ? BOOST_VIP_SECONDS_PER_100_XP : BOOST_STANDARD_SECONDS_PER_100_XP;
  const seconds = vip ? [15, 30, 45, 60, 120, 180, 240, 300] : [10, 20, 30, 60, 120, 180, 240, 300];
  return {
    isVip: vip,
    xpModeEnabled: isXpEnabled(player),
    options: seconds.map((durationSeconds) => ({
      durationMs: durationSeconds * 1000,
      cost: (durationSeconds / unitSeconds) * 100,
      label: durationSeconds < 60 ? durationSeconds + ' saniyə' : (durationSeconds / 60) + ' dəqiqə',
    })),
  };
}

async function purchaseDiscoverBoost(req, payload) {
  validatePayload(payload, ['userId', 'durationMs']);
  const userId = String(payload.userId || '');
  const durationMs = Number(payload.durationMs);
  if (!USER_ID.test(userId) || !Number.isSafeInteger(durationMs) || durationMs < 10_000 || durationMs > 15 * 60_000) {
    throw new ApiError(400, 'INVALID_REQUEST');
  }
  const identity = await verifySecureRequest(req, 'purchaseDiscoverBoost', payload, {
    requireIdempotency: true, uidLimit: { max: 5, windowMs: 60_000 },
  });
  const db = getAdminFirestore();
  const now = Date.now();
  const operationId = identity.operationId;
  const ledgerRef = db.doc('xp_ledger/' + operationDocId(identity.uid, operationId));
  const playerRef = db.doc('players/' + userId);
  const userRef = db.doc('users/' + userId);
  const boostRef = db.doc('discover_boosts/' + userId);

  return db.runTransaction(async (tx) => {
    const [ledgerSnap, playerSnap, userSnap, boostSnap] = await Promise.all([
      tx.get(ledgerRef), tx.get(playerRef), tx.get(userRef), tx.get(boostRef),
    ]);
    if (ledgerSnap.exists) return ledgerSnap.data()?.result || {};
    if (!playerSnap.exists || !userSnap.exists
      || playerSnap.data()?.firebaseUid !== identity.uid || userSnap.data()?.firebaseUid !== identity.uid) {
      throw new ApiError(403, 'PROFILE_LINK_MISMATCH');
    }
    const player = playerSnap.data() || {};
    if (!player.identityVerifiedAt) throw new ApiError(409, 'PROFILE_NOT_VERIFIED');
    if (player.frozen === true || player.banned === true || userSnap.data()?.frozen === true || userSnap.data()?.banned === true) {
      throw new ApiError(403, 'PROFILE_UNAVAILABLE');
    }
    if (!isXpEnabled(player)) throw new ApiError(409, 'XP_MODE_DISABLED');

    const balance = storedXp(player);
    const vip = isVipBoostRate(player, now);
    const secondsPerHundredXp = vip ? BOOST_VIP_SECONDS_PER_100_XP : BOOST_STANDARD_SECONDS_PER_100_XP;
    const unitMs = secondsPerHundredXp * 1000;
    if (durationMs % unitMs !== 0) {
      throw new ApiError(400, 'BOOST_DURATION_INVALID', 'Boost duration must be a valid unit for this account.');
    }
    const cost = (durationMs / unitMs) * 100;
    if (balance < cost) throw new ApiError(409, 'INSUFFICIENT_XP');

    const existingUntil = boostSnap.exists ? Number(boostSnap.data()?.until) : 0;
    const until = Math.max(now, Number.isFinite(existingUntil) ? existingUntil : 0) + durationMs;
    const xpAfter = balance - cost;
    const result = { until, xpRemaining: xpAfter, durationMs, cost };
    tx.update(playerRef, { xp: xpAfter, updatedAt: now });
    tx.set(boostRef, { userId, until, updatedAt: now, source: 'xp' }, { merge: true });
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

function playerForSide(match, side) {
  const ids = side === 'home' ? match.homePlayerIds : match.awayPlayerIds;
  return Array.isArray(ids) ? String(ids.find((id) => typeof id === 'string' && id) || '') : '';
}

async function settleArenaMatchXp(req, payload) {
  validatePayload(payload, ['matchId']);
  const matchId = String(payload.matchId || '');
  if (!MATCH_ID.test(matchId)) throw new ApiError(400, 'INVALID_REQUEST');
  const identity = await verifyIdentityAndAppCheck(req);
  const installationId = header(req, 'x-firebase-installation-id').trim();
  if (!/^[A-Za-z0-9_-]{8,200}$/.test(installationId)) throw new ApiError(401, 'AUTH_HEADERS_REQUIRED');
  assertBurstLimit(identity.uid, 'settleArenaMatchXp', 120);

  const db = getAdminFirestore();
  const matchRef = db.doc('arena_matches/' + matchId);
  const proofRef = db.doc('solo_arena_matches/' + matchId);
  const stateRef = db.doc('arena_xp_settlement_state/' + matchId);
  const [matchSnap, proofSnap, stateSnap] = await Promise.all([
    matchRef.get(), proofRef.get(), stateRef.get(),
  ]);
  if (!matchSnap.exists || !proofSnap.exists) throw new ApiError(404, 'MATCH_NOT_FOUND');
  const match = matchSnap.data() || {};
  const proof = proofSnap.data() || {};
  // Offline AI defense matches are sparring simulations: neither the
  // attacker nor the offline defender gains or loses XP. Keep this guard aligned
  // with the Firebase arena reward handler and the matchmaking UI.
  if (match.offlineOpponentId || proof.offlineOpponentId) return { matchId, settledTicks: 0 };
  if (match.matchType !== 'solo_random' || match.gameMode !== '1v1') return { matchId, settledTicks: 0 };
  if (!Array.isArray(proof.authUids) || !proof.authUids.includes(identity.uid)) {
    throw new ApiError(403, 'MATCH_ACCESS_DENIED');
  }
  const homeId = playerForSide(match, 'home');
  const awayId = playerForSide(match, 'away');
  if (!USER_ID.test(homeId) || !USER_ID.test(awayId) || homeId === awayId
    || JSON.stringify(proof.playerIds) !== JSON.stringify([homeId, awayId])) {
    throw new ApiError(409, 'MATCH_PROOF_INVALID');
  }

  const history = Array.isArray(match.scoreHistory) ? match.scoreHistory : [];
  const historyEntries = history.map((tickValue, index) => {
    const tick = tickValue || {};
    const score = Math.max(0, Math.trunc(Number(tick.score) || 0));
    const side = tick.side === 'home' || tick.side === 'away' ? tick.side : null;
    const tickAt = Number(tick.at) || Number(match.updatedAt) || Date.now();
    const legacyTickKey = side && score > 0
      ? sha256(matchId + ':' + tickAt + ':' + side + ':' + score + ':' + (tick.id || '')).slice(0, 32)
      : '';
    const tickKey = side && score > 0
      ? sha256(matchId + ':' + tickAt + ':' + side + ':' + score + ':' + (tick.id || 'legacy-' + index)).slice(0, 32)
      : '';
    return { tick, index, score, side, tickAt, tickKey, legacyTickKey };
  });

  const state = stateSnap.exists ? stateSnap.data() || {} : {};
  const lastProcessedKey = String(state.lastProcessedTickKey || '');
  const lastProcessedIndex = historyEntries.findIndex((entry) => entry.tickKey === lastProcessedKey || entry.legacyTickKey === lastProcessedKey);
  let startIndex = 0;
  if (lastProcessedIndex >= 0) {
    startIndex = lastProcessedIndex + 1;
  } else if (stateSnap.exists && Number(state.lastProcessedAt) > 0) {
    const lastProcessedAt = Number(state.lastProcessedAt);
    const firstNewIndex = historyEntries.findIndex((entry) => entry.tickAt > lastProcessedAt);
    if (firstNewIndex >= 0) startIndex = firstNewIndex;
    else if (historyEntries.length && historyEntries[historyEntries.length - 1].tickAt >= lastProcessedAt) {
      startIndex = historyEntries.length - 1;
    } else {
      startIndex = historyEntries.length;
    }
  }

  let settledTicks = 0;
  const referralCandidates = new Set();
  for (let cursor = startIndex; cursor < historyEntries.length; cursor += 1) {
    const entry = historyEntries[cursor];
    const { tick, index, score, side, tickAt, tickKey, legacyTickKey } = entry;
    if (!tickKey || !side || score <= 0) continue;

    const attackerId = side === 'home' ? homeId : awayId;
    const defenderId = side === 'home' ? awayId : homeId;
    const attackerUid = String((side === 'home' ? proof.authUids[0] : proof.authUids[1]) || '');
    const defenderUid = String((side === 'home' ? proof.authUids[1] : proof.authUids[0]) || '');
    if (!attackerUid || !defenderUid || attackerUid === defenderUid) continue;

    const processedRef = db.doc('arena_xp_processed/' + matchId + '_' + tickKey);
    const legacyProcessedRef = db.doc('arena_xp_processed/' + matchId + '_' + legacyTickKey);
    const operationId = 'arena_damage_' + matchId + '_' + tickKey;
    const legacyOperationId = 'arena_damage_' + matchId + '_' + legacyTickKey;
    const attackerLedgerRef = db.doc('xp_ledger/' + operationDocId(attackerUid, operationId + '_in'));
    const defenderLedgerRef = db.doc('xp_ledger/' + operationDocId(defenderUid, operationId + '_out'));
    const legacyAttackerLedgerRef = db.doc('xp_ledger/' + operationDocId(attackerUid, legacyOperationId + '_in'));
    const legacyDefenderLedgerRef = db.doc('xp_ledger/' + operationDocId(defenderUid, legacyOperationId + '_out'));
    const attackerRef = db.doc('players/' + attackerId);
    const defenderRef = db.doc('players/' + defenderId);
    const attackerUserRef = db.doc('users/' + attackerId);
    const defenderUserRef = db.doc('users/' + defenderId);
    const eventAt = tickAt || Date.now();

    const settled = await db.runTransaction(async (tx) => {
      const [stateSnapNow, processedSnap, legacyProcessedSnap] = await Promise.all([
        tx.get(stateRef), tx.get(processedRef), tx.get(legacyProcessedRef),
      ]);
      const currentState = stateSnapNow.exists ? stateSnapNow.data() || {} : {};
      const currentKey = String(currentState.lastProcessedTickKey || '');
      const currentIndex = historyEntries.findIndex((item) => item.tickKey === currentKey || item.legacyTickKey === currentKey);
      const stateAlreadyAhead = currentIndex >= index
        || (currentIndex < 0 && Number(currentState.lastProcessedAt) > eventAt);
      if (stateAlreadyAhead) return false;

      if (processedSnap.exists) {
        tx.set(stateRef, {
          lastProcessedTickKey: tickKey, lastProcessedAt: eventAt,
          lastProcessedIndex: index, updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        return false;
      }

      if (legacyProcessedSnap.exists) {
        tx.create(processedRef, {
          matchId, tickKey, index, amount: 0, reason: 'legacy_tick_already_processed',
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.set(stateRef, {
          lastProcessedTickKey: tickKey, lastProcessedAt: eventAt,
          lastProcessedIndex: index, updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        return true;
      }

      const [attackerSnap, defenderSnap, attackerUserSnap, defenderUserSnap, attackerLedgerSnap, defenderLedgerSnap,
        legacyAttackerLedgerSnap, legacyDefenderLedgerSnap] = await Promise.all([
        tx.get(attackerRef), tx.get(defenderRef), tx.get(attackerUserRef), tx.get(defenderUserRef),
        tx.get(attackerLedgerRef), tx.get(defenderLedgerRef), tx.get(legacyAttackerLedgerRef), tx.get(legacyDefenderLedgerRef),
      ]);
      if (!attackerSnap.exists || !defenderSnap.exists || !attackerUserSnap.exists || !defenderUserSnap.exists) {
        tx.create(processedRef, {
          matchId, tickKey, index, amount: 0, reason: 'player_missing',
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.set(stateRef, {
          lastProcessedTickKey: tickKey, lastProcessedAt: eventAt,
          lastProcessedIndex: index, updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        return true;
      }
      if (attackerLedgerSnap.exists || defenderLedgerSnap.exists || legacyAttackerLedgerSnap.exists || legacyDefenderLedgerSnap.exists) {
        tx.create(processedRef, {
          matchId, tickKey, index, amount: 0, reason: 'ledger_already_exists',
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.set(stateRef, {
          lastProcessedTickKey: tickKey, lastProcessedAt: eventAt,
          lastProcessedIndex: index, updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        return true;
      }

      const attacker = attackerSnap.data() || {};
      const defender = defenderSnap.data() || {};
      const attackerUser = attackerUserSnap.data() || {};
      const defenderUser = defenderUserSnap.data() || {};
      const linked = attacker.firebaseUid === attackerUid && defender.firebaseUid === defenderUid
        && attackerUser.firebaseUid === attackerUid && defenderUser.firebaseUid === defenderUid;
      const eligible = linked
        && isXpEnabled(attacker) && isXpEnabled(defender)
        && attacker.banned !== true && defender.banned !== true
        && attacker.frozen !== true && defender.frozen !== true
        && attackerUser.banned !== true && defenderUser.banned !== true
        && attackerUser.frozen !== true && defenderUser.frozen !== true;
      const transfer = calculateDamageTransfer(score, storedXp(defender), eligible);
      const sharedAllianceId = String(attacker.allianceId || '').trim();
      const sameAlliance = Boolean(sharedAllianceId && sharedAllianceId === String(defender.allianceId || '').trim());
      const attackerAfter = storedXp(attacker) + transfer;
      const defenderAfter = storedXp(defender) - transfer;

      if (transfer > 0) {
        tx.update(attackerRef, { xp: attackerAfter, updatedAt: eventAt });
        tx.update(defenderRef, { xp: defenderAfter, updatedAt: eventAt });
        writeXpLedgerTx({
          tx, db, FieldValue, ref: attackerLedgerRef,
          input: {
            uid: attackerUid, playerId: attackerId,
            name: attacker.displayName || attacker.username || attacker.name || attackerId,
            allianceId: attacker.allianceId || '', allianceName: attacker.allianceName || '',
            skipAllianceAggregation: sameAlliance,
            operationId: operationId + '_in', type: 'solo_arena_damage_in',
            amount: transfer, xpAfter: attackerAfter, source: matchId,
            result: { matchId, tickIndex: index, damage: score, transfer },
          },
          now: eventAt,
        });
        writeXpLedgerTx({
          tx, db, FieldValue, ref: defenderLedgerRef,
          input: {
            uid: defenderUid, playerId: defenderId,
            name: defender.displayName || defender.username || defender.name || defenderId,
            allianceId: defender.allianceId || '', allianceName: defender.allianceName || '',
            skipAllianceAggregation: sameAlliance,
            operationId: operationId + '_out', type: 'solo_arena_damage_out',
            amount: -transfer, xpAfter: defenderAfter, source: matchId,
            result: { matchId, tickIndex: index, damage: score, transfer },
          },
          now: eventAt,
        });
        if (sameAlliance && /^[A-Za-z0-9_-]{1,128}$/.test(sharedAllianceId)) {
          const weekKey = bakuWeekKey(eventAt);
          tx.set(db.doc('xp_leaderboard_weekly/' + weekKey + '/entries/' + sharedAllianceId), {
            allianceId: sharedAllianceId,
            name: String(attacker.allianceName || defender.allianceName || sharedAllianceId).slice(0, 64),
            score: FieldValue.increment(0),
            earnedXp: FieldValue.increment(transfer),
            lostXp: FieldValue.increment(transfer),
            weekKey,
            updatedAt: FieldValue.serverTimestamp(),
          }, { merge: true });
        }
        if (attacker.hasAppliedReferral === true) referralCandidates.add(attackerId);
      }
      tx.create(processedRef, {
        matchId, tickKey, index, attackerPlayerId: attackerId, defenderPlayerId: defenderId,
        amount: transfer, damage: score, reason: transfer > 0 ? 'settled' : 'not_eligible_or_empty_balance',
        createdAt: FieldValue.serverTimestamp(),
      });
      tx.set(stateRef, {
        lastProcessedTickKey: tickKey, lastProcessedAt: eventAt,
        lastProcessedIndex: index, updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      return true;
    });
    if (settled) settledTicks += 1;
  }

  for (const playerId of referralCandidates) {
    await settlePendingReferralsForPlayer(db, playerId, { referred: true }).catch((error) => {
      console.error('[XP referral automation] battle settlement failed:', error?.message || error);
    });
  }
  return { matchId, settledTicks };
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

  return db.runTransaction(async (tx) => {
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

    tx.update(matchRef, next);
    return next;
  });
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
    if (action === 'recordPostView') result = await recordPostView(req, res, payload);
    else if (action === 'getDiscoverBoostOptions') {
      result = await getDiscoverBoostOptions(req, payload);
    } else if (action === 'purchaseDiscoverBoost') result = await purchaseDiscoverBoost(req, payload);
    else if (action === 'settleArenaMatchXp') result = await settleArenaMatchXp(req, payload);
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
      'XP_MODE_DISABLED', 'BOOST_DURATION_INVALID', 'INSUFFICIENT_XP', 'MATCH_NOT_FOUND',
      'MATCH_ACCESS_DENIED', 'MATCH_PROOF_INVALID', 'MATCH_MODE_NOT_SUPPORTED',
      'MATCH_NOT_ACTIVE', 'NOT_YOUR_TURN', 'ARENA_MOVE_REJECTED', 'OFFLINE_AI_MOVE_REJECTED',
      'ARENA_ENGINE_UNAVAILABLE',
    ]);
    const code = known.has(error.code) ? error.code : 'XP_SERVER_UNAVAILABLE';
    if (status >= 500) console.error('[XP Vercel API] request failed:', error?.message || error);
    return sendJson(res, status, { error: code });
  }
};
