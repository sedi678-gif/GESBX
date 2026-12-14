'use strict';

const OFFLINE_DEFENDER_COOLDOWN_MS = 3 * 60 * 60 * 1000;

function offlineDefenderCooldownDocumentId(targetPlayerId) {
  return String(targetPlayerId || '');
}

function isOfflineDefenderCooldownActive(record, now = Date.now()) {
  return Number(record?.cooldownUntil) > Number(now);
}

module.exports = {
  OFFLINE_DEFENDER_COOLDOWN_MS,
  offlineDefenderCooldownDocumentId,
  isOfflineDefenderCooldownActive,
};
