const {test} = require('node:test');
const assert = require('node:assert/strict');
const firebase = require('./firebaseAdmin');
const calendar = require('../functions/src/gameAdPools');
test('Monday launch captures the first full week, partial launch remains manual',async t=>{
  const old=process.env.CRON_SECRET;
  process.env.CRON_SECRET='unit-test';
  t.after(()=>{ if(old===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=old; });
  let startDay='2026-12-21';
  const captured=[],settled=[],days=[];
  const db={doc:path=>({path,get:async()=>({exists:true})}),runTransaction:async fn=>fn({get:async()=>({exists:true,data:()=>({startDay})})}),
    collection:name=>({where:()=>({get:async()=>({docs:name==='weekly_alliance_pool'?[{id:'2026-12-21',data:()=>({schemaVersion:2})}]:[]})})}),
    getAll:async(...refs)=>refs.map(()=>({exists:true,data:()=>({status:'processed',schemaVersion:2})}))};
  t.mock.method(firebase,'getAdminFirestore',()=>db);
  t.mock.method(calendar,'bakuDayKey',()=> '2026-12-28');
  t.mock.method(calendar,'createGameAdPools',()=>({captureDay:d=>days.push(d),captureWeek:w=>captured.push(w),settleWeeklyGameAlliancePool:w=>settled.push(w)}));
  const handler=require('../api/game-ad-settlement');
  const run=()=>handler({method:'GET',headers:{authorization:'Bearer unit-test'}},{status(n){assert.equal(n,200);return this},json(){}});
  await run();
  startDay='2026-12-24';
  await run();
  assert.deepEqual(days,['2026-12-27','2026-12-27']);
  assert.deepEqual(captured,['2026-12-21']);
  assert.deepEqual(settled,captured);
});
