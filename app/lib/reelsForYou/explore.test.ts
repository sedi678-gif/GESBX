import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildUserInterests } from './forYou';
import { rankExplore, preservePosition, remember } from './explore';
import type { UserFeedItem } from '../socialTypes';

const now = 1800000000000;
const interests = buildUserInterests(null, []);
function item(id: string, author = id, title = ''): UserFeedItem {
  return { userId:author, userName:author, userAvatar:'', userHandle:author, giftCount:0, likes:0, commentsCount:0,
    mediaList:[{id,mediaUrl:id,mediaType:'image',title,createdAt:now-60000,likes:0,commentsCount:0,views:10}] };
}
test('strong engagement keeps an older post competitive without a one-view spike', () => {
  const hot = item('old'), fresh = item('new');
  Object.assign(hot.mediaList[0],{createdAt:now-6*3600000,views:200,likes:98,commentsCount:14});
  Object.assign(fresh.mediaList[0],{views:1,likes:1});
  assert.equal(rankExplore([fresh,hot],[],interests,now,'viewer')[0],hot);
});
test('watch, like, unlike, quick skip, and Azerbaijani hashtags affect discovery without duplicating visits',()=>{
  const first = item('old','creator','#Şəki');
  const match = item('z','another','#şəki');
  const other = item('a');
  const rank = (history: ReturnType<typeof remember>) => rankExplore([first,other,match],history,interests,now,'viewer');
  let history = remember([],first.userId,first.mediaList[0],'liked',now);
  assert.deepEqual(rank(history),[match,other,first]);
  history = remember(history,first.userId,first.mediaList[0],'unliked',now);
  history = remember(history,first.userId,first.mediaList[0],'skipped',now);
  assert.equal(rank(history)[0],other);
  history = remember(history,first.userId,first.mediaList[0],'watched',now);
  assert.equal(history.length,1);
  assert.equal(rank(history)[0],match);
});
test('Reels category interests, active boosts and author diversity survive ranking',()=>{
  const a = item('a','one'), b = item('b','one'), c = item('c','two');
  b.mediaList[0].categoryId = 'sport';
  const prefs = {...interests, coldStart:false, categoryWeights:{sport:10}};
  assert.deepEqual(rankExplore([a,b,c],[],prefs,now,'viewer'),[b,c,a]);
  c.boostedUntil=now+1;
  assert.equal(rankExplore([a,b,c],[],prefs,now,'viewer')[0],c);
});
test('live ranking keeps the open gallery stable and does not restore expired posts',()=>{
  const a=item('a'),b=item('b'),c=item('c'),d=item('d');
  b.mediaList.push(...item('photo2').mediaList);
  assert.deepEqual(preservePosition([a,b,c],[d,c,b,a],'photo2'),[a,b,d,c]);
  assert.deepEqual(preservePosition([a,b,c],[d,c,a],'photo2'),[a,d,c]);
});
