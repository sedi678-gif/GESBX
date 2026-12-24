const { test } = require('node:test');
const assert = require('node:assert/strict');
const { publicationTimes, live, expirePost } = require('./postExpiry');
const start = Date.parse('2026-12-31T23:59:59+04:00');
const end = start + 86400000;
const post = { ...publicationTimes(start), userId:'42', moderationStatus:'approved',
  mediaStorage:'r2', mediaPath:'posts/42/p/p.mp4' };

test('24 hours from actual publication, including across New Year', () => {
  assert.equal(post.expiresAt, end);
  assert.equal(live(post,end-1), true);
  assert.equal(live(post,end), false);
  assert.equal(live({...post,moderationStatus:'pending'}, start), false);
  assert.equal(live({...post,expiresAt:undefined}, start), false);
});

function fixture(data) {
  const removed = [];
  const collection = name => ({
    where(){return this},limit(){return this},
    async get(){return {size:1,docs:[{ref:name}]}}
  });
  const db = {collection, batch:()=>({delete:path=>removed.push(path), async commit(){}})};
  const snap = {id:'p',data:()=>data,updateTime:1,ref:{collection,
    async update(values,condition){assert.equal(condition.lastUpdateTime,1);assert.equal(values.moderationStatus,'expired')},
    async delete(){removed.push('posts/p')}}};
  return {db,snap,removed};
}
test('only expired media, comments and post removed, retaining profile and XP records',async()=>{
  const {db,snap,removed}=fixture(post);
  const request=async(method,key)=>{assert.equal(method,'DELETE');removed.push(key);return {ok:true}};
  assert.equal(await expirePost(db,snap,end-1,request),false);
  assert.deepEqual(removed,[]);
  assert.equal(await expirePost(db,snap,end,request),true);
  assert.deepEqual(removed,[post.mediaPath,'media','post_comments','post_comment_likes','posts/p']);
});
test('never deletes another post’s storage object',async()=>{
  const {db,snap}=fixture({...post,mediaPath:'posts/42/p/../other.mp4'});
  await expirePost(db,snap,end,()=>assert.fail('invalid key'));
});
test('storage failure keeps the reference for retry',async()=>{
  const {db,snap,removed}=fixture(post);
  await assert.rejects(expirePost(db,snap,end,async()=>({status:503})),/R2_DELETE_FAILED/);
  assert.deepEqual(removed,[]);
  await expirePost(db,snap,end,async()=>({status:404}));
  assert.equal(removed.at(-1),'posts/p');
});
