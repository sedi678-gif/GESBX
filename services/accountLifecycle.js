const { r2Request } = require('./r2Storage');
const { getAuth } = require('firebase-admin/auth');
const { getStorage } = require('firebase-admin/storage');
const { FieldValue, ApiError, applyCors, getAdminApp, getAdminFirestore, sendJson, verifySecureRequest } = require('./apiSecurity');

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
  const playerRef = db.doc(`players/${profile.id}`);
  await db.runTransaction(async tx => {
    const [current, player] = await Promise.all([tx.get(profile.ref), tx.get(playerRef)]);
    const data = current.data() || {};
    if (!current.exists || data.banned || (data.frozen && data.frozenBy !== 'self') || data.deletionPending) throw new ApiError(403, 'ACCOUNT_RESTRICTED');
    tx.set(profile.ref, { frozen, frozenAt: frozen ? now : null, ...(frozen ? { frozenBy: 'self' } : { frozenBy: FieldValue.delete(), unfrozenAt: now }), updatedAt: now }, { merge: true });
    if (player.exists) tx.set(playerRef, { frozen, updatedAt: now }, { merge: true });
    if (frozen) tx.delete(db.doc(`public_players/${profile.id}`));
  });
  return { frozen };
}

async function deleteAccount(db, uid, profile) {
  const userId = profile.id;
  // Freeze before destructive work. Never silently discard funds or dissolve an alliance.
  const playerRef = db.doc(`players/${userId}`);
  const walletRef = db.doc(`user_wallets/${userId}`);
  const jobRef = db.doc(`account_deletion_jobs/${uid}`);
  const reviewRef = db.doc(`support_requests/account_delete_${uid}`);
  const remainderRef = db.doc(`ad_wallet_remainders/${userId}`);
  const pending = await db.runTransaction(async tx => {
    const [current, player, wallet, usdPending, aznPending, remainder, review] = await Promise.all([
      tx.get(profile.ref), tx.get(playerRef), tx.get(walletRef),
      tx.get(db.collection('paypal_withdrawals').where('playerId', '==', userId)),
      tx.get(db.collection('withdrawal_requests').where('playerId', '==', userId)),
      tx.get(remainderRef), tx.get(reviewRef),
    ]);
    if (!current.exists || current.data()?.firebaseUid !== uid) throw new ApiError(403, 'ACCOUNT_RESTRICTED');
    const state = player.data() || {};
    if (state.allianceId) throw new ApiError(409, 'LEAVE_ALLIANCE_FIRST');
    if (Number(state.manat || 0) > 0 || Number(state.coins || 0) > 0 || Number(wallet.data()?.balance || 0) > 0 || Number(remainder.data()?.units || 0) > 0 || usdPending.docs.some(d => ['PENDING', 'PROCESSING'].includes(d.data().status)) || aznPending.docs.some(d => !['rejected', 'completed', 'failed', 'cancelled', 'paid'].includes(d.data().status))) {
      if (!review.exists) tx.create(reviewRef, { userId, subject: 'Hesab silinməsi: balansın yoxlanması',
        message: 'İstifadəçi hesabın silinməsini istəyir. Qalan balans və çıxarışlar admin tərəfindən yoxlanmalıdır.',
        status: 'open', createdAt: Date.now() });
      return true;
    }
    tx.set(jobRef, { userId, status: 'cleanup', updatedAt: Date.now() }, { merge: true });
    tx.set(profile.ref, { frozen: true, frozenBy: 'self', deletionPending: true, updatedAt: Date.now() }, { merge: true });
    if (player.exists) tx.set(playerRef, { frozen: true, updatedAt: Date.now() }, { merge: true });
    return false;
  });
  if (pending) return { deleted: false, reviewPending: true };
  const chats = await db.collection('private_chats').where('participants', 'array-contains', userId).get();
  // R2 and legacy media are removed before deleting the source post, allowing retry.
  const posts = await db.collection('posts').where('userId', '==', userId).get();
  for (const post of posts.docs) {
    const data = post.data();
    if (data.mediaStorage === 'r2') {
      const key = String(data.mediaPath || '');
      if (!key.startsWith(`posts/${userId}/${post.id}/`)) throw new ApiError(409, 'ACCOUNT_MEDIA_INVALID');
      const response = await r2Request('DELETE', key);
      if (!response.ok && response.status !== 404) throw new ApiError(502, 'ACCOUNT_MEDIA_CLEANUP_FAILED');
    }
    await db.recursiveDelete(post.ref);
  }
  const queries = [
    db.collection('reel_signal_events').where('userId', '==', uid),
    db.collection('global_chat').where('userId', '==', userId),
    db.collection('alliance_chat').where('userId', '==', userId),
    db.collection('post_comments').where('userId', '==', userId),
    db.collection('post_likes').where('userId', '==', userId),
    db.collection('follows').where('followerId', '==', userId),
    db.collection('follows').where('followingId', '==', userId),
    db.collection('blocks').where('blockerId', '==', userId),
    db.collection('blocks').where('blockedId', '==', userId),
    db.collection('reports').where('reporterId', '==', userId),
    db.collection('post_comment_likes').where('userId', '==', userId),
    db.collection('alliance_notifications').where('userId', '==', userId),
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
  // Keep chat references until media cleanup succeeds so retries can find their prefixes.
  await db.recursiveDelete(db.doc(`user_notifications/${userId}`));
  await db.recursiveDelete(db.doc(`user_message_reads/${userId}`));

  const bucket = getStorage(getAdminApp()).bucket('gesbx-c4312.firebasestorage.app');
  const prefixes = [
    `profiles/${userId}/`,
    `posts/${userId}/`,
    ...chats.docs.flatMap((chat) => [
      `chat_media/${chat.id}/`, `voice_messages/${chat.id}/`, `chat_files/${chat.id}/`,
    ]),
  ];
  await Promise.all(prefixes.map((prefix) => bucket.deleteFiles({ prefix })));
  await Promise.all(chats.docs.map((chat) => db.recursiveDelete(chat.ref)));

  const batch = db.batch();
  [
    db.doc(`players/${userId}`),
    db.doc(`public_players/${userId}`),
    db.doc(`user_presence/${userId}`),
    db.doc(`app_presence/${userId}`),
    db.doc(`user_settings/${userId}`),
    db.doc(`user_profile_scores/${uid}`),
    db.doc(`private_user_profiles/${uid}`),
    profile.ref,
  ].forEach((ref) => batch.delete(ref));
  batch.set(jobRef, { status: 'auth_pending', updatedAt: Date.now() }, { merge: true });
  await batch.commit();
  await getAuth(getAdminApp()).deleteUser(uid);
  await jobRef.delete();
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
    if (payload.action === 'delete' && (!identity.authTime || Date.now() / 1000 - identity.authTime > 300)) throw new ApiError(401, 'RECENT_LOGIN_REQUIRED');
    const db = getAdminFirestore();
    if (payload.action === 'delete') {
      const jobRef = db.doc(`account_deletion_jobs/${identity.uid}`);
      const job = await jobRef.get();
      if (job.data()?.status === 'auth_pending') {
        await getAuth(getAdminApp()).deleteUser(identity.uid);
        await jobRef.delete();
        return sendJson(res, 200, { deleted: true });
      }
    }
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
      'ACCOUNT_RESTRICTED', 'RECENT_LOGIN_REQUIRED', 'ACCOUNT_FUNDS_PENDING', 'LEAVE_ALLIANCE_FIRST', 'ACCOUNT_MEDIA_INVALID', 'ACCOUNT_MEDIA_CLEANUP_FAILED',
    ]);
    const code = known.has(error.code) ? error.code : 'ACCOUNT_ACTION_FAILED';
    if (status >= 500) console.error('[Account lifecycle] request failed:', error?.message || error);
    return sendJson(res, status, { error: code });
  }
};
