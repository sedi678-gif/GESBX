const { getAuth } = require('firebase-admin/auth');
const { getStorage } = require('firebase-admin/storage');
const { ApiError, applyCors, getAdminApp, getAdminFirestore, sendJson, verifySecureRequest } = require('./apiSecurity');

const ADMIN_ID = '98';

async function deleteDocuments(query) {
  const snapshot = await query.get();
  for (let offset = 0; offset < snapshot.docs.length; offset += 450) {
    const batch = getAdminFirestore().batch();
    snapshot.docs.slice(offset, offset + 450).forEach((document) => batch.delete(document.ref));
    await batch.commit();
  }
  return snapshot.docs;
}

async function resolveOwnedProfile(db, uid) {
  const profiles = await db.collection('users').where('firebaseUid', '==', uid).limit(2).get();
  if (profiles.size !== 1) {
    throw new ApiError(profiles.empty ? 404 : 409, profiles.empty ? 'ACCOUNT_PROFILE_NOT_FOUND' : 'ACCOUNT_PROFILE_AMBIGUOUS');
  }
  const profile = profiles.docs[0];
  if (profile.id === ADMIN_ID) throw new ApiError(403, 'ADMIN_ACCOUNT_PROTECTED');
  return profile;
}

async function freezeAccount(db, profile, frozen) {
  const now = Date.now();
  const batch = db.batch();
  batch.set(profile.ref, {
    frozen,
    frozenAt: frozen ? now : null,
    ...(frozen ? { frozenBy: 'self' } : { unfrozenAt: now }),
    updatedAt: now,
  }, { merge: true });
  batch.set(db.doc(`players/${profile.id}`), { frozen, updatedAt: now }, { merge: true });
  await batch.commit();
  return { frozen };
}

async function deleteAccount(db, uid, profile) {
  const userId = profile.id;
  const chats = await db.collection('private_chats').where('participants', 'array-contains', userId).get();
  const queries = [
    db.collection('posts').where('userId', '==', userId),
    db.collection('global_chat').where('userId', '==', userId),
    db.collection('alliance_chat').where('userId', '==', userId),
    db.collection('post_comments').where('userId', '==', userId),
    db.collection('post_likes').where('userId', '==', userId),
    db.collection('follows').where('followerId', '==', userId),
    db.collection('follows').where('followingId', '==', userId),
    db.collection('blocks').where('blockerId', '==', userId),
    db.collection('blocks').where('blockedId', '==', userId),
    db.collection('reports').where('reporterId', '==', userId),
    db.collection('feedback').where('userId', '==', userId),
    db.collection('support_requests').where('userId', '==', userId),
    db.collection('message_contacts').where('ownerId', '==', userId),
    db.collection('private_messages').where('senderId', '==', userId),
    db.collection('private_messages').where('recipientId', '==', userId),
    db.collection('call_sessions').where('callerId', '==', userId),
    db.collection('call_sessions').where('calleeId', '==', userId),
    db.collection('push_devices').where('profileId', '==', userId),
    ...chats.docs.map((chat) => db.collection('private_messages').where('chatId', '==', chat.id)),
  ];
  await Promise.all(queries.map(deleteDocuments));
  await Promise.all(chats.docs.map((chat) => db.recursiveDelete(chat.ref)));

  const bucket = getStorage(getAdminApp()).bucket('gesbx-c4312.firebasestorage.app');
  const prefixes = [
    `profiles/${userId}/`,
    `posts/${userId}/`,
    ...chats.docs.flatMap((chat) => [
      `chat_media/${chat.id}/`, `voice_messages/${chat.id}/`, `chat_files/${chat.id}/`,
    ]),
  ];
  await Promise.all(prefixes.map((prefix) => bucket.deleteFiles({ prefix })));

  const batch = db.batch();
  [
    db.doc(`players/${userId}`),
    db.doc(`user_settings/${userId}`),
    db.doc(`private_user_profiles/${uid}`),
    profile.ref,
  ].forEach((ref) => batch.delete(ref));
  await batch.commit();
  await getAuth(getAdminApp()).deleteUser(uid);
  return { deleted: true };
}

module.exports = async function accountLifecycle(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  }
  try {
    const payload = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    if (!['freeze', 'unfreeze', 'delete'].includes(payload.action)
      || Object.keys(payload).length !== 1) {
      throw new ApiError(400, 'INVALID_REQUEST');
    }
    const identity = await verifySecureRequest(req, 'accountLifecycle', payload, {
      requireIdempotency: true,
      uidLimit: { max: 5, windowMs: 60_000 },
    });
    const db = getAdminFirestore();
    const profile = await resolveOwnedProfile(db, identity.uid);
    if (payload.action === 'freeze') return sendJson(res, 200, await freezeAccount(db, profile, true));
    if (payload.action === 'unfreeze') return sendJson(res, 200, await freezeAccount(db, profile, false));
    return sendJson(res, 200, await deleteAccount(db, identity.uid, profile));
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const known = new Set([
      'AUTH_HEADERS_REQUIRED', 'AUTH_TOKEN_INVALID', 'APP_CHECK_INVALID',
      'APP_CHECK_PROJECT_MISMATCH', 'AUTH_OR_APP_CHECK_REQUIRED',
      'FIREBASE_SERVICE_ACCOUNT_MISSING', 'FIREBASE_SERVICE_ACCOUNT_INVALID',
      'FIREBASE_SERVICE_ACCOUNT_PROJECT_MISMATCH', 'FIREBASE_AUTH_VERIFIER_UNAVAILABLE',
      'RATE_LIMITED', 'SECURITY_CONFIGURATION_MISSING', 'INVALID_REQUEST',
      'ACCOUNT_PROFILE_NOT_FOUND', 'ACCOUNT_PROFILE_AMBIGUOUS', 'ADMIN_ACCOUNT_PROTECTED',
    ]);
    const code = known.has(error.code) ? error.code : 'ACCOUNT_ACTION_FAILED';
    if (status >= 500) console.error('[Account lifecycle] request failed:', error?.message || error);
    return sendJson(res, status, { error: code });
  }
};
