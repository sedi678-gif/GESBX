const test = require('node:test');
const assert = require('node:assert/strict');
const { boostOptions, boostQuote, replayBoost, boostExpiry, boostVideoError, boostDocumentId } = require('../src/discoverBoostPolicy');
const now = 1000000;
const player = { xp: 1000 };
const vip = { ...player, userPlan: 'VIP_PRO', hasVipPass: true, vipExpiresAt: now + 60000 };
const video = { userId: '98', moderationStatus: 'approved', mediaType: 'video', mediaUrl: 'video', createdAt: now - 100, expiresAt: now + 600000 };
test('standard and VIP options match server quote', () => {
  for (const p of [player, vip]) {
    for (const option of boostOptions(p, now).options) {
      assert.equal(boostQuote({...p,xp: 10000}, option.durationMs, option.cost, now).cost, option.cost);
    }
  }
  assert.deepEqual(boostQuote(player, 10000, 100, now), { cost: 100, xpRemaining: 900 });
  assert.deepEqual(boostQuote(vip, 15000, 100, now), { cost: 100, xpRemaining: 900 });
  assert.equal(boostQuote(vip, 60000, 400, now + 60001).error, 'BOOST_PRICE_CHANGED');
  assert.equal(boostQuote(player, 120000, 1200, now).error, 'INSUFFICIENT_XP');
  assert.equal(boostQuote({...player, proPanelActive: true}, 10000, 100, now).error, 'XP_MODE_DISABLED');
  assert.equal(boostQuote(player, 11000, 100, now).error, 'BOOST_DURATION_INVALID');
});
test('only owned approved unexpired video may be purchased', () => {
  assert.equal(boostVideoError(video, '98', now+10000), null);
  for (const v of [null, {...video, userId:'99'}, {...video, moderationStatus:'pending'}, {...video,mediaType:'image'}, {...video,mediaUrl:''}]) {
    assert.equal(boostVideoError(v,'98', now+10000),'BOOST_VIDEO_INVALID');
  }
  assert.equal(boostVideoError({...video, expiresAt:now+10000},'98',now+10000),'BOOST_VIDEO_EXPIRES');
});
test('each video has its own record; duration stacks for same video only', () => {
  const a = boostDocumentId('98', 'a'), b = boostDocumentId('98','b');
  assert.notEqual(a,b);
  assert.notEqual(a,boostDocumentId('99','a'));
  const records = {[a]: boostExpiry(0, 10000, now)};
  records[b] = boostExpiry(records[b], 20000, now+1000);
  records[a] = boostExpiry(records[a], 30000, now+2000);
  assert.equal(records[a],now+40000);
  assert.equal(records[b],now+21000);
  assert.equal(boostExpiry(now-1, 10000, now), now+10000);
});
test('retry returns only the original exact receipt', () => {
  const result = {postId:'a', durationMs:10000,cost:100,until:now+10000,xpRemaining:900};
  const entry = {type:'discover_boost_purchase',playerId:'98',result};
  assert.equal(replayBoost(entry,'98',10000,100,'a'),result);
  assert.equal(replayBoost(entry,'98',10000,100,'b'),null);
  assert.equal(replayBoost(entry,'99',10000,100,'a'),null);
  assert.equal(replayBoost(entry,'98',20000,100,'a'),null);
  assert.equal(replayBoost(entry,'98',10000,200,'a'),null);
  assert.equal(replayBoost({...entry,type:'post_created'},'98',10000,100,'a'),null);
});
