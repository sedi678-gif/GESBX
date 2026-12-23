import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSettings, applySettingsPatch, DEFAULT_SETTINGS } from './settingsTypes';

test('legacy partial maps preserve defaults and do not import a foreign user ID', () => {
  const actual = mergeSettings('123', {userId: '999', notifications: { messages: false }, privacy: { allowMessagesFrom: 'invalid' }});
  assert.equal(actual.userId, '123');
  assert.equal(actual.notifications.messages, false);
  assert.equal(actual.notifications.likes, true);
  assert.equal(actual.privacy.allowMessagesFrom, 'everyone');
});
test('partial updates preserve sibling preferences', () => {
  const a = applySettingsPatch(DEFAULT_SETTINGS('123'), { notifications: { messages: false } });
  const b = applySettingsPatch(a, { notifications: { likes: false } });
  assert.equal(b.notifications.messages, false);
  assert.equal(b.notifications.likes, false);
  assert.equal(b.notifications.followers, true);
});
