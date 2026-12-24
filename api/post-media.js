const { live } = require('../services/postExpiry');
const {
  ApiError,
  applyCors,
  getAdminFirestore,
  getAdminAuth,
  enforceClientRateLimits,
  getClientIp,
  header,
  sendJson,
} = require('../services/apiSecurity');
const { r2Request, presignPut, presignGet } = require('../services/r2Storage');

const POST_ID_PATTERN = /^[A-Za-z0-9_-]{1,150}$/;
const MAX_MEDIA_CHUNKS = 64;
// Redirect playback directly to a short-lived R2 URL. The approved post
// metadata is cached briefly so media segments do not repeatedly read Firestore.
const approvedPostCache = new Map();
const APPROVED_POST_CACHE_TTL_MS = 60_000;
function getApprovedPostCache(postId) {
  const entry = approvedPostCache.get(postId);
  if (!entry || entry.expiresAt <= Date.now()) {
    if (entry) approvedPostCache.delete(postId);
    return null;
  }
  return entry.value;
}
function setApprovedPostCache(postId, value) {
  if (approvedPostCache.size >= 1000) {
    const oldestKey = approvedPostCache.keys().next().value;
    if (oldestKey) approvedPostCache.delete(oldestKey);
  }
  approvedPostCache.set(postId, { value, expiresAt: Date.now() + APPROVED_POST_CACHE_TTL_MS });
}

const CONTENT_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp',
  'video/mp4', 'video/webm', 'video/quicktime',
]);

function isValidChunk(chunk, index, chunkCount, ownerId, contentType) {
  return Number(chunk.index) === index
    && Number(chunk.chunkCount) === chunkCount
    && chunk.contentType === contentType
    && chunk.ownerId === ownerId
    && typeof chunk.data === 'string'
    && chunk.data.length > 0 && chunk.data.length <= 980_000
    && /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(chunk.data);
}


function redirectToR2(res, key, method, expiresAt) {
  const ttl = Math.min(3600, Math.floor((expiresAt - Date.now()) / 1000));
  if (!(ttl > 0)) return sendJson(res, 404, { error: 'MEDIA_NOT_FOUND' });
  const signedUrl = presignGet(key, ttl, method);
  res.status(302);
  res.setHeader('Location', signedUrl);
  res.setHeader('Cache-Control', 'public, max-age=' + Math.min(60, ttl));
  res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=' + Math.min(60, ttl));
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.end();
}

async function migrateLegacyMediaToR2(db, postId, post) {
  const ownerId = String(post.userId || '');
  const chunksSnap = await db.collection(`posts/${postId}/media`).orderBy('index', 'asc').get();
  const chunks = chunksSnap.docs.map((snapshot) => snapshot.data() || {});
  if (!chunks.length || chunks.length > MAX_MEDIA_CHUNKS) throw new ApiError(404, 'MEDIA_NOT_FOUND');
  const first = chunks[0];
  const contentType = String(first.contentType || '').toLowerCase();
  const chunkCount = Number(first.chunkCount);
  if (!CONTENT_TYPES.has(contentType) || !Number.isInteger(chunkCount)
    || chunkCount !== chunks.length || chunkCount < 1 || chunkCount > MAX_MEDIA_CHUNKS) {
    throw new ApiError(500, 'MEDIA_INVALID');
  }
  const buffers = [];
  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index];
    if (!isValidChunk(chunk, index, chunkCount, ownerId, contentType)) {
      throw new ApiError(500, 'MEDIA_INVALID');
    }
    buffers.push(Buffer.from(chunk.data, 'base64'));
  }
  const body = Buffer.concat(buffers);
  const isImage = contentType.startsWith('image/');
  const maxBytes = isImage ? 8 * 1024 * 1024 : 40 * 1024 * 1024;
  if (!body.length || body.length > maxBytes || (post.mediaType === 'image') !== isImage) {
    throw new ApiError(413, 'MEDIA_TOO_LARGE');
  }
  const key = `posts/${ownerId}/${postId}/legacy-media`;
  const uploaded = await r2Request('PUT', key, { 'content-type': contentType }, body);
  if (!uploaded.ok) throw new ApiError(502, 'R2_UNAVAILABLE');
  await db.doc(`posts/${postId}`).update({
    mediaStorage: 'r2', mediaPath: key,
    mediaUrl: `/api/post-media?postId=${encodeURIComponent(postId)}`,
    mediaType: isImage ? 'image' : 'video',
    legacyMediaMigratedAt: Date.now(),
  });
  return key;
}

module.exports = async function postMediaHandler(req, res) {
  if (applyCors(req, res, 'GET, HEAD, POST, OPTIONS')) return;

  const postId = String(req.query?.postId || '').trim();
  if (!POST_ID_PATTERN.test(postId)) return sendJson(res, 400, { error: 'INVALID_POST_ID' });

  if (req.method === 'POST') {
    try {
      const authorization = header(req, 'authorization');
      const match = authorization.match(/^Bearer\s+(.+)$/i);
      if (!match) throw new ApiError(401, 'AUTH_HEADERS_REQUIRED');
      const installationId = header(req, 'x-firebase-installation-id').trim();
      if (!/^[A-Za-z0-9_-]{10,256}$/.test(installationId)) throw new ApiError(400, 'INVALID_REQUEST');
      const identity = await getAdminAuth().verifyIdToken(match[1], true);
      await enforceClientRateLimits(identity.uid, installationId, getClientIp(req), 'post-media-upload', { max: 20, windowMs: 60_000 });

      const db = getAdminFirestore();
      const postSnap = await db.doc(`posts/${postId}`).get();
      if (!postSnap.exists) throw new ApiError(404, 'POST_NOT_FOUND');
      const post = postSnap.data() || {};
      const userId = String(post.userId || '');
      const userSnap = await db.doc(`users/${userId}`).get();
      if (!userSnap.exists || userSnap.data()?.firebaseUid !== identity.uid) throw new ApiError(403, 'POST_OWNER_FORBIDDEN');
      if (post.moderationStatus !== 'pending' || post.mediaStorage !== 'r2') throw new ApiError(409, 'MEDIA_PATH_INVALID');

      const key = String(post.mediaPath || '');
      if (!key.startsWith(`posts/${userId}/${postId}/`)) throw new ApiError(400, 'MEDIA_PATH_INVALID');
      const contentType = String(req.query?.contentType || '').split(';')[0].trim().toLowerCase();
      const size = Number(req.query?.size);
      if (!CONTENT_TYPES.has(contentType)) throw new ApiError(400, 'MEDIA_INVALID');
      const isImage = contentType.startsWith('image/');
      const maxBytes = isImage ? 8 * 1024 * 1024 : 40 * 1024 * 1024;
      if (!Number.isSafeInteger(size) || size < 1 || size > maxBytes
        || (post.mediaType === 'image') !== isImage) throw new ApiError(413, 'MEDIA_TOO_LARGE');

      return sendJson(res, 200, { uploadUrl: presignPut(key, contentType), key });
    } catch (error) {
      const authFailure = String(error?.code || '').startsWith('auth/');
      const status = error instanceof ApiError ? error.status : (authFailure ? 401 : 500);
      const known = new Set(['AUTH_HEADERS_REQUIRED', 'AUTH_TOKEN_INVALID', 'RATE_LIMITED', 'R2_CONFIGURATION_MISSING', 'INVALID_REQUEST', 'POST_NOT_FOUND', 'POST_OWNER_FORBIDDEN', 'MEDIA_PATH_INVALID', 'MEDIA_INVALID', 'MEDIA_TOO_LARGE']);
      const code = authFailure ? 'AUTH_TOKEN_INVALID' : (known.has(error.code) ? error.code : 'MEDIA_UPLOAD_UNAVAILABLE');
      if (status >= 500) console.error('Post media upload signing failed:', error?.message || error);
      return sendJson(res, status, { error: code });
    }
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD, POST, OPTIONS');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  }

  try {
    const db = getAdminFirestore();
    let post = getApprovedPostCache(postId);
    if (!post) {
      const postSnap = await db.doc(`posts/${postId}`).get();
      if (!postSnap.exists || postSnap.data()?.moderationStatus !== 'approved') {
        return sendJson(res, 404, { error: 'MEDIA_NOT_FOUND' });
      }
      post = postSnap.data() || {};
      setApprovedPostCache(postId, post);
    }
    if (!live(post)) {
      approvedPostCache.delete(postId);
      return sendJson(res, 404, { error: 'MEDIA_NOT_FOUND' });
    }
    if (post.mediaStorage === 'r2') {
      const key = String(post.mediaPath || '');
      if (!key.startsWith(`posts/${post.userId}/${postId}/`)) return sendJson(res, 404, { error: 'MEDIA_NOT_FOUND' });
      return redirectToR2(res, key, req.method, post.expiresAt);
    }
    const migratedKey = await migrateLegacyMediaToR2(db, postId, post);
    post = { ...post, mediaStorage: 'r2', mediaPath: migratedKey };
    setApprovedPostCache(postId, post);
    return redirectToR2(res, migratedKey, req.method, post.expiresAt);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const known = new Set(['AUTH_HEADERS_REQUIRED', 'AUTH_TOKEN_INVALID', 'RATE_LIMITED', 'R2_CONFIGURATION_MISSING', 'INVALID_POST_ID', 'POST_NOT_FOUND', 'POST_OWNER_FORBIDDEN', 'MEDIA_PATH_INVALID', 'MEDIA_INVALID']);
    const code = known.has(error.code) ? error.code : 'MEDIA_UNAVAILABLE';
    if (status >= 500) console.error('Post media handler failed:', error?.message || error);
    return sendJson(res, status, { error: code });
  }
};

module.exports.config = { api: { bodyParser: false } };
