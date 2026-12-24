const { test } = require('node:test');
const assert = require('node:assert/strict');
const { changeAllianceMembership } = require('./allianceMembership');
function fixture(){
 const docs = new Map();
 for(const id of ['1','2','3','4']){
  docs.set('users/'+id,{firebaseUid:'u'+id});
  docs.set('players/'+id,{firebaseUid:'u'+id,identityVerifiedAt:1,allianceId:id==='3'?null:'a'});
 }
 docs.set('alliances/a',{members:['1','2','4'],leaderId:'1',assistantLeaderIds:['2'],name:'A'});
 const db={doc:path=>path,runTransaction:fn=>fn({
  get:async path=>({exists:docs.has(path),data:()=>docs.get(path)}),
  set:(path,value)=>docs.set(path,value), create:(path,value)=>{assert(!docs.has(path));docs.set(path,value);},
  update:(path,value)=>docs.set(path,{...docs.get(path),...value})
 })};
 let sequence=0;
 const act=(userId,operation,decision,now=100,version=String(docs.get('alliance_membership_requests/a_3')?.createdAt))=>changeAllianceMembership({db,uid:'u'+userId,operation,now,operationId:String(++sequence),payload:{userId,allianceId:'a',...(operation==='request'?{}:{playerId:'3'}),...(decision?{decision,version}:{})}});
 return {act,docs};
}
test('request needs a manager, approval grants membership once',async()=>{
 const {act,docs}=fixture();
 await act('3','request');
 assert.equal(docs.get('players/3').allianceId,null);
 await assert.rejects(act('4','respond','accept'),/NOT_ALLOWED/);
 await assert.rejects(act('3','respond','accept'),/NOT_ALLOWED/);
 await act('2','respond','accept'); await act('2','respond','accept');
 assert.deepEqual(docs.get('alliances/a').members,['1','2','4','3']);
 assert.equal(docs.get('alliance_members/a/members/u3').playerId,'3');
});
test('ordinary member invitation requires the recipient to accept',async()=>{
 const {act,docs}=fixture();
 await act('4','invite');
 await assert.rejects(act('1','respond','accept'),/NOT_ALLOWED/);
 await act('3','respond','accept');
 assert.equal(docs.get('players/3').allianceId,'a');
});
test('recheck capacity, existing membership, block and expiry',async()=>{
 const {act,docs}=fixture();
 await act('1','invite');
 await assert.rejects(act('3','respond','accept',700000000),/EXPIRED/);
 docs.set('blocks/3_1',{});
 await assert.rejects(act('3','respond','accept'),/BLOCKED/);
 docs.delete('blocks/3_1');
 docs.get('players/3').allianceId='b';
 await assert.rejects(act('3','respond','accept'),/ALREADY_MEMBER/);
 docs.get('players/3').allianceId=null;
 docs.get('alliances/a').members=Array.from({length:50},(_,i)=>String(i+10));
 await assert.rejects(act('3','respond','accept'),/FULL/);
});
test('reject, cooldown, cancel and stale invitation',async()=>{
 const {act,docs}=fixture();
 await act('3','request');await act('1','respond','reject');
 await assert.rejects(act('3','request'),/COOLDOWN/);
 await act('3','request',undefined,90000000);
 await act('3','respond','cancel',90000001);
 await act('4','invite',undefined,90000002);
 docs.get('players/4').allianceId=null;
 await assert.rejects(act('3','respond','accept',90000003),/NO_LONGER_VALID/);
});

test('an old acceptance cannot approve a replacement invitation',async()=>{
 const {act}=fixture();
 await act('4','invite');
 await act('4','respond','cancel',110);
 await act('4','invite',undefined,120);
 await assert.rejects(act('3','respond','accept',130,'100'),/EXPIRED/);
});
