const test = require('node:test');
const assert = require('node:assert/strict');
const {
  INVITE_RESPONSE_MS,
  inviteIsPending,
  inviteRecipientMatches,
} = require('../src/soloArenaInvitePolicy');

test('arena invitation response window is exactly seven seconds', () => {
  assert.equal(INVITE_RESPONSE_MS, 7_000);
});

test('pending invite remains answerable before expiry and closes at expiry', () => {
  const invite = { status: 'pending', expiresAt: 17_000 };
  assert.equal(inviteIsPending(invite, 16_999), true);
  assert.equal(inviteIsPending(invite, 17_000), false);
  assert.equal(inviteIsPending({ ...invite, status: 'accepted' }, 16_000), false);
  assert.equal(inviteIsPending({ ...invite, status: 'declined' }, 16_000), false);
  assert.equal(inviteIsPending({ status: 'pending', expiresAt: 'invalid' }, 1), false);
});

test('only the addressed Firebase account and profile can resolve an invite', () => {
  const invite = { targetUid: 'firebase-target', targetPlayerId: '202' };
  assert.equal(inviteRecipientMatches(invite, 'firebase-target', '202'), true);
  assert.equal(inviteRecipientMatches(invite, 'other-account', '202'), false);
  assert.equal(inviteRecipientMatches(invite, 'firebase-target', '303'), false);
  assert.equal(inviteRecipientMatches(null, 'firebase-target', '202'), false);
});
