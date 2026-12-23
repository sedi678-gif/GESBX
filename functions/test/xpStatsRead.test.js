'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { dayKeysFor, tallyHistory, readDay, sumDays, readXpStatistics } = require('../src/xpStatsRead');
const { writeXpLedgerTx } = require('../src/xpEngine');
const { readAllianceXpRanking } = require('../src/xpAllianceRanking');
const docs = values => ({ docs: values.map((v,i)=>({id:String(i),data:()=>v})) });
test('31st includes the first day of the calendar month and 30 rolling days', () => {
  const k = dayKeysFor(Date.parse('2026-12-31T18:00:00Z'));
  assert.equal(k.keys.length,31); assert.equal(k.days.length,30); assert.equal(k.monthDays[0],'2026-12-01');
  assert.equal(dayKeysFor(Date.parse('2026-12-31T20:00:00Z')).today,'2027-01-01');
});
test('journal deduplicates legacy posts by ID, preserves game losses and excludes boosts from rank', () => {
  const date = '2026-12-23';
  const ledger = docs([
    {type:'post_create',source:'a', amount:450,dayKey:date},
    {type:'image_view',source:'a',amount:5,dayKey:date},
    {type:'solo_arena_damage_out',amount:-40,dayKey:date},
    {type:'solo_arena_match3_in',amount:60,dayKey:date},
    {type:'discover_boost_purchase',amount:-100,dayKey:date}
  ]);
  const history = tallyHistory(ledger,docs([{postId:'a',amount:450,dayKey:date},{postId:'b',amount:450,dayKey:date}]));
  assert.equal(history.earned,965);
  assert.equal(history.spent,140);
  assert.equal(history.battleLost,40);
  assert.equal(history.days.get(date).score,925);
  assert.equal(history.sources.match3.earned,60);
  assert.equal(history.sources.cards.spent,40);
});
test('daily net matches rank, including debt and historical battle loss', () => {
  const rows = [readDay('a',{earnedXp:10,score:-20,spentXp:130}),readDay('b',{earnedXp:5.1,score:5.1})];
  assert.equal(rows[0].battleLost,30);
  assert.equal(sumDays(rows,'xp'),-14.9);
});
test('one atomic writer stores actual balance, ledger, gains/losses and both boards', () => {
  const writes = [];
  const tx = { create:(ref,data)=>writes.push({ref,data}), set:(ref,data)=>writes.push({ref,data}) };
  const db = {doc:path=>path};
  const FieldValue = {increment:value=>value,serverTimestamp:()=>1};
  writeXpLedgerTx({tx,db,FieldValue,ref:'ledger',now:Date.parse('2026-12-23T11:00:00Z'),input:{
    uid:'test',playerId:'12',name:'A',allianceId:'team',operationId:'test',type:'solo_arena_match3_out',
    amount:-15,xpAfter:10,source:'game',result:{}
  }});
  assert.equal(writes.find(w=>w.ref==='players/12').data.xp,10);
  assert.equal(writes.find(w=>w.ref.includes('daily/')).data.score,-15);
  assert.equal(writes.find(w=>w.ref.includes('weekly/')).data.score,-15);
  assert.equal(writes.find(w=>w.ref==='ledger').data.rankDelta,-15);
  assert.equal(writes.find(w=>w.ref==='players/12').data.lifetimeXpSources.match3.spent,15);
});
test('alliance ranks by server member count, not raw XP', async()=>{
  const db={collection:()=>({get:async()=>({size:2,docs:[
    {id:'large',data:()=>({score:500})},{id:'small',data:()=>({score:300})}
  ]})}),doc:path=>path,getAll:async()=>[
    {exists:true,data:()=>({members:['1','2','3','4','5']})},
    {exists:true,data:()=>({members:['6','7']})}
  ]};
  const rows=await readAllianceXpRanking(db,'2026-12-21');
  assert.equal(rows[0].id,'small');assert.equal(rows[0].score,150);assert.equal(rows[1].score,100);
});
test('stable snapshot avoids lifetime journal reads after migration',async()=>{
 const player={firebaseUid:'u',xp:100,xpStatsVersion:1,lifetimeXpEarned:150,lifetimeXpSpent:50,lifetimeBattleLostXp:50,lifetimeXpSources:{cards:{earned:150,spent:50}}};
 const db={doc:path=>({path}),collection:()=>{throw Error('Unexpected history read');},runTransaction:fn=>fn({
  get:async ref=>({exists:true,data:()=>ref.path.startsWith('players/')?player:{firebaseUid:'u'}}),
  getAll:async(...refs)=>refs.map(ref=>({ref,exists:ref.path.includes('2026-12-23'),data:()=>({score:100,earnedXp:150,spentXp:50})})),
  set:()=>{throw Error('Unexpected write');}
 })};
 const result=await readXpStatistics({db,FieldValue:{},uid:'u',playerId:'1',now:Date.parse('2026-12-23T10:00Z'),error:(s,c)=>Error(c)});
 assert.equal(result.dailyXp,100);assert.equal(result.monthXp,100);assert.equal(result.balanceXp,100);assert.equal(result.lifetimeEarnedXp,150);
 await assert.rejects(readXpStatistics({db,FieldValue:{},uid:'other',playerId:'1',error:(s,c)=>Error(c)}),/PROFILE_OWNER_MISMATCH/);
});
test('new card match transfers only final damage difference, caps loser wallet, and settles once',async()=>{
  const {processArenaMatchXp}=require('../src/arenaSettlement');
  const match={matchType:'solo_random',gameMode:'1v1',homePlayerIds:['1'],awayPlayerIds:['2'],xpSettlementVersion:2,
    status:'active',sideScores:{home:100,away:60},result:null};
  const store=new Map([['arena_matches/m',match],['solo_arena_matches/m',{matchId:'m',playerIds:['1','2'],authUids:['a','b']}],
    ['players/1',{firebaseUid:'a',xp:100}],['players/2',{firebaseUid:'b',xp:25}],['users/1',{firebaseUid:'a'}],['users/2',{firebaseUid:'b'}]]);
  const snapshot=path=>({exists:store.has(path),data:()=>store.get(path)});
  const db={doc:path=>({path,get:async()=>snapshot(path)}),runTransaction:fn=>fn({
    get:async ref=>snapshot(ref.path),create:(ref,data)=>{assert(!store.has(ref.path));store.set(ref.path,data);},
    set:(ref,data)=>store.set(ref.path,{...store.get(ref.path),...data})
  })};
  const FieldValue={increment:v=>v,serverTimestamp:()=>1};
  const args={db,FieldValue,matchId:'m',uid:'a'};
  assert.equal((await processArenaMatchXp(args)).settledTicks,0);
  match.status='closed';match.result={status:'COMPLETED'};
  const final=await processArenaMatchXp(args);
  assert.deepEqual(final.xpTransfers,[{playerId:'1',amount:25},{playerId:'2',amount:-25}]);
  assert.equal(store.get('players/1').xp,125);assert.equal(store.get('players/2').xp,0);
  assert.deepEqual(await processArenaMatchXp(args),final);
  assert.equal(store.get('players/1').xp,125);
});
