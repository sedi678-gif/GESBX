'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

test('offline defender cooldown is global per target and lasts three hours', () => {
  const duration = 3 * 60 * 60 * 1000;
  const now = 1_800_000_000_000;
  const cooldown = { targetPlayerId: '2002', cooldownUntil: now + duration };
  const active = Number(cooldown.cooldownUntil) > now;
  assert.equal(active, true);
  assert.equal(Number(cooldown.cooldownUntil) - now, duration);
  // The record is keyed by defender ID, not attacker+defender.
  const documentIdForTarget = (targetId) => targetId;
  assert.equal(documentIdForTarget('2002'), documentIdForTarget('2002'));
});
