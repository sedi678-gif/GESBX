const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function fixture({ blocked = false, removed = false, devices = ['stale', 'valid'], banned = false } = {}) {
  const deleted = [];
  const sent = [];
  const data = {
    'users/100': { firebaseUid: 'sender', name: 'A', banned },
    'users/104': { firebaseUid: 'recipient', name: 'B' },
    ...(blocked ? { 'blocks/104_100': { removed } } : {}),
  };
  const snapshot = (path) => ({ exists: Object.prototype.hasOwnProperty.call(data, path), data: () => data[path] });
  const db = {
    doc: path => ({ path, get: async () => snapshot(path) }),
    getAll: async (...refs) => refs.map(ref => snapshot(ref.path)),
    collection: () => ({ where: () => ({ get: async () => ({
      docs: devices.map(name => ({
        data: () => ({ enabled: true, token: name.repeat(50) }),
        ref: { path: 'push_devices/' + name, delete: async () => deleted.push(name) },
      })),
    }) }) }),
  };
  const response = {
    statusCode: 0, payload: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
  };
  const mockModule = { exports: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('./pushNotifications'), 'utf8'), {
    module: mockModule, console: { warn() {}, error() {}, info() {} },
    require(name) {
      if (name === './firebaseAdmin') return {
        getAdminApp: () => ({}), getAdminAuth: () => ({ verifyIdToken: async () => ({ uid: 'sender' }) }), getAdminFirestore: () => db,
      };
      if (name === 'firebase-admin/messaging') return { getMessaging: () => ({
        sendEachForMulticast: async payload => {
          sent.push(payload);
          const results = devices.map(name => name === 'stale' ? { success: false, error: { code: 'messaging/registration-token-not-registered' } } : { success: true });
          return { responses: results, successCount: results.filter(r => r.success).length, failureCount: results.filter(r => !r.success).length };
        },
      }) };
      return require(name);
    },
  });
  const send = () => mockModule.exports.send({ method: 'POST', headers: { authorization: 'Bearer auth' }, body: {
    senderId: '100', targetProfileId: '104', type: 'call', targetId: 'call-1', eventId: 'call_abc',
  } }, response);
  return { send, response, sent, deleted };
}

test('mixed stale and live FCM tokens return success, and stale token is removed', async () => {
  const f = fixture();
  await f.send();
  assert.equal(f.response.statusCode, 200);
  assert.equal(f.response.payload.sent, true);
  assert.equal(f.response.payload.successCount, 1);
  assert.deepEqual(f.deleted, ['stale']);
  assert.equal(f.sent[0].android.priority, 'high');
  assert.equal('collapseKey' in f.sent[0].android, false);
});

test('no registered device reports the real reason rather than false success', async () => {
  const f = fixture({ devices: [] });
  await f.send();
  assert.equal(f.response.statusCode, 200);
  assert.equal(f.response.payload.reason, 'NO_REGISTERED_DEVICE');
  assert.equal(f.response.payload.sent, false);
});

test('an active block suppresses calls but a removed block does not', async () => {
  const f = fixture({ blocked: true });
  await f.send();
  assert.equal(f.response.payload.suppressed, true);
  assert.equal(f.sent.length, 0);
  const allowed = fixture({ blocked: true, removed: true, devices: ['valid'] });
  await allowed.send();
  assert.equal(allowed.response.payload.sent, true);
});

test('banned senders cannot send call push', async () => {
  const f = fixture({ banned: true });
  await f.send();
  assert.equal(f.response.statusCode, 403);
  assert.equal(f.sent.length, 0);
});
