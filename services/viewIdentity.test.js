const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const {readView,countOnce,viewId} = require('./viewIdentity');
const db = {doc:path => path};
const fields = {increment:n=>n,serverTimestamp:()=>1};
const store = () => {
  const rows = new Map();
  return {rows,get:async ref=>({exists:rows.has(ref),data:()=>rows.get(ref)}),
    create(ref,data){assert.ok(!rows.has(ref));rows.set(ref,data)},
    update(ref,data){rows.set(ref,(rows.get(ref)||0)+(data.views||data.viewsReceived))}};
};
test('Reels preview, Profile and Explore use one view and one reward across midnight',async()=>{
 const tx=store();
 const t=Date.parse('2026-12-24T19:59:59Z');
 for(const [offset,eligible] of [[0,false],[1,true],[2000,true],[86400000,true]]){
   const s=await readView(tx,db,'uid','42','video',t+offset);
   countOnce(tx,db,fields,s,'42','video','9',t+offset);
   if(eligible&&!s.rewarded) tx.create(s.rewardRef,{xp:5});
 }
 assert.equal(tx.rows.get('posts/video'),1);
 assert.equal(tx.rows.get('users/9'),1);
 assert.equal(tx.rows.get('xp_view_rewards/'+viewId('42','video')).xp,5);
 assert.notEqual(viewId('42','video'),viewId('43','video'));
 assert.notEqual(viewId('42','video'),viewId('42','photo'));
});
test('existing pre-migration view and reward survive a Baku date change',async()=>{
 const tx=store();
 const id=createHash('sha256').update('uid:42:p:2026-12-24').digest('hex').slice(0,48);
 tx.create('social_counter_events/view-created-'+id,{});
 tx.create('xp_view_rewards/'+id,{});
 const s=await readView(tx,db,'uid','42','p',Date.parse('2026-12-24T20:01:00Z'));
 assert.ok(s.counted && s.rewarded);
});
test('a social XP receipt permits one qualified creator view but no additional XP',async()=>{
 const tx=store(), now=Date.parse('2027-01-01T00:00:00Z');
 const read=()=>readView(tx,db,'uid','42','v',now);
 const {rewardRef}=await read();
 tx.create(rewardRef,{mediaType:'video',amount:5});
 assert.equal((await read()).rewarded,true);
 assert.equal((await read()).canVerifyCreator,true);
 tx.rows.get(rewardRef).creatorVerified=true;
 assert.equal((await read()).canVerifyCreator,false);
 tx.rows.set(rewardRef,{source:'reel'});
 assert.equal((await read()).canVerifyCreator,false);
});
