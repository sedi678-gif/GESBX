'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  OFFLINE_DEFENDER_COOLDOWN_MS,
  offlineDefenderCooldownDocumentId,
  isOfflineDefenderCooldownActive,
} = require('../src/offlineDefenderCooldown');

test('offline defender cooldown is shared by all attackers for three hours', () => {
  const now = 1_800_000_000_000;
  const record = { cooldownUntil: now + OFFLINE_DEFENDER_COOLDOWN_MS };
  assert.equal(OFFLINE_DEFENDER_COOLDOWN_MS, 3 * 60 * 60 * 1000);
  assert.equal(offlineDefenderCooldownDocumentId('2002'), '2002');
  assert.equal(isOfflineDefenderCooldownActive(record, now), true);
  assert.equal(isOfflineDefenderCooldownActive(record, now + OFFLINE_DEFENDER_COOLDOWN_MS), false);
  assert.equal(isOfflineDefenderCooldownActive(null, now), false);
});
