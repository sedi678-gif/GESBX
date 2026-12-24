const { live } = require('./postExpiry');
const { creatorTierAt } = require('../functions/src/creatorTier');
const { readView, countOnce } = require('./viewIdentity');
const {
  ApiError,
  FieldValue,
  applyCors,
  getAdminFirestore,
  sendJson,
  verifySecureRequest,
  sha256,
} = require('./apiSecurity');
const { calculateViewXp, isXpEnabled, writeXpLedgerTx, bakuDayKey, VIEW_DAILY_LIMIT } = require('../functions/src/xpEngine');
const { settlePendingReferralsForPlayer } = require('./xpReferralAutomation');

const USER_ID = /^\d{1,20}$/;
const SESSION_ID = /^[A-Za-z0-9_-]{12,100}$/;

function opDoc(uid, operationId) {
  return sha256(uid + ':' + operationId).slice(0, 48);
}
function xpValue(player) {
  const value = Number(player?.xp);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 10) / 10 : 0;
}
function errorStatus(error) {
  return error instanceof ApiError ? error.status : 500;
}

module.exports = async function reelRewardsHandler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  }
  const action = String(req.query?.action || '');
  try {
    const payload = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const schemas = {
      startReelRewardView: ['userId', 'videoId'],
      heartbeatReelRewardView: ['userId', 'sessionId'],
      completeReelRewardView: ['userId', 'sessionId', 'playedSeconds'],
    };
    const expected = schemas[action];
    if (!expected || Object.keys(payload).sort().join('|') !== [...expected].sort().join('|')) {
      throw new ApiError(400, 'INVALID_REQUEST');
    }
    if (!USER_ID.test(String(payload.userId || ''))) throw new ApiError(400, 'INVALID_REQUEST');
    if (action !== 'startReelRewardView' && !SESSION_ID.test(String(payload.sessionId || ''))) {
      throw new ApiError(400, 'INVALID_REQUEST');
    }
    if (action === 'startReelRewardView'
      && (typeof payload.videoId !== 'string' || !payload.videoId.trim() || payload.videoId.length > 180)) {
      throw new ApiError(400, 'INVALID_REQUEST');
    }
    if (action === 'completeReelRewardView'
      && (!Number.isFinite(payload.playedSeconds) || payload.playedSeconds < 0 || payload.playedSeconds > 3600)) {
      throw new ApiError(400, 'INVALID_REQUEST');
    }

    const identity = await verifySecureRequest(req, action, payload, {
      requireIdempotency: action === 'completeReelRewardView',
      uidLimit: { max: 20, windowMs: 60_000 },
    });
    const db = getAdminFirestore();
    const now = Date.now();
    const playerRef = db.doc('players/' + payload.userId);
    const userRef = db.doc('users/' + payload.userId);

    if (action === 'startReelRewardView') {
      const sessionId = sha256(identity.uid + ':reel-start:' + identity.operationId).slice(0, 40);
      const sessionRef = db.doc('reel_view_sessions/' + sessionId);
      const postRef = db.doc('posts/' + payload.videoId);
      const result = await db.runTransaction(async (tx) => {
        const existing = await tx.get(sessionRef);
        if (existing.exists) return { sessionId, startedAt: existing.data().startedAt };
        const [playerSnap, userSnap, postSnap] = await Promise.all([
          tx.get(playerRef), tx.get(userRef), tx.get(postRef),
        ]);
        if (!playerSnap.exists || !userSnap.exists
          || playerSnap.data()?.firebaseUid !== identity.uid || userSnap.data()?.firebaseUid !== identity.uid) {
          throw new ApiError(403, 'PROFILE_LINK_MISMATCH');
        }
        const player = playerSnap.data() || {};
        if (!player.identityVerifiedAt) throw new ApiError(409, 'PROFILE_NOT_VERIFIED');
        if (player.frozen === true || player.banned === true || userSnap.data()?.frozen === true || userSnap.data()?.banned === true) {
          throw new ApiError(403, 'PROFILE_UNAVAILABLE');
        }
        if (!postSnap.exists) throw new ApiError(404, 'VIDEO_NOT_FOUND');
        const post = postSnap.data() || {};
        if (String(post.userId) === String(payload.userId)) throw new ApiError(409, 'SELF_VIEW_NOT_REWARDED');
        if (!live(post, now) || post.moderationStatus !== 'approved') throw new ApiError(409, 'VIDEO_NOT_ELIGIBLE');
        const duration = Number(post.durationSeconds ?? post.videoDurationSeconds);
        if (post.mediaType !== 'video' || !Number.isFinite(duration) || duration < 5 || duration > 3600) {
          throw new ApiError(409, 'VIDEO_NOT_ELIGIBLE');
        }
        tx.create(sessionRef, {
          authUid: identity.uid, playerId: String(payload.userId), videoId: payload.videoId,
          durationSeconds: duration, startedAt: now, heartbeatCount: 0, lastHeartbeatAt: 0,
          status: 'watching', expiresAt: now + 24 * 60 * 60 * 1000,
          createdAt: FieldValue.serverTimestamp(),
        });
        return { sessionId, startedAt: now, durationSeconds: duration };
      });
      const publicResult = { ...result };
      delete publicResult.shouldCheckReferral;
    return sendJson(res, 200, publicResult);
    }

    const sessionRef = db.doc('reel_view_sessions/' + payload.sessionId);
    if (action === 'heartbeatReelRewardView') {
      const result = await db.runTransaction(async (tx) => {
        const [sessionSnap, playerSnap, userSnap] = await Promise.all([
          tx.get(sessionRef), tx.get(playerRef), tx.get(userRef),
        ]);
        if (!sessionSnap.exists || sessionSnap.data()?.authUid !== identity.uid) throw new ApiError(404, 'SESSION_NOT_FOUND');
        if (!playerSnap.exists || !userSnap.exists
          || playerSnap.data()?.firebaseUid !== identity.uid || userSnap.data()?.firebaseUid !== identity.uid) {
          throw new ApiError(403, 'PROFILE_LINK_MISMATCH');
        }
        const session = sessionSnap.data();
        if (session.playerId !== String(payload.userId)) throw new ApiError(403, 'SESSION_OWNER_MISMATCH');
        const currentPlayer = playerSnap.data() || {};
        const currentUser = userSnap.data() || {};
        if (currentPlayer.frozen === true || currentPlayer.banned === true || currentUser.frozen === true || currentUser.banned === true) {
          throw new ApiError(403, 'PROFILE_UNAVAILABLE');
        }
        if (session.status !== 'watching') throw new ApiError(409, 'SESSION_NOT_ACTIVE');
        if (now - Number(session.startedAt) > Math.max(180_000, Number(session.durationSeconds) * 4_000)) {
          throw new ApiError(408, 'SESSION_EXPIRED');
        }
        const elapsed = now - Number(session.lastHeartbeatAt || session.startedAt);
        if (elapsed < 4_000) return { heartbeatCount: Number(session.heartbeatCount) || 0, accepted: false };
        const heartbeatCount = Math.min(450, (Number(session.heartbeatCount) || 0) + 1);
        tx.update(sessionRef, { heartbeatCount, lastHeartbeatAt: now, updatedAt: FieldValue.serverTimestamp() });
        return { heartbeatCount, accepted: true };
      });
      return sendJson(res, 200, result);
    }

    const operationId = identity.operationId;
    const operationRef = db.doc('xp_ledger/' + opDoc(identity.uid, operationId));
    const date = bakuDayKey(now);
    const dailyRef = db.doc('xp_view_counters/' + String(payload.userId) + '_' + date);
    const completionRef = db.doc('reel_reward_views/' + sha256(identity.uid + ':' + payload.sessionId + ':' + date).slice(0, 48));
    const result = await db.runTransaction(async (tx) => {
      const [operationSnap, sessionSnap, playerSnap, userSnap, dailySnap, completionSnap] = await Promise.all([
        tx.get(operationRef), tx.get(sessionRef), tx.get(playerRef), tx.get(userRef), tx.get(dailyRef), tx.get(completionRef),
      ]);
      if (operationSnap.exists) return operationSnap.data().result;
      if (!sessionSnap.exists || sessionSnap.data()?.authUid !== identity.uid) throw new ApiError(404, 'SESSION_NOT_FOUND');
      if (!playerSnap.exists || !userSnap.exists
        || playerSnap.data()?.firebaseUid !== identity.uid || userSnap.data()?.firebaseUid !== identity.uid) {
        throw new ApiError(403, 'PROFILE_LINK_MISMATCH');
      }
      const player = playerSnap.data() || {};
      const session = sessionSnap.data();
      if (session.playerId !== String(payload.userId)) throw new ApiError(403, 'SESSION_OWNER_MISMATCH');
      const currentPlayer = playerSnap.data() || {};
      const currentUser = userSnap.data() || {};
      if (currentPlayer.frozen === true || currentPlayer.banned === true || currentUser.frozen === true || currentUser.banned === true) {
        throw new ApiError(403, 'PROFILE_UNAVAILABLE');
      }
      const videoSnap = await tx.get(db.doc('posts/' + String(session.videoId)));
      if (!videoSnap.exists || videoSnap.data()?.moderationStatus !== 'approved' || videoSnap.data()?.mediaType !== 'video'
        || String(videoSnap.data()?.userId || '') === String(payload.userId)) {
        throw new ApiError(409, 'VIDEO_NOT_ELIGIBLE');
      }
      const viewerId = String(payload.userId);
      const postId = String(session.videoId);
      const ownerId = String(videoSnap.data().userId || '');
      if (!USER_ID.test(ownerId) || !live(videoSnap.data(), now)) throw new ApiError(409, 'VIDEO_NOT_ELIGIBLE');
      const [creatorPlayer, creatorUser] = await Promise.all([
        tx.get(db.doc('players/' + ownerId)), tx.get(db.doc('users/' + ownerId)),
      ]);
      const creator = creatorPlayer.data() || {};
      const creatorProfile = creatorUser.data() || {};
      const creatorTier = creatorPlayer.exists && creatorUser.exists && creator.firebaseUid &&
        creator.firebaseUid === creatorProfile.firebaseUid && creator.identityVerifiedAt &&
        !creator.frozen && !creator.banned && !creatorProfile.frozen && !creatorProfile.banned
        ? creatorTierAt(creator, now) : null;
      const state = await readView(tx, db, identity.uid, viewerId, postId, now);
      const sharedRewardRef = state.rewardRef;
      const daily = dailySnap.exists ? dailySnap.data() || {} : {};
      if (completionSnap.exists || session.status === 'completed') {
        return { xp: 0, dailyXp: Number(daily.earnedXp) || 0, duplicate: true };
      }
      if (!state.canVerifyCreator) {
        tx.update(sessionRef, { status: 'completed', completedAt: now, updatedAt: FieldValue.serverTimestamp() });
        tx.create(completionRef, {
          authUid: identity.uid, playerId: String(payload.userId), videoId: session.videoId,
          dateKey: date, xp: 0, duplicate: true, createdAt: FieldValue.serverTimestamp(),
        });
        return { xp: 0, dailyXp: Number(daily.earnedXp) || 0, duplicate: true };
      }
      if (session.status !== 'watching') throw new ApiError(409, 'SESSION_NOT_ACTIVE');
      const elapsed = (now - Number(session.startedAt)) / 1000;
      const videoSeconds = Number(session.durationSeconds);
      const played = Number(payload.playedSeconds);
      const required = videoSeconds * 0.7;
      const heartbeats = Math.floor(required / 8);
      if (elapsed > Math.max(180, videoSeconds * 4)) throw new ApiError(408, 'SESSION_EXPIRED');
      if (elapsed + 1 < required || played < required || played > elapsed + 3
          || (Number(session.heartbeatCount) || 0) < heartbeats) {
        // Session-bound exit telemetry never awards XP or eligible revenue.
        const watched = Math.max(0, Math.min(played, videoSeconds, elapsed));
        tx.update(sessionRef, { status: 'completed', completedAt: now, updatedAt: FieldValue.serverTimestamp() });
        tx.create(completionRef, { authUid: identity.uid, playerId: String(payload.userId),
          videoId: session.videoId, ownerId: String(videoSnap.data().userId),
          dateKey: date, xp: 0, analyticsOnly: true, creatorTier, completedAt: now,
          playedSeconds: watched, durationSeconds: videoSeconds, createdAt: FieldValue.serverTimestamp() });
        return { xp: 0, dailyXp: Number(daily.earnedXp) || 0, watchQualified: false };
      }

      if (state.rewarded) {
        // The shared receipt is read and updated atomically. Never repeat the
        // viewer XP, daily counter or profile view when qualifying the creator.
        tx.update(sharedRewardRef, { creatorVerified: true });
        tx.update(sessionRef, { status: 'completed', completedAt: now, updatedAt: FieldValue.serverTimestamp() });
        tx.create(completionRef, {
          authUid: identity.uid, playerId: viewerId, videoId: postId, ownerId,
          dateKey: date, xp: 0, creatorVerified: true, creatorTier, completedAt: now,
          playedSeconds: Math.min(played, videoSeconds), durationSeconds: videoSeconds,
          createdAt: FieldValue.serverTimestamp(),
        });
        return { xp: 0, dailyXp: Number(daily.earnedXp) || 0, watchQualified: true };
      }
      const dailyViews = Math.max(0, Math.trunc(Number(daily.viewsCount ?? daily.count) || 0));
      const dailyXp = Math.max(0, Number(daily.earnedXp) || 0);
      const viewNumber = dailyViews + 1;
      const capped = viewNumber > VIEW_DAILY_LIMIT;
      const award = !capped && isXpEnabled(player) ? calculateViewXp(viewNumber) : 0;
      const nextXp = xpValue(player) + award;
      const nextDailyXp = dailyXp + award;
      const response = {
        xp: award, dailyXp: nextDailyXp,
        dailyViews: capped ? VIEW_DAILY_LIMIT : viewNumber,
        capped: capped || viewNumber >= VIEW_DAILY_LIMIT,
        shouldCheckReferral: award > 0 && player.hasAppliedReferral === true,
      };
      tx.update(sessionRef, { status: 'completed', completedAt: now, updatedAt: FieldValue.serverTimestamp() });
      tx.create(completionRef, {
        authUid: identity.uid, playerId: String(payload.userId), videoId: session.videoId,
        dateKey: date, xp: award, viewNumber, creatorVerified: true, creatorTier,
        ownerId: String(videoSnap.data().userId), completedAt: now,
        playedSeconds: Math.min(played, videoSeconds), durationSeconds: videoSeconds,
        createdAt: FieldValue.serverTimestamp(),
      });
      countOnce(tx, db, FieldValue, state, viewerId, postId, ownerId, now);
      tx.create(sharedRewardRef, {
        viewerId: String(payload.userId), viewerUid: identity.uid, postId: String(session.videoId),
        ownerId: String(videoSnap.data()?.userId || ''), dayKey: date, viewNumber,
        amount: award, reason: capped ? 'daily_limit_reached' : (isXpEnabled(player) ? (award > 0 ? 'reel_view' : 'no_reward') : 'xp_mode_disabled'),
        createdAt: FieldValue.serverTimestamp(), source: 'reel',
      });
      if (!capped) {
        tx.set(dailyRef, {
          authUid: identity.uid, dateKey: date, viewsCount: viewNumber, earnedXp: nextDailyXp,
          updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
      }
      if (award > 0) {
        tx.update(playerRef, { updatedAt: now });
        writeXpLedgerTx({
          tx, db, FieldValue, ref: operationRef,
          input: {
            uid: identity.uid,
            playerId: String(payload.userId),
            name: String(player.displayName || player.username || player.name || payload.userId),
            allianceId: player.allianceId || '',
            allianceName: player.allianceName || '',
            operationId,
            type: 'reel_view',
            amount: award,
            xpAfter: nextXp,
            source: session.videoId,
            result: response,
          },
          now,
        });
      }
      return response;
    });
    if (action === 'completeReelRewardView' && result?.shouldCheckReferral === true) {
      await settlePendingReferralsForPlayer(db, String(payload.userId), { referred: true }).catch((error) => {
        console.error('[XP referral automation] reel reward settlement failed:', error?.message || error);
      });
    }
    return sendJson(res, 200, result);
  } catch (error) {
    const status = errorStatus(error);
    const allowed = new Set([
      'AUTH_HEADERS_REQUIRED','AUTH_TOKEN_INVALID','APP_CHECK_INVALID','APP_CHECK_PROJECT_MISMATCH',
      'AUTH_OR_APP_CHECK_REQUIRED','FIREBASE_SERVICE_ACCOUNT_MISSING','FIREBASE_SERVICE_ACCOUNT_INVALID',
      'FIREBASE_SERVICE_ACCOUNT_PROJECT_MISMATCH','FIREBASE_AUTH_VERIFIER_UNAVAILABLE',
      'RATE_LIMITED','SECURITY_CONFIGURATION_MISSING','INVALID_REQUEST','PROFILE_LINK_MISMATCH',
      'PROFILE_NOT_VERIFIED','PROFILE_UNAVAILABLE','VIDEO_NOT_FOUND','SELF_VIEW_NOT_REWARDED',
      'VIDEO_NOT_ELIGIBLE','SESSION_NOT_FOUND','SESSION_OWNER_MISMATCH','SESSION_NOT_ACTIVE',
      'SESSION_EXPIRED','WATCH_TIME_NOT_MET','WATCH_ACTIVITY_NOT_CONFIRMED',
    ]);
    const code = allowed.has(error.code) ? error.code : 'REEL_REWARD_UNAVAILABLE';
    if (status >= 500) console.error('reel rewards API failed:', error.message);
    return sendJson(res, status, { error: code });
  }
};
