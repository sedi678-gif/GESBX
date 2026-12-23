'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const game=require('../services/gemDuel');
function make(deck=[]) {
  const p=game.player({},0);p.deck=deck;game.start(p);return p;
}
function use(p,q,card,choice) {
  return game.act(p,q,{seq:p.seq+1,op:'use',card,choice},p.last+300);
}
test('valid boards, connected T and U groups, no points for a swap',()=>{
  const board=Array.from({length:30},(_,i)=>i);
  for(const shape of [[0,1,2,7,13],[0,6,12,13,14,8,2]]) {
    const next=board.slice();shape.forEach(i=>next[i]='same');
    assert.equal(game.group(next,0).length,shape.length);
  }
  for(let n=0;n<30;n++) {
    const p=make(),q=make();
    assert.equal(new Set(p.deck).size,5);
    assert.ok(p.board.every((x,i)=>p.deck.includes(x)&&game.group(p.board,i).length<3));
    let moved=false;
    for(let a=0;a<30&&!moved;a++) for(const b of [a+1,a+6]) {
      if(game.act(p,q,{op:'move',a,b,seq:1,rev:0},1000)) {moved=true;break;}
    }
    assert.ok(moved);assert.equal(p.score,0);
    assert.ok(Object.values(p.bars).reduce((a,b)=>a+b,0)>=3);
    assert.equal(game.act(p,q,{op:'move',a:0,b:1,seq:1,rev:0},2000),false);
  }
});
test('stored uses, doubled theft, balance cap and stacked durations',()=>{
  const p=make(['2x','ogru','duman']),q=make();
  Object.assign(p.bars,{'2x':10,ogru:19,duman:24});q.score=95;
  assert.ok(use(p,q,'2x'));
  for(let i=0;i<3;i++) assert.ok(use(p,q,'ogru'));
  assert.equal(p.score,118);assert.equal(q.score,0);assert.equal(p.bars.ogru,1);
  assert.equal(use(p,q,'ogru'),false);
  for(let i=0;i<3;i++) assert.ok(use(p,q,'duman'));
  assert.equal(q.times.duman,10500);assert.equal(q.fog.length,15);
});
test('dual cards, mirror, shield, frozen XP and no joker charge loss on empty target',()=>{
  const p=make(['joker','felaket','qutb','sehrbaz','casus']),q=make(['qaya','guzgu','ogru']);
  for(const k of p.deck)p.bars[k]=30;
  assert.equal(use(p,q,'joker'),false);assert.equal(p.bars.joker,30);
  q.bars.guzgu=8;q.bars.qaya=10;
  use(q,p,'guzgu');use(p,q,'felaket','wave');assert.equal(p.times.wave,3300);
  use(q,p,'qaya');use(p,q,'felaket','quake');assert.equal(q.times.quake,undefined);
  assert.equal(use(p,q,'qutb','bad'),false);
  use(p,q,'qutb','ice');assert.equal(q.frozen.length,8);
  const score=q.score;q.bars.ogru=6;use(q,p,'ogru');assert.equal(q.score,score);
  use(p,q,'qutb','fire');use(p,q,'sehrbaz');use(p,q,'casus');assert.equal(p.times.casus,p.last+10000);
});
test('one deadline and ten-second reconnect grace',()=>{
  const m={players:[make(),make()],end:90000};m.players[0].seen=86000;m.players[1].seen=80000;
  assert.equal(game.outcome(m,89999),null);
  assert.equal(game.outcome(m,90000).amount,500);
  m.players[1].seen=81000;m.players[1].score=29;
  assert.deepEqual(game.outcome(m,120000),{winner:1,amount:29,reason:'time'});
});
test('authenticated matchmaking, capped settlement and replay against a transactional store double',async()=>{
  const fs=require('node:fs');
  const records=new Map();
  let now=100000;
  const ref=path=>({path,id:path.split('/').pop()});
  const db={
    doc:ref,
    collection:name=>({doc:()=>ref(name+'/12345678901234567890'),where:(_,op,cutoff)=>({limit:()=>({name,cutoff})})}),
    async runTransaction(fn) {
      const pending=new Map();
      const snap=r=>({id:r.id,data:()=>structuredClone(records.get(r.path))});
      const tx={
        async get(r) {
          assert.equal(pending.size,0);
          if(r.name) return {docs:[...records].filter(([path,v])=>path.startsWith(r.name+'/')&&v.seen>r.cutoff).map(([path])=>snap(ref(path)))};
          return snap(r);
        },
        set(r,d,opts) {pending.set(r.path,opts?.merge?{...(pending.get(r.path)||records.get(r.path)),...d}:d);},
        update(r,d){tx.set(r,d,{merge:true});},
        create(r,d){assert.ok(!records.has(r.path));tx.set(r,d);},
        delete(r){pending.set(r.path,null);}
      };
      const result=await fn(tx);
      for(const [k,v] of pending) if(v) records.set(k,structuredClone(v));else records.delete(k);
      return result;
    }
  };
  for(const userId of ['1','2','3']) {
    const user={firebaseUid:'uid'+userId,displayName:'P'+userId,allianceId:userId==='3'?'B':'A',xp:20};
    records.set('players/'+userId,user);records.set('users/'+userId,user);
  }
  const verify=async req=>({uid:req.uid});
  const security={ApiError:class extends Error{constructor(status,code){super(code);this.status=status;this.code=code;}},
    applyCors:()=>false,sendJson:(_,status,data)=>({status,...data}),getAdminFirestore:()=>db,
    verifySecureRequest:verify,verifyIdentityAndAppCheck:verify,FieldValue:{increment:x=>x,serverTimestamp:()=>now}};
  const api={};
  const code=fs.readFileSync(require.resolve('../api/gem-duel.js'),'utf8');
  new Function('module','require','Date',code)(api,k=>k.endsWith('apiSecurity')?security:require(k),{now:()=>now});
  const send=(userId,op,extra={},uid='uid'+userId)=>api.exports({method:'POST',uid,body:{userId,op,...extra}},{});
  assert.equal((await send('1','join')).state,'waiting');
  assert.equal((await send('2','join')).state,'waiting');
  const {id,state}=await send('3','join');
  assert.equal(state,'pick');
  assert.equal((await send('1','poll',{id},'uid2')).status,403);
  assert.equal((await send('1','poll',{id})).other.name,'P3');
  now+=6000;
  await send('1','poll',{id});await send('3','poll',{id});
  now+=6000;
  assert.equal((await send('1','poll',{id})).state,'play');
  await send('3','poll',{id});now+=6000;await send('1','poll',{id});
  now+=4000;
  const result=await send('1','poll',{id});
  assert.equal(result.result.delta,20);
  assert.equal((await send('3','poll',{id})).result.delta,-20);
  assert.equal(records.get('players/1').xp,40);
  assert.equal(records.get('players/3').xp,0);
  for(const prefix of ['xp_ledger/','xp_leaderboard_daily/','xp_leaderboard_weekly/']) assert.equal([...records.keys()].filter(k=>k.startsWith(prefix)).length,2);
});


test('practice shares the live game rules, auto-selects cards and plays without a server',()=>{
  const {createPractice,stepPractice}=require('../services/gemDuelPractice');
  const session=createPractice({name:'Test',avatar:'',alliance:'Demo'},100000);
  const pick=stepPractice(session,{op:'pick',deck:['ogru','qutb','2x','qaya','felaket']},101000);
  assert.equal(pick.state,'pick');assert.equal(pick.me.deck.length,5);assert.equal(pick.other.deck.length,0);
  const battle=stepPractice(session,{op:'start'},102000);
  assert.equal(battle.state,'play');
  assert.equal(battle.end-battle.start,90000);
  assert.equal(battle.me.board.length,30);assert.equal(battle.other.board.length,30);
  assert.equal(battle.ranked,false);assert.equal(battle.practice,true);
  // An earned use has exactly the same effect as in a live battle.
  session.players[0].bars.ogru=12;session.players[1].score=80;
  const activated=stepPractice(session,{op:'use',card:'ogru'},102500);
  assert.equal(activated.me.score,43);assert.equal(activated.me.bars.ogru,6);
  assert.equal(activated.other.score,40);assert.deepEqual(activated.other.bars,{});
  assert.equal(stepPractice(session,{op:'poll'},104999).other.seq,0);
  const tick=stepPractice(session,{op:'poll'},105000);
  assert.ok(session.nextBotAt>=108000 && session.nextBotAt<109750);
  assert.equal(stepPractice(session,{op:'poll'},session.nextBotAt-1).other.seq,tick.other.seq);
  assert.ok(tick.other.seq>0);assert.equal(tick.state,'play');
  const end=stepPractice(session,{op:'poll'},192000);
  assert.equal(end.state,'done');assert.equal(end.result.delta,0);
  assert.deepEqual(stepPractice(session,{op:'use',card:'ogru'},193000).me,end.me);
});

test('practice timeout fills missing cards with no real-player penalty',()=>{
  const {createPractice,stepPractice}=require('../services/gemDuelPractice');
  const session=createPractice({name:'Test'},100000);
  stepPractice(session,{op:'pick',deck:['joker']},101000);
  const battle=stepPractice(session,{op:'poll'},112000);
  assert.equal(battle.state,'play');assert.equal(battle.me.deck.length,5);
  assert.ok(battle.me.deck.includes('joker'));
  assert.equal(stepPractice(session,{op:'poll'},202000).result.delta,0);
});
