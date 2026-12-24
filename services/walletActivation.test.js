const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');

function fixture({ player = {}, user = {} } = {}) {
  const data = new Map([
    ['players/100', { firebaseUid: 'uid', manat: 75, ...player }],
    ['users/100', { firebaseUid: 'uid', ...user }],
  ]);
  const doc = path => ({ path, get: async () => ({ exists: data.has(path), data: () => data.get(path) }) });
  const db = {
    doc,
    runTransaction: async fn => fn({
      get: ref => ref.get(),
      set: (ref, value) => data.set(ref.path, { ...data.get(ref.path), ...value }),
      create: (ref, value) => data.set(ref.path, value),
    }),
    collection: () => { throw new Error('Wallet must not depend on the referrals collection'); },
  };
  class ApiError extends Error {
    constructor(status, code) { super(code); this.status = status; this.code = code; }
  }
  const mockModule = { exports: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../api/activate-manat-wallet'), 'utf8'), {
    module: mockModule, console,
    require(name) {
      if (name !== '../services/apiSecurity') throw new Error('Unexpected dependency: ' + name);
      return {
        ApiError, FieldValue: { serverTimestamp: () => 1 }, applyCors: () => false,
        getAdminFirestore: () => db, sendJson: (res, status, body) => { res.status = status; res.body = body; },
        sha256: value => crypto.createHash('sha256').update(value).digest('hex'),
        verifySecureRequest: async () => ({ uid: 'uid', operationId: 'activate-123' }),
      };
    },
  });
  const activate = async () => {
    const res = {};
    await mockModule.exports({ method: 'POST', body: { userId: '100' } }, res);
    return res;
  };
  return { data, activate };
}
test('any eligible account can activate without referrals and neither receives nor loses money', async () => {
  const f = fixture();
  const res = await f.activate();
  assert.equal(res.status, 200);
  assert.equal(res.body.walletActivated, true);
  assert.equal(f.data.get('players/100').manat, 75);
  assert.equal(f.data.get('players/100').walletActivatedAt, f.data.get('users/100').walletActivatedAt);
  const repeat = await f.activate();
  assert.equal(repeat.body.alreadyActive, true);
});
test('a frozen or banned profile cannot activate', async () => {
  for (const input of [{ player: { banned: true } }, { user: { frozen: true } }]) {
    const f = fixture(input);
    const res = await f.activate();
    assert.equal(res.status, 403);
    assert.equal(res.body.error, 'PROFILE_UNAVAILABLE');
  }
});
test('another Firebase account cannot activate the wallet', async () => {
  const f = fixture({ player: { firebaseUid: 'other' } });
  assert.equal((await f.activate()).status, 403);
});
