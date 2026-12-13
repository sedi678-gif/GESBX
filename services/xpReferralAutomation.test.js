'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { isValidPlayerId } = require('./xpReferralAutomation');

test('XP referral settlement accepts numeric GESBX player IDs', () => {
  assert.equal(isValidPlayerId('1'), true);
  assert.equal(isValidPlayerId('12345678901234567890'), true);
  assert.equal(isValidPlayerId(''), false);
  assert.equal(isValidPlayerId('abc123'), false);
  assert.equal(isValidPlayerId('12\\\\34'), false);
  assert.equal(isValidPlayerId('123456789012345678901'), false);
});
