'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateViewXp, calculatePostXp, calculateDamageTransfer, isVipBoostRate, bakuDayKey, bakuWeekKey, isXpEnabled } = require('../src/xpEngine');

test('view XP tiers reset by Baku calendar day', () => {
  assert.equal(calculateViewXp(1), 5);
  assert.equal(calculateViewXp(500), 5);
  assert.equal(calculateViewXp(501), 0.1);
  assert.equal(calculateViewXp(800), 0.1);
  assert.equal(calculateViewXp(801), 0);
});

test('post XP is limited to the first ten daily posts', () => {
  assert.equal(calculatePostXp(1), 450);
  assert.equal(calculatePostXp(10), 450);
  assert.equal(calculatePostXp(11), 0);
});

test('Baku day and Monday-based week keys are deterministic', () => {
  assert.equal(bakuDayKey(Date.UTC(2026, 11, 13, 12)), '2026-12-13');
  assert.equal(bakuWeekKey(Date.UTC(2026, 11, 13, 12)), '2026-12-07');
});

test('XP mode defaults on for legacy profiles and respects explicit off', () => {
  assert.equal(isXpEnabled({}), true);
  assert.equal(isXpEnabled({ xpModeEnabled: true }), true);
  assert.equal(isXpEnabled({ xpModeEnabled: false }), false);
  assert.equal(isXpEnabled({ proPanelActive: true }), false);
});

test('1v1 damage transfers are capped by the defender wallet and disabled mode', () => {
  assert.equal(calculateDamageTransfer(40, 25, true), 25);
  assert.equal(calculateDamageTransfer(10, 25, true), 10);
  assert.equal(calculateDamageTransfer(10, 25, false), 0);
  assert.equal(calculateDamageTransfer(10, 0, true), 0);
});

test('XP-disabled players are ineligible for rewards and attack targets', () => {
  assert.equal(isXpEnabled({ proPanelActive: true }), false);
  assert.equal(isXpEnabled({ xpModeEnabled: false }), false);
  assert.equal(isXpEnabled({ proPanelActive: false, xpModeEnabled: true }), true);
});

test('VIP Discover boost pricing requires an active VIP entitlement', () => {
  assert.equal(isVipBoostRate({ userPlan: 'VIP_PRO', hasVipPass: true, isVipLifetime: true }), true);
  assert.equal(isVipBoostRate({ userPlan: 'VIP_PRO', hasVipPass: true, vipExpiresAt: Date.now() + 60_000 }), true);
  assert.equal(isVipBoostRate({ userPlan: 'PRO', hasVipPass: true, isVipLifetime: true }), false);
  assert.equal(isVipBoostRate({ userPlan: 'VIP_PRO', hasVipPass: false, isVipLifetime: true }), false);
});
