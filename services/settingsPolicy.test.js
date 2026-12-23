const test = require('node:test');
const assert = require('node:assert/strict');
const { notificationAllowed, canReceiveMessage } = require('./settingsPolicy');

function dbWith(settings, following = false) {
  return { doc: path => ({ get: async () => path.startsWith('user_settings/')
    ? {data: () => settings} : {exists: following} }) };
}

test('legacy preferences have safe defaults; marketing is opt-in', () => {
  assert.equal(notificationAllowed({}, 'message'), true);
  assert.equal(notificationAllowed({}, 'marketing'), false);
  assert.equal(notificationAllowed({ notifications: { marketing: true } }, 'marketing'), true);
});
test('disabled event only suppresses its own category', () => {
  const settings = { notifications: { messages: false, likes: false, followers: false, alliance: false } };
  for (const event of ['message', 'like', 'comment', 'comment_like', 'follow', 'alliance']) assert.equal(notificationAllowed(settings, event), false);
  assert.equal(notificationAllowed(settings, 'call'), true);
});
test('message audience is checked against recipient preference and actual follow', async () => {
  assert.equal(await canReceiveMessage(dbWith({}), '1', '2'), true);
  assert.equal(await canReceiveMessage(dbWith({privacy: {allowMessagesFrom: 'none'}}, true), '1', '2'), false);
  assert.equal(await canReceiveMessage(dbWith({privacy: {allowMessagesFrom: 'followers'}}), '1', '2'), false);
  assert.equal(await canReceiveMessage(dbWith({privacy: {allowMessagesFrom: 'followers'}}, true), '1', '2'), true);
});
