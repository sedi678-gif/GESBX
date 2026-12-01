const crypto = require('node:crypto');
const { getAdminAuth, getAdminFirestore } = require('./firebaseAdmin');
const { makeToken04 } = require('../functions/src/zegoTokenFormat');

const APP_ID = Number(process.env.ZEGO_APP_ID || process.env.NEXT_PUBLIC_ZEGO_APP_ID || 0);
const SERVER_SECRET = String(process.env.ZEGO_SERVER_SECRET || '').trim();
const TOKEN_TTL_SEC = 3600;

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

function configured(res) {
  if (!Number.isInteger(APP_ID) || APP_ID <= 0 || APP_ID > 0xffffffff) {
    res.status(503).json({ error: 'zego_app_id_not_configured' });
    return false;
  }
  if (Buffer.byteLength(SERVER_SECRET, 'utf8') !== 32) {
    res.status(503).json({ error: 'zego_server_secret_not_configured' });
    return false;
  }
  return true;
}

async function authenticate(req, res) {
  const authorization = String(req.headers.authorization || '');
  const match = authorization.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ error: 'unauthorized' });
    return null;
  }
  try {
    return await getAdminAuth().verifyIdToken(match[1]);
  } catch {
    res.status(401).json({ error: 'unauthorized' });
    return null;
  }
}

async function zegoTokenHandler(req, res) {
  res.setHeader('Cache-Control', 'no-store, private');
  if (!configured(res)) return;
  const decoded = await authenticate(req, res);
  if (!decoded) return;
  try {
    const requestedUserId = String(req.body?.userId || '').trim();
    const roomId = String(req.body?.roomId || '').trim();
    const zimLogin = req.body?.purpose === 'zim';
    if (!requestedUserId || requestedUserId.length > 120 || (!zimLogin && !roomId) || roomId.length > 64) {
      return res.status(400).json({ error: 'invalid_user_or_room' });
    }
    const profiles = await getAdminFirestore().collection('users')
      .where('firebaseUid', '==', decoded.uid).limit(2).get();
    const allowedIds = new Set([decoded.uid]);
    profiles.forEach((profile) => allowedIds.add(zegoUserId(profile.id)));
    if (!allowedIds.has(zegoUserId(requestedUserId))) {
      return res.status(403).json({ error: 'user_id_not_linked_to_account' });
    }
    const token = makeToken04(APP_ID, SERVER_SECRET, zegoUserId(requestedUserId), roomId,
      Math.floor(Date.now() / 1000), TOKEN_TTL_SEC);
    return res.status(200).json({ token, appId: APP_ID, expireSec: TOKEN_TTL_SEC });
  } catch (error) {
    console.error('[ZEGO Render token]', error?.message || error);
    return res.status(500).json({ error: 'token_generation_failed' });
  }
}

async function zegoRegisterUserHandler(req, res) {
  res.setHeader('Cache-Control', 'no-store, private');
  if (!configured(res)) return;
  const decoded = await authenticate(req, res);
  if (!decoded) return;
  try {
    const requestedUserId = String(req.body?.userId || '').trim();
    if (!requestedUserId || requestedUserId.length > 120) {
      return res.status(400).json({ error: 'invalid_user_id' });
    }
    const db = getAdminFirestore();
    const callerProfiles = await db.collection('users').where('firebaseUid', '==', decoded.uid).limit(2).get();
    if (callerProfiles.empty) return res.status(403).json({ error: 'caller_profile_not_linked' });
    const profileSnap = await db.collection('users').doc(requestedUserId).get();
    if (!profileSnap.exists) return res.status(404).json({ error: 'callee_profile_not_found' });
    const profile = profileSnap.data() || {};
    const canonicalId = String(profile.id || profileSnap.id);
    if (canonicalId !== requestedUserId || profile.frozen === true || profile.banned === true) {
      return res.status(403).json({ error: 'callee_not_available' });
    }

    const userId = zegoUserId(canonicalId);
    const timestamp = Math.floor(Date.now() / 1000);
    const signatureNonce = crypto.randomBytes(8).toString('hex');
    const signature = crypto.createHash('md5')
      .update(String(APP_ID) + signatureNonce + SERVER_SECRET + String(timestamp)).digest('hex');
    const params = new URLSearchParams({
      Action: 'UserRegister', AppId: String(APP_ID), SignatureNonce: signatureNonce,
      Timestamp: String(timestamp), SignatureVersion: '2.0', Signature: signature,
    });
    const userName = String(req.body?.userName || [profile.name, profile.surname].filter(Boolean).join(' ') || userId).slice(0, 256);
    const avatars = [req.body?.userAvatar, profile.avatar, profile.photoURL, profile.photoUrl,
      profile.userAvatar, profile.avatarUrl, profile.profileImage, profile.profilePhoto];
    const avatar = avatars.find((value) => typeof value === 'string' && value.trim()
      && !value.includes('photo-1535713875002-d1d0cf377fde') && !value.startsWith('data:image/svg+xml,')) || '';
    const response = await fetch('https://zim-api.zego.im/?' + params.toString(), {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ UserInfo: [{ UserId: userId, UserName: userName,
        ...(avatar ? { UserAvatar: String(avatar).slice(0, 500) } : {}) }] }), cache: 'no-store',
    });
    const result = await response.json().catch(() => ({}));
    const errors = Array.isArray(result?.ErrorList) ? result.ErrorList : [];
    const alreadyRegistered = errors.length > 0 && errors.every((item) => Number(item?.SubCode) === 660700002);
    const accepted = Number(result?.Code) === 0 || Number(result?.Code) === 660700002 || alreadyRegistered;
    if (!response.ok || !accepted || (errors.length && !alreadyRegistered)) {
      console.error('[ZEGO Render registration]', { status: response.status, code: result?.Code, errors });
      return res.status(502).json({ error: 'zego_user_registration_failed',
        code: result?.Code ?? null, message: String(result?.Message || 'ZEGO registration failed') });
    }
    return res.status(200).json({ registered: true, alreadyRegistered });
  } catch (error) {
    console.error('[ZEGO Render registration]', error?.message || error);
    return res.status(500).json({ error: 'zego_user_registration_failed' });
  }
}

module.exports = { zegoTokenHandler, zegoRegisterUserHandler };
