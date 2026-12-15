'use strict';

// Temporary test configuration: repeated offline attacks are allowed until launch.
const OFFLINE_DEFENDER_COOLDOWN_MS = 0;

function offlineDefenderCooldownDocumentId(targetPlayerId) {
  return String(targetPlayerId || '');
}

function isOfflineDefenderCooldownActive(record, now = Date.now()) {
  void record;
  void now;
  return false;
}

module.exports = {
  OFFLINE_DEFENDER_COOLDOWN_MS,
  offlineDefenderCooldownDocumentId,
  isOfflineDefenderCooldownActive,
};
