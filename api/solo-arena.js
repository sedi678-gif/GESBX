'use strict';

const {
  ApiError,
  applyCors,
  sendJson,
  verifySecureRequest,
} = require('../services/apiSecurity');
const soloArena = require('../functions/src/soloArena');

const ACTIONS = new Set(['queueSoloArenaMatch', 'cancelSoloArenaQueue']);
const USER_ID = /^\\d{1,20}$/;

function validatePayload(action, payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)
    || Object.keys(payload).length !== 1
    || !USER_ID.test(String(payload.userId || ''))) {
    throw new ApiError(400, 'INVALID_REQUEST');
  }
  if (!ACTIONS.has(action)) throw new ApiError(404, 'ACTION_NOT_FOUND');
}

function statusFor(error) {
  if (Number.isInteger(error?.status)) return error.status;
  const code = String(error?.code || '');
  if (code === 'unauthenticated') return 401;
  if (code === 'permission-denied') return 403;
  if (code === 'not-found') return 404;
  if (code === 'invalid-argument') return 400;
  if (code === 'failed-precondition' || code === 'deadline-exceeded') return 409;
  if (code === 'resource-exhausted') return 429;
  return 500;
}

module.exports = async function soloArenaApi(req, res) {
  if (applyCors(req, res)) return;
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  }

  const action = String(req.query?.action || '');
  try {
    const payload = req.body;
    validatePayload(action, payload);
    const identity = await verifySecureRequest(req, action, payload, {
      requireIdempotency: true,
      uidLimit: { max: action === 'queueSoloArenaMatch' ? 24 : 10, windowMs: 60_000 },
    });

    const handler = action === 'queueSoloArenaMatch'
      ? soloArena.queueSoloArenaMatchApi
      : soloArena.cancelSoloArenaQueueApi;
    if (typeof handler !== 'function') throw new ApiError(503, 'ARENA_API_NOT_READY');

    const result = await handler({ uid: identity.uid, payload });
    return sendJson(res, 200, result);
  } catch (error) {
    const status = statusFor(error);
    const code = String(error?.code || (status === 500 ? 'SERVER_ERROR' : 'REQUEST_FAILED'));
    if (status >= 500) {
      console.error('[SoloArena API] request failed:', {
        action,
        code,
        message: error?.message || String(error),
      });
    }
    return sendJson(res, status, { error: code });
  }
};
