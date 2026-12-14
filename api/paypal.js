const crypto = require('node:crypto');
const { paypalPayoutRequest, paypalWebhook } = require('../services/paypalPayout');
const socialLikes = require('../services/socialLikes');
const privateMessages = require('../services/privateMessages');
const pushNotifications = require('../services/pushNotifications');
const accountLifecycle = require('../services/accountLifecycle');
const { getAdminAuth, getAdminFirestore, FieldValue } = require('../services/firebaseAdmin');

const ZEGO_APP_ID = Number(process.env.ZEGO_APP_ID || process.env.NEXT_PUBLIC_ZEGO_APP_ID || 0);
const ZEGO_SERVER_SECRET = String(process.env.ZEGO_SERVER_SECRET || '').trim();
const ZEGO_TOKEN_TTL_SEC = 3600;

// The same authenticated profile requests several ZEGO tokens during call setup.
// Cache only the ownership/restriction fields briefly to avoid repeated Firestore
// reads on every room token request while keeping account changes short-lived.
const zegoProfileCache = new Map();
const ZEGO_PROFILE_CACHE_TTL_MS = 30_000;

const zegoUidProfileCache = new Map();

async function getCachedZegoProfileIdsByUid(db, uid) {
  const now = Date.now();
  const cached = zegoUidProfileCache.get(uid);
  if (cached && cached.expiresAt > now) return cached.value;
  const snapshot = await db.collection('users').where('firebaseUid', '==', uid).limit(2).get();
  const value = snapshot.docs.map((profile) => profile.id);
  if (zegoUidProfileCache.size >= 500) {
    for (const [key, entry] of zegoUidProfileCache) {
      if (entry.expiresAt <= now || zegoUidProfileCache.size >= 400) zegoUidProfileCache.delete(key);
    }
  }
  zegoUidProfileCache.set(uid, { value, expiresAt: now + ZEGO_PROFILE_CACHE_TTL_MS });
  return value;
}

async function getCachedZegoProfile(db, profileId) {
  const now = Date.now();
  const cached = zegoProfileCache.get(profileId);
  if (cached && cached.expiresAt > now) return cached.value;

  const snapshot = await db.doc(`users/${profileId}`).get();
  const value = snapshot.exists
    ? {
        exists: true,
        firebaseUid: String(snapshot.data()?.firebaseUid || ''),
        banned: snapshot.data()?.banned === true,
        frozen: snapshot.data()?.frozen === true,
      }
    : { exists: false, firebaseUid: '', banned: false, frozen: false };

  if (zegoProfileCache.size >= 500) {
    for (const [key, entry] of zegoProfileCache) {
      if (entry.expiresAt <= now || zegoProfileCache.size >= 400) zegoProfileCache.delete(key);
    }
  }
  zegoProfileCache.set(profileId, { value, expiresAt: now + ZEGO_PROFILE_CACHE_TTL_MS });
  return value;
}

function zegoUserId(raw) {
  const source = String(raw || '').trim();
  let value = source.replace(/[^a-zA-Z0-9_]/g, '');
  if (!value) {
    let hash = 5381;
    for (const char of source || 'u') hash = (Math.imul(hash, 33) ^ char.charCodeAt(0)) >>> 0;
    value = `u${hash.toString(16)}`;
  }
  return value.slice(0, 32);
}

function expectedArenaVoiceRoomId(matchId, allianceId, voiceOwnerPlayerId) {
  const raw = `${String(matchId || '').trim()}_${String(allianceId || '').trim()}_${String(voiceOwnerPlayerId || '').trim()}`;
  const body = raw.replace(/[^a-zA-Z0-9_]/g, '') || 'r';
  return `arena_${body}`.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 64);
}

function makeZegoToken04(userId, roomId) {
  if (Buffer.byteLength(ZEGO_SERVER_SECRET, 'utf8') !== 32) {
    throw new Error('ZEGO_SERVER_SECRET must be 32 bytes.');
  }
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + ZEGO_TOKEN_TTL_SEC;
  const payload = {
    app_id: ZEGO_APP_ID,
    user_id: userId,
    nonce: crypto.randomInt(1, 2147483647),
    ctime: now,
    expire: expiresAt,
    payload: roomId ? JSON.stringify({ room_id: roomId }) : '',
  };
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', Buffer.from(ZEGO_SERVER_SECRET, 'utf8'), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const pack = (value) => {
    const bytes = Buffer.from(value);
    const length = Buffer.alloc(2);
    length.writeUInt16BE(bytes.length);
    return Buffer.concat([length, bytes]);
  };
  const expiry = Buffer.alloc(8);
  expiry.writeBigInt64BE(BigInt(expiresAt));
  return `04${Buffer.concat([expiry, pack(iv), pack(encrypted)]).toString('base64')}`;
}

async function zegoRegisterUserApi(req, res) {
  res.setHeader('Cache-Control', 'no-store, private');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'method_not_allowed' });
  }
  if (!Number.isInteger(ZEGO_APP_ID) || ZEGO_APP_ID <= 0 || ZEGO_APP_ID > 0xffffffff) {
    return res.status(503).json({ error: 'zego_app_id_not_configured' });
  }
  if (Buffer.byteLength(ZEGO_SERVER_SECRET, 'utf8') !== 32) {
    return res.status(503).json({ error: 'zego_server_secret_not_configured' });
  }

  try {
    const authorization = String(req.headers.authorization || '');
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (!match) return res.status(401).json({ error: 'unauthorized' });
    const decoded = await getAdminAuth().verifyIdToken(match[1]);

    const requestedUserId = String(req.body?.userId || '').trim();
    if (!requestedUserId || requestedUserId.length > 120) {
      return res.status(400).json({ error: 'invalid_user_id' });
    }

    const firestore = getAdminFirestore();
    const callerProfileId = String(req.body?.callerProfileId || '').trim();
    if (callerProfileId) {
      const callerProfile = await firestore.doc(`users/${callerProfileId}`).get();
      if (!callerProfile.exists || String(callerProfile.data()?.firebaseUid || '') !== decoded.uid
        || callerProfile.data()?.banned === true || callerProfile.data()?.frozen === true) {
        return res.status(403).json({ error: 'caller_profile_not_linked' });
      }
    } else {
      // Backward compatibility for older clients; new clients send callerProfileId
      // so this path avoids a collection query on every first-time invite.
      const callerProfiles = await firestore.collection('users')
        .where('firebaseUid', '==', decoded.uid).limit(1).get();
      if (callerProfiles.empty) {
        return res.status(403).json({ error: 'caller_profile_not_linked' });
      }
    }

    const profileSnap = await firestore.collection('users').doc(requestedUserId).get();
    if (!profileSnap.exists) {
      return res.status(404).json({ error: 'callee_profile_not_found' });
    }
    const profile = profileSnap.data() || {};
    const canonicalId = String(profile.id || profileSnap.id);
    if (canonicalId !== requestedUserId || profile.frozen === true || profile.banned === true) {
      return res.status(403).json({ error: 'callee_not_available' });
    }

    const userId = zegoUserId(canonicalId);
    if (!userId || userId.length > 32) {
      return res.status(400).json({ error: 'invalid_zego_user_id' });
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const signatureNonce = crypto.randomBytes(8).toString('hex');
    const signature = crypto.createHash('md5')
      .update(String(ZEGO_APP_ID) + signatureNonce + ZEGO_SERVER_SECRET + String(timestamp))
      .digest('hex');
    const params = new URLSearchParams({
      Action: 'UserRegister',
      AppId: String(ZEGO_APP_ID),
      SignatureNonce: signatureNonce,
      Timestamp: String(timestamp),
      SignatureVersion: '2.0',
      Signature: signature,
    });

    const userName = String(req.body?.userName || [profile.name, profile.surname].filter(Boolean).join(' ') || userId).slice(0, 256);
    const avatarCandidates = [req.body?.userAvatar, profile.avatar, profile.photoURL, profile.photoUrl, profile.userAvatar, profile.avatarUrl, profile.profileImage, profile.profilePhoto];
    const rawAvatar = avatarCandidates.find((value) => typeof value === 'string' && value.trim()
      && !value.includes('photo-1535713875002-d1d0cf377fde') && !value.startsWith('data:image/svg+xml,')) || '';
    const userAvatar = String(rawAvatar).slice(0, 500);
    const zimResponse = await fetch('https://zim-api.zego.im/?' + params.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        UserInfo: [{ UserId: userId, UserName: userName, ...(userAvatar ? { UserAvatar: userAvatar } : {}) }],
      }),
      cache: 'no-store',
    });
    const result = await zimResponse.json().catch(() => ({}));
    const errors = Array.isArray(result?.ErrorList) ? result.ErrorList : [];
    const onlyAlreadyRegistered = errors.length > 0 && errors.every((item) => Number(item?.SubCode) === 660700002);
    // ZEGO may return Code=660000001 when every requested user already exists.
    // In that case ErrorList's SubCode=660700002 is the authoritative per-user result.
    const registrationAccepted = Number(result?.Code) === 0 ||
      Number(result?.Code) === 660700002 || onlyAlreadyRegistered;
    if (!zimResponse.ok || !registrationAccepted ||
        (errors.length > 0 && !onlyAlreadyRegistered)) {
      console.error('[ZEGO user registration]', { httpStatus: zimResponse.status, code: result?.Code, errors });
      return res.status(502).json({
        error: 'zego_user_registration_failed',
        code: result?.Code ?? null,
        message: String(result?.Message || 'ZEGO istifadəçini qeydiyyata ala bilmədi.'),
      });
    }

    return res.status(200).json({ registered: true, alreadyRegistered: onlyAlreadyRegistered });
  } catch (error) {
    console.error('[ZEGO user registration API]', error);
    const status = error?.code === 'auth/id-token-expired'
      || error?.code === 'auth/argument-error'
      || error?.code === 'auth/invalid-id-token' ? 401 : 500;
    return res.status(status).json({ error: status === 401 ? 'unauthorized' : 'zego_user_registration_failed' });
  }
}

async function zegoTokenApi(req, res) {
  res.setHeader('Cache-Control', 'no-store, private');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'method_not_allowed' });
  }
  if (!Number.isInteger(ZEGO_APP_ID) || ZEGO_APP_ID <= 0 || ZEGO_APP_ID > 0xffffffff) {
    return res.status(503).json({ error: 'zego_app_id_not_configured' });
  }
  if (Buffer.byteLength(ZEGO_SERVER_SECRET, 'utf8') !== 32) {
    return res.status(503).json({ error: 'zego_server_secret_not_configured' });
  }

  try {
    const authorization = String(req.headers.authorization || '');
    const match = authorization.match(/^Bearer\s+(.+)$/i);
    if (!match) return res.status(401).json({ error: 'unauthorized' });
    const decoded = await getAdminAuth().verifyIdToken(match[1]);
    const requestedUserId = String(req.body?.userId || '').trim();
    // ZIM login tokens are account-scoped and intentionally use an empty roomId.
    // Media-room tokens still pass a concrete roomId; accept both forms here.
    const roomId = req.body?.roomId == null ? '' : String(req.body.roomId).trim();
    if (!requestedUserId || requestedUserId.length > 120 || roomId.length > 64) {
      return res.status(400).json({ error: 'invalid_user_or_room' });
    }
    if (roomId.startsWith('arena_') && req.body?.purpose !== 'arena') {
      return res.status(403).json({ error: 'arena_voice_scope_required' });
    }

    const profileId = String(req.body?.profileId || '').trim();
    if (req.body?.purpose === 'arena' && !profileId) {
      return res.status(403).json({ error: 'arena_voice_profile_required' });
    }
    if (profileId) {
      // New clients pass their app profile ID. Verify ownership with a single
      // document read instead of a collection query that can hit Firestore
      // streaming/read quotas during repeated call-token refreshes.
      if (profileId.length > 120 || zegoUserId(profileId) !== zegoUserId(requestedUserId)) {
        return res.status(403).json({ error: 'user_id_not_linked_to_account' });
      }
      const profile = await getCachedZegoProfile(getAdminFirestore(), profileId);
      if (!profile.exists || profile.firebaseUid !== decoded.uid || profile.banned || profile.frozen) {
        return res.status(403).json({ error: 'user_id_not_linked_to_account' });
      }
      if (req.body?.purpose === 'arena') {
        const matchId = String(req.body?.matchId || '').trim();
        const allianceId = String(req.body?.allianceId || '').trim();
        const voiceOwnerPlayerId = String(req.body?.voiceOwnerPlayerId || '').trim();
        if (!matchId || matchId.length > 180 || !allianceId || allianceId.length > 120
          || !/^\\d{1,20}$/.test(voiceOwnerPlayerId)) {
          return res.status(400).json({ error: 'invalid_arena_voice_scope' });
        }
        const db = getAdminFirestore();
        const [playerSnap, ownerSnap, matchSnap] = await Promise.all([
          db.doc('players/' + profileId).get(),
          db.doc('players/' + voiceOwnerPlayerId).get(),
          db.doc('arena_matches/' + matchId).get(),
        ]);
        if (!playerSnap.exists || !ownerSnap.exists || !matchSnap.exists) {
          return res.status(403).json({ error: 'arena_voice_access_denied' });
        }
        const player = playerSnap.data() || {};
        const owner = ownerSnap.data() || {};
        const arenaMatch = matchSnap.data() || {};
        const ownerIsHome = Array.isArray(arenaMatch.homePlayerIds) && arenaMatch.homePlayerIds.includes(voiceOwnerPlayerId);
        const ownerIsAway = Array.isArray(arenaMatch.awayPlayerIds) && arenaMatch.awayPlayerIds.includes(voiceOwnerPlayerId);
        const ownerAllianceMatches = (ownerIsHome && allianceId === String(arenaMatch.homeAllianceId || ''))
          || (ownerIsAway && allianceId === String(arenaMatch.awayAllianceId || ''));
        const expectedRoomId = expectedArenaVoiceRoomId(matchId, allianceId, voiceOwnerPlayerId);
        if (roomId !== expectedRoomId
          || player.firebaseUid !== decoded.uid || String(player.allianceId || '') !== allianceId
          || String(owner.allianceId || '') !== allianceId || !ownerAllianceMatches
          || ![String(arenaMatch.homeAllianceId || ''), String(arenaMatch.awayAllianceId || '')].includes(allianceId)
          || arenaMatch.status !== 'active' || arenaMatch.gameMode !== '1v1') {
          return res.status(403).json({ error: 'arena_voice_access_denied' });
        }
      }
    } else {
      // Backward compatibility for older clients that do not send profileId.
      const profileIds = await getCachedZegoProfileIdsByUid(getAdminFirestore(), decoded.uid);
      const allowedIds = new Set([decoded.uid, ...profileIds.map(zegoUserId)]);
      if (!allowedIds.has(zegoUserId(requestedUserId))) {
        return res.status(403).json({ error: 'user_id_not_linked_to_account' });
      }
    }

    return res.status(200).json({
      token: makeZegoToken04(zegoUserId(requestedUserId), roomId),
      appId: ZEGO_APP_ID,
      expireSec: ZEGO_TOKEN_TTL_SEC,
    });
  } catch (error) {
    console.error('[ZEGO token API]', error);
    const status = error?.code === 'auth/id-token-expired'
      || error?.code === 'auth/argument-error'
      || error?.code === 'auth/invalid-id-token' ? 401 : 500;
    return res.status(status).json({
      error: status === 401 ? 'unauthorized' : 'token_generation_failed',
    });
  }
}

module.exports = async function paypalApi(req, res) {
  const handler = String(req.query?.handler || 'request');
  if (handler === 'zego-token') return zegoTokenApi(req, res);
  if (handler === 'zego-register-user') return zegoRegisterUserApi(req, res);
  if (handler === 'social-likes') return socialLikes(req, res);
  if (handler === 'messages') return privateMessages(req, res);
  if (handler === 'push-register') return pushNotifications.register(req, res);
  if (handler === 'push-send') return pushNotifications.send(req, res);
  if (handler === 'push-inbox') return pushNotifications.inbox(req, res);
  if (handler === 'push-read') return pushNotifications.markRead(req, res);
  if (handler === 'account-lifecycle') return accountLifecycle(req, res);
  if (handler === 'webhook') return paypalWebhook(req, res);
  return paypalPayoutRequest(req, res);
};

module.exports.config = { api: { bodyParser: { sizeLimit: '2mb' } } };
