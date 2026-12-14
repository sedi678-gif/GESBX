const INVITE_RESPONSE_MS = 7_000;

function inviteIsPending(invite, now = Date.now()) {
  return Boolean(invite
    && invite.status === 'pending'
    && Number.isFinite(Number(invite.expiresAt))
    && Number(invite.expiresAt) > now);
}

function inviteRecipientMatches(invite, uid, playerId) {
  return Boolean(invite
    && String(invite.targetUid || '') === String(uid || '')
    && String(invite.targetPlayerId || '') === String(playerId || ''));
}

module.exports = { INVITE_RESPONSE_MS, inviteIsPending, inviteRecipientMatches };
