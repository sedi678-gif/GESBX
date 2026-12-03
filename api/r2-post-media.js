const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const {
  ApiError, applyCors, getAdminFirestore, getAdminAuth, enforceClientRateLimits,
  getClientIp, header, sendJson,
} = require('../services/apiSecurity');
const { r2Request } = require('../services/r2Storage');

const POST_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const USER_ID_PATTERN = /^\d{1,20}$/;
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']);
const MAX_IMAGE = 8 * 1024 * 1024;
const MAX_VIDEO = 40 * 1024 * 1024;

function fail(res, status, code) { return sendJson(res, status, { error: code }); }

async function authenticate(req) {
  const token = header(req, 'authorization').match(/^Bearer\s+(.+)$/i);
  const installationId = header(req, 'x-firebase-installation-id').trim();
  if (!token || !/^[A-Za-z0-9_-]{8,200}$/.test(installationId)) throw new ApiError(401, 'AUTH_HEADERS_REQUIRED');
  let decoded;
  try { decoded = await getAdminAuth().verifyIdToken(token[1], true); }
  catch { throw new ApiError(401, 'AUTH_TOKEN_INVALID'); }
  await enforceClientRateLimits(decoded.uid, installationId, getClientIp(req), 'r2PostMedia', { max: 30, windowMs: 60_000 });
  return decoded;
}

module.exports = async function r2PostMediaHandler(req, res) {
  if (applyCors(req, res, 'GET, POST, OPTIONS')) return;
  try {
    const db = getAdminFirestore();
    if (req.method === 'POST') {
      const identity = await authenticate(req);
      const postId = String(req.query?.postId || '');
      if (!POST_ID_PATTERN.test(postId)) return fail(res, 400, 'INVALID_POST_ID');
      const postRef = db.doc(`posts/${postId}`);
      const postSnap = await postRef.get();
      if (!postSnap.exists) return fail(res, 404, 'POST_NOT_FOUND');
      const post = postSnap.data() || {};
      if (String(post.userId) !== String(post.userId) || !post.userId) return fail(res, 403, 'POST_OWNER_FORBIDDEN');
      const userSnap = await db.doc(`users/${post.userId}`).get();
      if (!userSnap.exists || userSnap.data()?.firebaseUid !== identity.uid) return fail(res, 403, 'POST_OWNER_FORBIDDEN');
      const key = String(post.mediaPath || '');
      if (!key.startsWith(`posts/${post.userId}/${postId}/`) || post.mediaStorage !== 'r2') {
        return fail(res, 409, 'MEDIA_PATH_INVALID');
      }
      const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const length = Number(req.headers['content-length']);
      const max = contentType.startsWith('image/') ? MAX_IMAGE : MAX_VIDEO;
      if (!TYPES.has(contentType) || !Number.isSafeInteger(length) || length < 1 || length > max) {
        return fail(res, 413, 'MEDIA_INVALID');
      }
      const upload = await r2Request('PUT', key, { 'content-type': contentType }, req, true);
      if (!upload.ok) {
        console.error('R2 upload failed:', upload.status, await upload.text().catch(() => ''));
        return fail(res, 502, 'R2_UPLOAD_FAILED');
      }
      return sendJson(res, 200, { ok: true, bytes: length });
    }

    if (req.method === 'GET' || req.method === 'HEAD') {
      const postId = String(req.query?.postId || '');
      if (!POST_ID_PATTERN.test(postId)) return fail(res, 400, 'INVALID_POST_ID');
      const postSnap = await db.doc(`posts/${postId}`).get();
      if (!postSnap.exists || postSnap.data()?.moderationStatus !== 'approved') return fail(res, 404, 'MEDIA_NOT_FOUND');
      const post = postSnap.data() || {};
      if (post.mediaStorage === 'r2') {
        const key = String(post.mediaPath || '');
        if (!key.startsWith(`posts/${post.userId}/${postId}/`)) return fail(res, 404, 'MEDIA_NOT_FOUND');
        const range = String(req.headers.range || '');
        const object = await r2Request(req.method, key, range ? { range } : {});
        if (object.status === 404) return fail(res, 404, 'MEDIA_NOT_FOUND');
        if (!object.ok && object.status !== 206) return fail(res, 502, 'MEDIA_UNAVAILABLE');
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
    }

    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'POST') {
      res.setHeader('Allow', 'GET, HEAD, POST, OPTIONS');
      return fail(res, 405, 'METHOD_NOT_ALLOWED');
    }
    return fail(res, 404, 'MEDIA_NOT_FOUND');
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const known = new Set(['AUTH_HEADERS_REQUIRED', 'AUTH_TOKEN_INVALID', 'RATE_LIMITED', 'R2_CONFIGURATION_MISSING']);
    const code = known.has(error.code) ? error.code : 'MEDIA_UNAVAILABLE';
    if (status >= 500) console.error('R2 post media handler failed:', error?.message || error);
    return fail(res, status, code);
  }
};

module.exports.config = { api: { bodyParser: false } };
