'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  OFFLINE_DEFENDER_COOLDOWN_MS,
  offlineDefenderCooldownDocumentId,
  isOfflineDefenderCooldownActive,
} = require('../src/offlineDefenderCooldown');

test('offline defender cooldown is disabled during the limited testing period', () => {
  const now = 1_800_000_000_000;
  const oldCooldown = { cooldownUntil: now + 3 * 60 * 60 * 1000 };
  assert.equal(OFFLINE_DEFENDER_COOLDOWN_MS, 0);
  assert.equal(offlineDefenderCooldownDocumentId('2002'), '2002');
  assert.equal(isOfflineDefenderCooldownActive(oldCooldown, now), false);
  assert.equal(isOfflineDefenderCooldownActive(null, now), false);
});
