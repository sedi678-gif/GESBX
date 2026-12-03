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
const { r2Request, presignPut } = require('../services/r2Storage');
const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const POST_ID_PATTERN = /^[A-Za-z0-9_-]{1,150}$/;
const MAX_MEDIA_CHUNKS = 64;
const MEDIA_CHUNK_BYTES = 700 * 1024;

const MEDIA_CACHE_TTL_MS = 20_000;
const MEDIA_CACHE_MAX_BYTES = 8 * 1024 * 1024;
const mediaCache = new Map();
let mediaCacheBytes = 0;

// A browser can issue several Range requests while opening one video.
// Reuse the approved post metadata briefly instead of reading posts/{id}
// from Firestore for every media segment request.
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

function getMediaCache(key) {
  const entry = mediaCache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    if (entry) {
      mediaCache.delete(key);
      mediaCacheBytes -= entry.sizeBytes;
    }
    return null;
  }
  mediaCache.delete(key);
  mediaCache.set(key, entry);
  return entry.value;
}

function setMediaCache(key, value, sizeBytes) {
  const size = Math.max(1, Number(sizeBytes) || 1);
  if (size > MEDIA_CACHE_MAX_BYTES) return;
  const previous = mediaCache.get(key);
  if (previous) {
    mediaCache.delete(key);
    mediaCacheBytes -= previous.sizeBytes;
  }
  while (mediaCacheBytes + size > MEDIA_CACHE_MAX_BYTES && mediaCache.size) {
    const oldestKey = mediaCache.keys().next().value;
    const oldest = mediaCache.get(oldestKey);
    mediaCache.delete(oldestKey);
    mediaCacheBytes -= oldest?.sizeBytes || 0;
  }
  mediaCache.set(key, { value, sizeBytes: size, expiresAt: Date.now() + MEDIA_CACHE_TTL_MS });
  mediaCacheBytes += size;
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
    && typeof chunk.data === 'string';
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
    if (post.moderationStatus !== 'approved') {
      approvedPostCache.delete(postId);
      return sendJson(res, 404, { error: 'MEDIA_NOT_FOUND' });
    }
    if (post.mediaStorage === 'r2') {
      const key = String(post.mediaPath || '');
      if (!key.startsWith(`posts/${post.userId}/${postId}/`)) return sendJson(res, 404, { error: 'MEDIA_NOT_FOUND' });
      const range = String(req.headers.range || '');
      const object = await r2Request(req.method, key, range ? { range } : {});
      if (object.status === 404) return sendJson(res, 404, { error: 'MEDIA_NOT_FOUND' });
      if (!object.ok && object.status !== 206) return sendJson(res, 502, { error: 'MEDIA_UNAVAILABLE' });
      res.status(object.status);
      for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
        const value = object.headers.get(name);
        if (value) res.setHeader(name, value);
      }
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
      if (req.method === 'HEAD' || !object.body) return res.end();
      return await pipeline(Readable.fromWeb(object.body), res);
    }
    const ownerId = String(post.userId || '');
    // Read only chunk metadata first. The old handler downloaded and joined every
    // video chunk even for a tiny browser Range request made for a preview frame.
    const chunksQuery = db.collection(`posts/${postId}/media`)
      .orderBy('index', 'asc')
      .select('index', 'chunkCount', 'contentType', 'ownerId');
    const metadataKey = `meta:${postId}`;
    let metadata = getMediaCache(metadataKey);
    if (!metadata) {
      const metadataSnap = await chunksQuery.get();
      metadata = metadataSnap.docs.map((snapshot) => snapshot.data());
      setMediaCache(metadataKey, metadata, Math.max(512, metadata.length * 256));
    }
    if (!metadata.length || metadata.length > MAX_MEDIA_CHUNKS) {
      return sendJson(res, 404, { error: 'MEDIA_NOT_FOUND' });
    }

    const firstMeta = metadata[0];
    const contentType = String(firstMeta.contentType || '');
    const chunkCount = Number(firstMeta.chunkCount);
    if (!CONTENT_TYPES.has(contentType)
      || !Number.isInteger(chunkCount)
      || chunkCount !== metadata.length
      || chunkCount < 1
      || chunkCount > MAX_MEDIA_CHUNKS) {
      return sendJson(res, 500, { error: 'MEDIA_INVALID' });
    }

    for (let index = 0; index < metadata.length; index++) {
      const meta = metadata[index];
      if (!isValidChunk({ ...meta, data: 'metadata' }, index, chunkCount, ownerId, contentType)) {
        return sendJson(res, 500, { error: 'MEDIA_INVALID' });
      }
    }

    // Cache the final chunk and requested range chunks briefly per warm
    // function instance. Browsers issue several Range requests per video;
    // re-reading the same Firestore documents for every segment wastes reads.
    const chunkCollection = db.collection(`posts/${postId}/media`);
    const lastChunkKey = `chunk:${postId}:${chunkCount - 1}`;
    let lastChunk = getMediaCache(lastChunkKey);
    if (!lastChunk) {
      const lastSnap = await chunkCollection.doc(String(chunkCount - 1).padStart(3, '0')).get();
      if (!lastSnap.exists) return sendJson(res, 500, { error: 'MEDIA_INVALID' });
      lastChunk = lastSnap.data();
      setMediaCache(lastChunkKey, lastChunk, Buffer.byteLength(String(lastChunk.data || ''), 'utf8'));
    }
    if (!isValidChunk(lastChunk, chunkCount - 1, chunkCount, ownerId, contentType)) {
      return sendJson(res, 500, { error: 'MEDIA_INVALID' });
    }
    const lastBuffer = Buffer.from(lastChunk.data, 'base64');
    const totalBytes = (chunkCount - 1) * MEDIA_CHUNK_BYTES + lastBuffer.length;
    if (!Number.isSafeInteger(totalBytes) || totalBytes <= 0) {
      return sendJson(res, 500, { error: 'MEDIA_INVALID' });
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Accept-Ranges', 'bytes');
    // Approved post media is public. Cache small/full responses at the edge;
    // 206 Range responses are not edge-cacheable on Vercel, so warm-instance
    // chunk caching above reduces repeated Firestore reads for those requests.
    res.setHeader('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');

    const rangeHeader = String(req.headers.range || '');
    const rangeMatch = rangeHeader.match(/^bytes=(\d*)-(\d*)$/);
    let start = 0;
    let end = totalBytes - 1;
    if (rangeHeader) {
      if (!rangeMatch || (!rangeMatch[1] && !rangeMatch[2])) {
        res.setHeader('Content-Range', `bytes */${totalBytes}`);
        return res.status(416).end();
      }
      start = rangeMatch[1]
        ? Number(rangeMatch[1])
        : Math.max(0, totalBytes - Number(rangeMatch[2]));
      end = rangeMatch[2] && rangeMatch[1] ? Number(rangeMatch[2]) : totalBytes - 1;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)
        || start < 0 || end < start || start >= totalBytes) {
        res.setHeader('Content-Range', `bytes */${totalBytes}`);
        return res.status(416).end();
      }
      end = Math.min(end, totalBytes - 1);
    }

    const firstChunkIndex = Math.floor(start / MEDIA_CHUNK_BYTES);
    const lastChunkIndex = Math.floor(end / MEDIA_CHUNK_BYTES);
    const buffers = [];
    for (let index = firstChunkIndex; index <= lastChunkIndex; index++) {
      const cacheKey = `chunk:${postId}:${index}`;
      let chunk = index === chunkCount - 1 ? lastChunk : getMediaCache(cacheKey);
      if (!chunk) {
        const chunkSnap = await chunkCollection.doc(String(index).padStart(3, '0')).get();
        if (!chunkSnap.exists) return sendJson(res, 500, { error: 'MEDIA_INVALID' });
        chunk = chunkSnap.data();
        setMediaCache(cacheKey, chunk, Buffer.byteLength(String(chunk.data || ''), 'utf8'));
      }
      if (!isValidChunk(chunk, index, chunkCount, ownerId, contentType)) {
        return sendJson(res, 500, { error: 'MEDIA_INVALID' });
      }
      buffers.push(Buffer.from(chunk.data, 'base64'));
    }

    const joined = Buffer.concat(buffers);
    const localStart = start - firstChunkIndex * MEDIA_CHUNK_BYTES;
    const partial = joined.subarray(localStart, localStart + (end - start + 1));
    if (rangeHeader) {
      res.setHeader('Content-Length', String(partial.length));
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalBytes}`);
      return res.status(206).end(partial);
    }
    res.setHeader('Content-Length', String(totalBytes));
    return res.status(200).end(partial);
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const known = new Set(['AUTH_HEADERS_REQUIRED', 'AUTH_TOKEN_INVALID', 'RATE_LIMITED', 'R2_CONFIGURATION_MISSING', 'INVALID_POST_ID', 'POST_NOT_FOUND', 'POST_OWNER_FORBIDDEN', 'MEDIA_PATH_INVALID', 'MEDIA_INVALID']);
    const code = known.has(error.code) ? error.code : 'MEDIA_UNAVAILABLE';
    if (status >= 500) console.error('Post media handler failed:', error?.message || error);
    return sendJson(res, status, { error: code });
  }
};

module.exports.config = { api: { bodyParser: false } };
