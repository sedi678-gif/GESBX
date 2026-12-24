const { publicationTimes } = require('../services/postExpiry');
const {
  ApiError,
  FieldValue,
  applyCors,
  getAdminFirestore,
  sha256,
  sendJson,
  verifySecureRequest,
  getAdminAuth,
  enforceClientRateLimits,
  getClientIp,
  header,
} = require('../services/apiSecurity');
const { r2Request } = require('../services/r2Storage');
const { writeXpLedgerTx, isXpEnabled, calculatePostXp, bakuDayKey, POST_DAILY_LIMIT } = require('../functions/src/xpEngine');
const { settlePendingReferralsForPlayer } = require('../services/xpReferralAutomation');

const ADMIN_PROFILE_ID = '98';
const POST_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const USER_ID_PATTERN = /^\d{1,20}$/;
const MAX_CHUNKS = 64;
const MAX_CHUNK_BASE64_CHARS = 980_000;
const MAX_REVIEW_CHUNKS_PER_REQUEST = 4;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 40 * 1024 * 1024;
const ALLOWED_CONTENT_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp',
  'video/mp4', 'video/webm', 'video/quicktime',
]);

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function assertExactKeys(payload, expected) {
  const actual = Object.keys(payload).sort();
  const sortedExpected = [...expected].sort();
  if (actual.length !== sortedExpected.length
    || actual.some((key, index) => key !== sortedExpected[index])) {
    throw new ApiError(400, 'INVALID_REQUEST');
  }
}

async function assertSuperAdmin(db, uid) {
  const adminSnap = await db.doc(`users/${ADMIN_PROFILE_ID}`).get();
  const admin = adminSnap.data() || {};
  if (!adminSnap.exists || admin.firebaseUid !== uid
    || admin.role !== 'super_admin' || admin.isAdmin !== true) {
    throw new ApiError(403, 'ADMIN_REVIEW_FORBIDDEN');
  }
}

function base64Bytes(value) {
  if (typeof value !== 'string' || !value.length || value.length > MAX_CHUNK_BASE64_CHARS
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new ApiError(409, 'MEDIA_INVALID');
  }
  const bytes = Buffer.from(value, 'base64');
  if (bytes.toString('base64') !== value) throw new ApiError(409, 'MEDIA_INVALID');
  return bytes;
}

function validateCompleteMedia(post, chunkDocs) {
  if (!Array.isArray(chunkDocs) || !chunkDocs.length || chunkDocs.length > MAX_CHUNKS) {
    throw new ApiError(409, 'MEDIA_INCOMPLETE');
  }

  const first = chunkDocs[0].data();
  const chunkCount = Number(first.chunkCount);
  const contentType = String(first.contentType || '');
  if (!Number.isInteger(chunkCount) || chunkCount < 1 || chunkCount > MAX_CHUNKS
    || chunkCount !== chunkDocs.length || !ALLOWED_CONTENT_TYPES.has(contentType)) {
    throw new ApiError(409, 'MEDIA_INCOMPLETE');
  }

  const expectedMediaType = contentType.startsWith('image/') ? 'image' : 'video';
  if (post.mediaType !== expectedMediaType) throw new ApiError(409, 'MEDIA_INVALID');

  let totalBytes = 0;
  const parts = [];
  for (let index = 0; index < chunkDocs.length; index += 1) {
    const snapshot = chunkDocs[index];
    const chunk = snapshot.data() || {};
    if (snapshot.id !== String(index).padStart(3, '0')
      || Number(chunk.index) !== index
      || Number(chunk.chunkCount) !== chunkCount
      || chunk.contentType !== contentType
      || chunk.ownerId !== post.userId) {
      throw new ApiError(409, 'MEDIA_INVALID');
    }
    const bytes = base64Bytes(chunk.data);
    totalBytes += bytes.length;
    if (bytes.length > 700 * 1024) throw new ApiError(409, 'MEDIA_INVALID');
    parts.push(bytes);
  }

  const maxBytes = expectedMediaType === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (totalBytes <= 0 || totalBytes > maxBytes) throw new ApiError(409, 'MEDIA_TOO_LARGE');

  const header = Buffer.concat(parts).subarray(0, 12);
  const isJpeg = contentType === 'image/jpeg' && header.length >= 3
    && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  const isPng = contentType === 'image/png' && header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isWebp = contentType === 'image/webp' && header.toString('ascii', 0, 4) === 'RIFF'
    && header.toString('ascii', 8, 12) === 'WEBP';
  const isMp4 = ['video/mp4', 'video/quicktime'].includes(contentType)
    && header.toString('ascii', 4, 8) === 'ftyp';
  const isWebm = contentType === 'video/webm' && header.length >= 4
    && header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3;
  if (!(isJpeg || isPng || isWebp || isMp4 || isWebm)) {
    throw new ApiError(409, 'MEDIA_INVALID');
  }

  return { chunkCount, contentType, totalBytes };
}

function toPendingPost(snapshot, chunkCount) {
  const data = snapshot.data() || {};
  return {
    id: snapshot.id,
    userId: String(data.userId || ''),
    userName: String(data.userName || 'İstifadəçi'),
    title: String(data.title || ''),
    mediaType: data.mediaType === 'video' ? 'video' : 'image',
    createdAt: Number(data.createdAt) || 0,
    expiresAt: Number(data.expiresAt) || 0,
    chunkCount,
  };
}

async function listPendingPosts(db) {
  const snap = await db.collection('posts')
    .where('moderationStatus', '==', 'pending')
    .limit(100)
    .get();
  const now = Date.now();
  const rows = snap.docs
    .map((doc) => ({ doc, data: doc.data() || {} }))
    .filter(({ data }) => Number(data.expiresAt) > now)
    .sort((a, b) => Number(b.data.createdAt || 0) - Number(a.data.createdAt || 0))
    .slice(0, 50);

  return Promise.all(rows.map(async ({ doc }) => {
    const firstChunk = await db.doc(`posts/${doc.id}/media/000`).get();
    const chunkCount = firstChunk.exists ? Number(firstChunk.data()?.chunkCount) || 0 : 0;
    return toPendingPost(doc, chunkCount);
  }));
}

async function readPostMediaGroup(db, postId, startIndex, requestedCount) {
  const postRef = db.doc(`posts/${postId}`);
  const postSnap = await postRef.get();
  if (!postSnap.exists) throw new ApiError(404, 'POST_NOT_FOUND');
  const post = postSnap.data() || {};
  if (post.moderationStatus !== 'pending') throw new ApiError(409, 'POST_NOT_PENDING');

  const firstChunkSnap = await db.doc(`posts/${postId}/media/000`).get();
  if (!firstChunkSnap.exists) throw new ApiError(409, 'MEDIA_INCOMPLETE');
  const firstChunk = firstChunkSnap.data() || {};
  const chunkCount = Number(firstChunk.chunkCount);
  const contentType = String(firstChunk.contentType || '');
  if (!Number.isInteger(chunkCount) || chunkCount < 1 || chunkCount > MAX_CHUNKS
    || !ALLOWED_CONTENT_TYPES.has(contentType)
    || startIndex + requestedCount > chunkCount) {
    throw new ApiError(409, 'MEDIA_INCOMPLETE');
  }

  const indexes = Array.from({ length: requestedCount }, (_, offset) => startIndex + offset);
  const snapshots = await Promise.all(indexes.map((index) => db
    .doc(`posts/${postId}/media/${String(index).padStart(3, '0')}`).get()));
  const chunks = snapshots.map((snapshot, offset) => {
    if (!snapshot.exists) throw new ApiError(409, 'MEDIA_INCOMPLETE');
    const chunk = snapshot.data() || {};
    const index = indexes[offset];
    if (Number(chunk.index) !== index || Number(chunk.chunkCount) !== chunkCount
      || chunk.contentType !== contentType || chunk.ownerId !== post.userId) {
      throw new ApiError(409, 'MEDIA_INVALID');
    }
    base64Bytes(chunk.data);
    return { index, data: chunk.data };
  });
  return { contentType, chunkCount, chunks };
}

async function decidePost(db, postId, decision) {
  const postRef = db.doc(`posts/${postId}`);
  const mediaQuery = db.collection(`posts/${postId}/media`).orderBy('index', 'asc');
  return db.runTransaction(async (transaction) => {
    const [postSnap, chunksSnap] = await Promise.all([
      transaction.get(postRef),
      transaction.get(mediaQuery),
    ]);
    if (!postSnap.exists) throw new ApiError(404, 'POST_NOT_FOUND');
    const post = postSnap.data() || {};
    if (post.moderationStatus !== 'pending') throw new ApiError(409, 'POST_NOT_PENDING');
    const media = validateCompleteMedia(post, chunksSnap.docs);
    const now = Date.now();
    transaction.update(postRef, {
      ...(decision === 'approve' ? publicationTimes(now) : {}),
      moderationStatus: decision === 'approve' ? 'approved' : 'rejected',
      moderationProvider: 'manual-admin',
      moderationAdminId: ADMIN_PROFILE_ID,
      moderatedAt: now,
      mediaUrl: `/api/post-media?postId=${encodeURIComponent(postId)}`,
      mediaType: media.contentType.startsWith('video/') ? 'video' : 'image',
    });
    return { id: postId, status: decision === 'approve' ? 'approved' : 'rejected' };
  });
}

function validateUploadedMediaMetadata(post, metadataDocs, firstChunkSnapshot) {
  if (!Array.isArray(metadataDocs) || !metadataDocs.length || metadataDocs.length > MAX_CHUNKS
    || !firstChunkSnapshot?.exists) {
    throw new ApiError(409, 'MEDIA_INCOMPLETE');
  }

  const first = firstChunkSnapshot.data() || {};
  const chunkCount = Number(first.chunkCount);
  const contentType = String(first.contentType || '');
  if (!Number.isInteger(chunkCount) || chunkCount < 1 || chunkCount > MAX_CHUNKS
    || chunkCount !== metadataDocs.length || !ALLOWED_CONTENT_TYPES.has(contentType)) {
    throw new ApiError(409, 'MEDIA_INCOMPLETE');
  }

  const expectedMediaType = contentType.startsWith('image/') ? 'image' : 'video';
  if (post.mediaType !== expectedMediaType) throw new ApiError(409, 'MEDIA_INVALID');

  let totalBytes = 0;
  for (let index = 0; index < metadataDocs.length; index += 1) {
    const snapshot = metadataDocs[index];
    const chunk = snapshot.data() || {};
    const byteLength = Number(chunk.byteLength);
    if (snapshot.id !== String(index).padStart(3, '0')
      || Number(chunk.index) !== index
      || Number(chunk.chunkCount) !== chunkCount
      || chunk.contentType !== contentType
      || chunk.ownerId !== post.userId
      || !Number.isInteger(byteLength) || byteLength < 1 || byteLength > 700 * 1024) {
      throw new ApiError(409, 'MEDIA_INVALID');
    }
    totalBytes += byteLength;
  }

  const maxBytes = expectedMediaType === 'image' ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (totalBytes <= 0 || totalBytes > maxBytes) throw new ApiError(409, 'MEDIA_TOO_LARGE');

  const firstBytes = base64Bytes(first.data);
  if (firstBytes.length !== Number(first.byteLength)) throw new ApiError(409, 'MEDIA_INVALID');
  const header = firstBytes.subarray(0, 12);
  const isJpeg = contentType === 'image/jpeg' && header.length >= 3
    && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  const isPng = contentType === 'image/png' && header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isWebp = contentType === 'image/webp' && header.toString('ascii', 0, 4) === 'RIFF'
    && header.toString('ascii', 8, 12) === 'WEBP';
  const isMp4 = ['video/mp4', 'video/quicktime'].includes(contentType)
    && header.toString('ascii', 4, 8) === 'ftyp';
  const isWebm = contentType === 'video/webm' && header.length >= 4
    && header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3;
  if (!(isJpeg || isPng || isWebp || isMp4 || isWebm)) {
    throw new ApiError(409, 'MEDIA_INVALID');
  }

  return { chunkCount, contentType, totalBytes };
}

async function publishOwnedPost(db, identity, postId, userId, thumbnailUrl) {
  const userSnap = await db.doc(`users/${userId}`).get();
  if (!userSnap.exists || userSnap.data()?.firebaseUid !== identity.uid) {
    throw new ApiError(403, 'POST_OWNER_FORBIDDEN');
  }

  const postRef = db.doc(`posts/${postId}`);
  const initialPostSnap = await postRef.get();
  if (!initialPostSnap.exists) throw new ApiError(404, 'POST_NOT_FOUND');
  const initialPost = initialPostSnap.data() || {};
  if (initialPost.userId !== userId) throw new ApiError(403, 'POST_OWNER_FORBIDDEN');
  if (initialPost.moderationStatus === 'approved') return { id: postId, status: 'approved' };
  if (initialPost.moderationStatus !== 'pending') throw new ApiError(409, 'POST_NOT_PENDING');

  if (initialPost.mediaStorage === 'r2') {
    const key = String(initialPost.mediaPath || '');
    if (!key.startsWith(`posts/${userId}/${postId}/`)) throw new ApiError(409, 'MEDIA_INVALID');
    const object = await r2Request('HEAD', key);
    if (object.status === 404) throw new ApiError(409, 'MEDIA_INCOMPLETE');
    if (!object.ok) throw new ApiError(503, 'R2_UNAVAILABLE');
    const contentType = String(object.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const totalBytes = Number(object.headers.get('content-length'));
    if (!ALLOWED_CONTENT_TYPES.has(contentType)) throw new ApiError(409, 'MEDIA_INVALID');
    const isImage = contentType.startsWith('image/');
    const maxBytes = isImage ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
    if (!Number.isSafeInteger(totalBytes) || totalBytes < 1 || totalBytes > maxBytes
      || (initialPost.mediaType === 'image') !== isImage) throw new ApiError(409, 'MEDIA_TOO_LARGE');
    await postRef.update({
      ...(thumbnailUrl ? { thumbnailUrl } : {}),
      ...publicationTimes(),
      moderationStatus: 'approved',
      moderationProvider: 'verified-owner-publish-r2',
      moderatedAt: Date.now(),
      mediaUrl: `/api/post-media?postId=${encodeURIComponent(postId)}`,
      mediaStorage: 'r2',
    }, { lastUpdateTime: initialPostSnap.updateTime });
    return { id: postId, status: 'approved' };
  }

  const mediaQuery = db.collection(`posts/${postId}/media`).orderBy('index', 'asc');
  const metadataQuery = db.collection(`posts/${postId}/media`)
    .orderBy('index', 'asc')
    .select('ownerId', 'index', 'chunkCount', 'contentType', 'byteLength');
  const firstChunkRef = db.doc(`posts/${postId}/media/000`);
  return db.runTransaction(async (transaction) => {
    const [postSnap, chunksSnap, firstChunkSnap] = await Promise.all([
      transaction.get(postRef),
      transaction.get(metadataQuery),
      transaction.get(firstChunkRef),
    ]);
    if (!postSnap.exists) throw new ApiError(404, 'POST_NOT_FOUND');
    const post = postSnap.data() || {};
    if (post.userId !== userId) throw new ApiError(403, 'POST_OWNER_FORBIDDEN');
    if (post.moderationStatus === 'approved') return { id: postId, status: 'approved' };
    if (post.moderationStatus !== 'pending') throw new ApiError(409, 'POST_NOT_PENDING');

    // New uploads carry byteLength metadata, so publishing reads only tiny
    // metadata documents plus the first media chunk instead of downloading
    // up to 40 MB of base64 data inside a transaction. Legacy posts retain
    // the original full validation path.
    const hasByteLengths = chunksSnap.docs.every((chunk) => Number.isInteger(Number(chunk.data()?.byteLength)));
    let media;
    if (hasByteLengths) {
      media = validateUploadedMediaMetadata(post, chunksSnap.docs, firstChunkSnap);
    } else {
      const legacyChunks = await transaction.get(mediaQuery);
      media = validateCompleteMedia(post, legacyChunks.docs);
    }
    transaction.update(postRef, {
      ...(thumbnailUrl ? { thumbnailUrl } : {}),
      ...publicationTimes(),
      moderationStatus: 'approved',
      moderationProvider: 'verified-owner-publish',
      moderatedAt: Date.now(),
      mediaUrl: `/api/post-media?postId=${encodeURIComponent(postId)}`,
      mediaType: media.contentType.startsWith('video/') ? 'video' : 'image',
    });
    return { id: postId, status: 'approved' };
  });
}


async function awardFirstTenPostXp(db, identity, postId, userId) {
  const playerRef = db.doc(`players/${userId}`);
  const userRef = db.doc(`users/${userId}`);
  const now = Date.now();
  const dayKey = bakuDayKey(now);
  const counterRef = db.doc(`xp_post_counters/${userId}_${dayKey}`);
  const rewardRef = db.doc(`xp_post_rewards/${postId}`);
  const ledgerRef = db.doc(`xp_ledger/${sha256(`post:${postId}`).slice(0, 48)}`);
  return db.runTransaction(async (tx) => {
    const [rewardSnap, playerSnap, userSnap, counterSnap, postSnap] = await Promise.all([
      tx.get(rewardRef), tx.get(playerRef), tx.get(userRef), tx.get(counterRef), tx.get(db.doc(`posts/${postId}`)),
    ]);
    if (!postSnap.exists || String(postSnap.data()?.userId) !== userId || postSnap.data()?.moderationStatus !== 'approved') return { xp: 0, reason: 'post_not_approved' };
    if (rewardSnap.exists) return {
      xp: Number(rewardSnap.data()?.amount) || 0, duplicate: true,
      shouldCheckReferral: Number(rewardSnap.data()?.amount) > 0 && playerSnap.data()?.hasAppliedReferral === true,
    };
    if (!playerSnap.exists || !userSnap.exists
      || playerSnap.data()?.firebaseUid !== identity.uid || userSnap.data()?.firebaseUid !== identity.uid) {
      return { xp: 0, reason: 'profile_not_linked' };
    }
    const player = playerSnap.data() || {};
    const user = userSnap.data() || {};
    if (player.frozen === true || player.banned === true || user.frozen === true || user.banned === true) {
      return { xp: 0, reason: 'profile_unavailable' };
    }
    const postCount = Math.max(0, Math.trunc(Number(counterSnap.data()?.count) || 0));
    const xpEnabled = isXpEnabled(player);
    const amount = xpEnabled ? calculatePostXp(postCount + 1) : 0;
    const nextCount = xpEnabled ? Math.min(POST_DAILY_LIMIT, postCount + 1) : postCount;
    const xpBefore = Math.max(0, Math.round((Number(player.xp) || 0) * 10) / 10);
    const xpAfter = xpBefore + amount;
    tx.create(rewardRef, {
      userId, postId, amount, postNumber: nextCount,
      reason: amount ? 'first_ten_posts' : (xpEnabled ? 'post_limit_reached' : 'xp_mode_disabled'),
      createdAt: FieldValue.serverTimestamp(),
    });
    if (nextCount !== postCount) tx.set(counterRef, { userId, count: nextCount, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    if (amount > 0) {
      tx.set(playerRef, { updatedAt: now }, { merge: true });
      writeXpLedgerTx({
        tx, db, FieldValue, ref: ledgerRef,
        input: {
          uid: identity.uid, playerId: userId,
          name: player.displayName || player.username || player.name || userId,
          operationId: `post:${postId}`, type: 'post_create', amount,
          xpAfter, source: postId, allianceId: player.allianceId || '',
          allianceName: player.allianceName || '',
          result: { xp: amount, postNumber: nextCount, xpAfter },
          now,
        },
      });
    }
    return {
      xp: amount, postNumber: nextCount, xpAfter,
      shouldCheckReferral: amount > 0 && player.hasAppliedReferral === true,
    };
  });
}

async function recordAdminSession(db, identity, displayName, active) {
  const operationId = sha256(`${identity.uid}:adminModeratePost:${identity.operationId}`).slice(0, 40);
  const operationRef = db.doc(`operation_ledger/${operationId}`);
  const commandRef = db.doc(`admin_commands/${operationId}`);
  const sessionRef = db.doc(`admin_sessions/${ADMIN_PROFILE_ID}`);
  const previousAdminRef = db.doc('users/92');
  const previousSessionRef = db.doc('admin_sessions/92');
  const adminConfigRef = db.doc('app_config/admin');
  const now = Date.now();
  const result = { active };
  await db.runTransaction(async (transaction) => {
    const [operationSnap, sessionSnap] = await Promise.all([
      transaction.get(operationRef),
      transaction.get(sessionRef),
    ]);
    if (operationSnap.exists) return;
    transaction.set(sessionRef, {
      adminId: ADMIN_PROFILE_ID,
      adminUid: identity.uid,
      displayName,
      active,
      ...(active ? { lastLoginAt: now } : { lastLogoutAt: now }),
    }, { merge: true });
    transaction.create(commandRef, {
      adminId: ADMIN_PROFILE_ID,
      adminUid: identity.uid,
      action: active ? 'admin_login' : 'admin_logout',
      details: { displayName },
      createdAt: now,
      wasActive: sessionSnap.exists && sessionSnap.data()?.active === true,
    });
    transaction.create(operationRef, {
      authUid: identity.uid,
      operationId: identity.operationId,
      action: 'recordAdminSession',
      result,
      createdAt: now,
    });
  });
  return result;
}

function isConfiguredAdminUid(uid) {
  const configured = [process.env.ADMIN_FIREBASE_UIDS, process.env.ADMIN_UIDS]
    .filter(Boolean)
    .join(',')
    .split(/[\s,]+/)
    .map((value) => value.trim())
    .filter(Boolean);
  return configured.includes(uid);
}

async function bootstrapOrRecordAdmin(db, identity, displayName) {
  const operationId = sha256(`${identity.uid}:bootstrapAdminPanel:${identity.operationId}`).slice(0, 40);
  const operationRef = db.doc(`operation_ledger/${operationId}`);
  const commandRef = db.doc(`admin_commands/${operationId}`);
  const userRef = db.doc(`users/${ADMIN_PROFILE_ID}`);
  const playerRef = db.doc(`players/${ADMIN_PROFILE_ID}`);
  const sessionRef = db.doc(`admin_sessions/${ADMIN_PROFILE_ID}`);
  const previousAdminRef = db.doc('users/92');
  const previousSessionRef = db.doc('admin_sessions/92');
  const adminConfigRef = db.doc('app_config/admin');
  const now = Date.now();
  const result = { userId: ADMIN_PROFILE_ID, active: true };

  await db.runTransaction(async (transaction) => {
    const [operationSnap, userSnap, playerSnap, sessionSnap, previousAdminSnap] = await Promise.all([
      transaction.get(operationRef),
      transaction.get(userRef),
      transaction.get(playerRef),
      transaction.get(sessionRef),
      transaction.get(previousAdminRef),
    ]);
    if (operationSnap.exists) return;
    if (!userSnap.exists || userSnap.data()?.firebaseUid !== identity.uid) {
      throw new ApiError(403, 'ADMIN_PROFILE_NOT_BOUND');
    }
    const user = userSnap.data() || {};
    const alreadyAdmin = user.role === 'super_admin' && user.isAdmin === true;
    const hasPartialAdminRole = user.role === 'super_admin' || user.isAdmin === true;
    const player = playerSnap.data() || {};
    if (playerSnap.exists && player.firebaseUid && player.firebaseUid !== identity.uid) {
      throw new ApiError(403, 'ADMIN_PROFILE_NOT_BOUND');
    }
    const ownsVerifiedProfile = user.firebaseUid === identity.uid
      && playerSnap.exists
      && player.firebaseUid === identity.uid
      && Boolean(player.identityVerifiedAt);
    if (!alreadyAdmin && !hasPartialAdminRole
      && !isConfiguredAdminUid(identity.uid) && !ownsVerifiedProfile) {
      throw new ApiError(403, 'ADMIN_PROFILE_NOT_BOUND');
    }

    if (!alreadyAdmin) {
      transaction.set(userRef, {
        id: ADMIN_PROFILE_ID,
        role: 'super_admin',
        isAdmin: true,
        isModerator: true,
        canViewReports: true,
        canAccessAdminPanel: true,
        firebaseUid: identity.uid,
        updatedAt: now,
      }, { merge: true });
    }

    // Callable admin operations also verify the paired player profile.
    // Bootstrap the reserved profile for the already-authorized UID so
    // adminUid() does not reject every moderation/economy action.
    transaction.set(playerRef, {
      odId: ADMIN_PROFILE_ID,
      firebaseUid: identity.uid,
      identityVerifiedAt: player.identityVerifiedAt || now,
      updatedAt: now,
    }, { merge: true });
    transaction.set(sessionRef, {
      adminId: ADMIN_PROFILE_ID,
      adminUid: identity.uid,
      displayName,
      active: true,
      lastLoginAt: now,
    }, { merge: true });
    transaction.set(adminConfigRef, { superAdminId: ADMIN_PROFILE_ID, updatedAt: now }, { merge: true });
    if (previousAdminSnap.exists) {
      transaction.set(previousAdminRef, {
        role: 'user',
        isAdmin: false,
        isModerator: false,
        canViewReports: false,
        canAccessAdminPanel: false,
        updatedAt: now,
      }, { merge: true });
    }
    transaction.set(previousSessionRef, {
      active: false,
      migratedToProfileId: ADMIN_PROFILE_ID,
      lastLogoutAt: now,
    }, { merge: true });
    transaction.create(commandRef, {
      adminId: ADMIN_PROFILE_ID,
      adminUid: identity.uid,
      action: alreadyAdmin ? 'admin_login' : 'bootstrap_super_admin',
      details: { displayName },
      createdAt: now,
      wasActive: sessionSnap.exists && sessionSnap.data()?.active === true,
    });
    transaction.create(operationRef, {
      authUid: identity.uid,
      operationId: identity.operationId,
      action: 'bootstrapAdminPanel',
      result,
      createdAt: now,
    });
  });
  return result;
}

module.exports = async function adminModeratePostHandler(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  }

  try {
    const payload = isPlainObject(req.body) ? req.body : {};
    let identity;
    if (payload.action === 'publish') {
      // Publishing one's own post is protected by Firebase Auth + strict owner/media
      // validation. Do not make ordinary sharing depend on reCAPTCHA App Check,
      // which can fail on native WebView devices even when the user is signed in.
      const authorization = header(req, 'authorization').match(/^Bearer\s+(.+)$/i);
      const installationId = header(req, 'x-firebase-installation-id').trim();
      if (!authorization || !/^[A-Za-z0-9_-]{8,200}$/.test(installationId)) {
        throw new ApiError(401, 'AUTH_HEADERS_REQUIRED');
      }
      let decoded;
      try {
        decoded = await getAdminAuth().verifyIdToken(authorization[1], true);
      } catch {
        throw new ApiError(401, 'AUTH_TOKEN_INVALID');
      }
      if (!decoded?.uid) throw new ApiError(401, 'AUTH_REQUIRED');
      await enforceClientRateLimits(
        decoded.uid, installationId, getClientIp(req), 'publishOwnedPost',
        { max: 20, windowMs: 60_000 }
      );
      identity = { uid: decoded.uid, operationId: header(req, 'idempotency-key').trim() };
    } else {
      identity = await verifySecureRequest(req, 'adminModeratePost', payload, {
        requireIdempotency: true,
        uidLimit: { max: 100, windowMs: 60_000 },
      });
    }
    const db = getAdminFirestore();
    if (payload.action === 'bootstrap') {
      assertExactKeys(payload, ['action', 'displayName']);
      const displayName = String(payload.displayName || '').trim();
      if (!displayName || displayName.length > 100) throw new ApiError(400, 'INVALID_REQUEST');
      return sendJson(res, 200, await bootstrapOrRecordAdmin(db, identity, displayName));
    }
    if (payload.action === 'publish') {
      const allowedPublishKeys = ['action', 'postId', 'userId'];
      if (Object.prototype.hasOwnProperty.call(payload, 'thumbnailUrl')) allowedPublishKeys.push('thumbnailUrl');
      assertExactKeys(payload, allowedPublishKeys);
      const postId = String(payload.postId || '');
      const userId = String(payload.userId || '');
      if (!POST_ID_PATTERN.test(postId) || !USER_ID_PATTERN.test(userId)) {
        throw new ApiError(400, 'INVALID_REQUEST');
      }
      const thumbnailUrl = payload.thumbnailUrl === undefined ? undefined : String(payload.thumbnailUrl);
      if (thumbnailUrl !== undefined && (!thumbnailUrl.startsWith('data:image/jpeg;base64,') || thumbnailUrl.length > 300_000)) {
        throw new ApiError(400, 'THUMBNAIL_INVALID');
      }
      const published = await publishOwnedPost(db, identity, postId, userId, thumbnailUrl);
      const reward = await awardFirstTenPostXp(db, identity, postId, userId);
      if (reward.shouldCheckReferral) {
        await settlePendingReferralsForPlayer(db, userId, { referred: true }).catch((error) => {
          console.error('[XP referral automation] post reward settlement failed:', error?.message || error);
        });
      }
      return sendJson(res, 200, { ...published, xp: reward.xp, xpPostNumber: reward.postNumber || null });
    }

    await assertSuperAdmin(db, identity.uid);

    if (payload.action === 'session') {
      assertExactKeys(payload, ['action', 'displayName', 'active']);
      const displayName = String(payload.displayName || '').trim();
      if (typeof payload.active !== 'boolean' || !displayName || displayName.length > 100) {
        throw new ApiError(400, 'INVALID_REQUEST');
      }
      return sendJson(res, 200, await recordAdminSession(db, identity, displayName, payload.active));
    }
    if (payload.action === 'list') {
      assertExactKeys(payload, ['action']);
      return sendJson(res, 200, { posts: await listPendingPosts(db) });
    }
    if (payload.action === 'media') {
      assertExactKeys(payload, ['action', 'postId', 'startIndex', 'count']);
      const postId = String(payload.postId || '');
      const startIndex = Number(payload.startIndex);
      const count = Number(payload.count);
      if (!POST_ID_PATTERN.test(postId) || !Number.isInteger(startIndex) || startIndex < 0
        || !Number.isInteger(count) || count < 1 || count > MAX_REVIEW_CHUNKS_PER_REQUEST) {
        throw new ApiError(400, 'INVALID_REQUEST');
      }
      return sendJson(res, 200, await readPostMediaGroup(db, postId, startIndex, count));
    }
    if (payload.action === 'decide') {
      assertExactKeys(payload, ['action', 'postId', 'decision']);
      const postId = String(payload.postId || '');
      if (!POST_ID_PATTERN.test(postId) || !['approve', 'reject'].includes(payload.decision)) {
        throw new ApiError(400, 'INVALID_REQUEST');
      }
      return sendJson(res, 200, await decidePost(db, postId, payload.decision));
    }
    throw new ApiError(400, 'INVALID_REQUEST');
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const knownCodes = new Set([
      'AUTH_HEADERS_REQUIRED', 'AUTH_TOKEN_INVALID', 'APP_CHECK_INVALID',
      'APP_CHECK_PROJECT_MISMATCH', 'AUTH_OR_APP_CHECK_REQUIRED',
      'FIREBASE_SERVICE_ACCOUNT_MISSING', 'FIREBASE_SERVICE_ACCOUNT_INVALID',
      'FIREBASE_SERVICE_ACCOUNT_PROJECT_MISMATCH', 'FIREBASE_AUTH_VERIFIER_UNAVAILABLE',
      'ADMIN_PROFILE_NOT_BOUND', 'ADMIN_BOOTSTRAP_NOT_CONFIGURED',
      'PLAY_INTEGRITY_REQUIRED', 'PLAY_INTEGRITY_NOT_CONFIGURED', 'PLAY_INTEGRITY_REJECTED',
      'PLAY_INTEGRITY_UNAVAILABLE', 'RATE_LIMITED', 'SECURITY_CONFIGURATION_MISSING',
      'INVALID_REQUEST', 'ADMIN_REVIEW_FORBIDDEN', 'POST_OWNER_FORBIDDEN', 'POST_NOT_FOUND', 'POST_NOT_PENDING',
      'MEDIA_INCOMPLETE', 'MEDIA_INVALID', 'MEDIA_TOO_LARGE', 'THUMBNAIL_INVALID', 'R2_CONFIGURATION_MISSING', 'R2_UNAVAILABLE',
    ]);
    const code = knownCodes.has(error.code) ? error.code : 'POST_MODERATION_UNAVAILABLE';
    if (status >= 500) console.error('admin-moderate-post failed:', error.message);
    return sendJson(res, status, { error: code });
  }
};
