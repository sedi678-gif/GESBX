'use strict';

const {
  ApiError,
  applyCors,
  sendJson,
  verifySecureRequest,
} = require('../services/apiSecurity');
const soloArena = require('../functions/src/soloArena');

const ACTION_FIELDS = {
  queueSoloArenaMatch: ['userId'],
  cancelSoloArenaQueue: ['userId'],
  listOfflineSoloArenaOpponents: ['userId'],
  listAllianceArenaMatches: ['userId'],
  startOfflineSoloArenaMatch: ['userId', 'opponentPlayerId'],
};
const USER_ID = /^\d{1,20}$/;

function validatePayload(action, payload) {
  const fields = ACTION_FIELDS[action];
  if (!fields) throw new ApiError(404, 'ACTION_NOT_FOUND');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)
    || Object.keys(payload).length !== fields.length
    || fields.some((field) => !Object.prototype.hasOwnProperty.call(payload, field))
    || !USER_ID.test(String(payload.userId || ''))
    || (action === 'startOfflineSoloArenaMatch' && !USER_ID.test(String(payload.opponentPlayerId || '')))) {
    throw new ApiError(400, 'INVALID_REQUEST');
  }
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
      uidLimit: {
        max: action === 'queueSoloArenaMatch' ? 24
          : action === 'listOfflineSoloArenaOpponents' ? 12
            : action === 'listAllianceArenaMatches' ? 8
              : action === 'startOfflineSoloArenaMatch' ? 8 : 10,
        windowMs: 60_000,
      },
    });

    const handlers = {
      queueSoloArenaMatch: soloArena.queueSoloArenaMatchApi,
      cancelSoloArenaQueue: soloArena.cancelSoloArenaQueueApi,
      listOfflineSoloArenaOpponents: soloArena.listOfflineSoloArenaOpponentsApi,
      listAllianceArenaMatches: soloArena.listAllianceArenaMatchesApi,
      startOfflineSoloArenaMatch: soloArena.startOfflineSoloArenaMatchApi,
    };
    const handler = handlers[action];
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
