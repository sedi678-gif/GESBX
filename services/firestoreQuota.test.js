const {test} = require('node:test');
const assert = require('node:assert/strict');
const {respondToQuota} = require('./firestoreQuota');
test('only database exhaustion returns a cooldown, never a missing profile', () => {
  for (const code of [8, 'RESOURCE_EXHAUSTED', 'resource-exhausted']) {
    const calls = [];
    const res = {setHeader: (...args) => calls.push(args)};
    assert.equal(respondToQuota({code}, res, (_, ...args) => calls.push(args)), true);
    assert.deepEqual(calls, [['Retry-After', '60'], [503, {error:'FIRESTORE_QUOTA_EXCEEDED'}]]);
  }
  assert.equal(respondToQuota({code:'ACCOUNT_RESTRICTED'}), false);
});
