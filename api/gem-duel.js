'use strict';
const { ApiError, FieldValue, getAdminFirestore, applyCors, sendJson, verifySecureRequest, verifyIdentityAndAppCheck } = require('../services/apiSecurity');
const { writeXpLedgerTx, calculateDamageTransfer, isXpEnabled } = require('../functions/src/xpEngine');
const game = require('../services/gemDuel');
const { settlePendingReferralsForPlayer } = require('../services/xpReferralAutomation');
const seat = (db,id)=>db.doc('gem_seats/'+id);
const matchRef = (db,id)=>db.doc('gem_duels/'+id);
const validId = id=>typeof id==='string' && /^\d{1,20}$/.test(id);
const unavailable = u=>!u||u.banned===true||u.frozen===true||u.deleted===true;
const photo = p=>p.avatar || p.photoURL || p.photoUrl || p.userAvatar || p.avatarUrl || p.profileImage || p.profilePhoto;
async function account(tx,db,id,uid) {
  const [player,user]=await Promise.all(['players','users'].map(c=>tx.get(db.doc(c+'/'+id))));
  const p=player.data(),u=user.data();
  if(!uid||unavailable(p)||p.firebaseUid!==uid||u?.firebaseUid!==uid||unavailable(u)) return null;
  const image=String(photo(u)||photo(p)||'');
  return {p,profile:{id,uid,name:String(u.displayName||[u.name,u.surname].filter(Boolean).join(' ')||p.displayName||id).slice(0,64),
    avatar:/^https:\/\//i.test(image)?image.slice(0,4096):'',allianceId:String(p.allianceId||''),alliance:String(p.allianceName||'').slice(0,64)}};
}
async function settle(tx,db,match,result,now) {
  const {players,id}=match;
  let transfer=0;
  let referralCandidate=null;
  if(result.winner>=0 && result.amount>0 && match.ranked) {
    const records=await Promise.all(players.map(p=>account(tx,db,p.id,p.uid)));
    if(records.every(Boolean)) {
      const [a,b]=records.map(r=>r.p);
      const eligible=isXpEnabled(a)&&isXpEnabled(b)&&!(a.allianceId && a.allianceId===b.allianceId);
      transfer=calculateDamageTransfer(result.amount,records[1-result.winner].p.xp,eligible);
      if (transfer>0 && records[result.winner].p.hasAppliedReferral===true) referralCandidate=records[result.winner].profile.id;
      if(transfer>0) records.forEach(({p,profile},i)=>{
        const amount=i===result.winner?transfer:-transfer;
        const xpAfter=Math.round((Number(p.xp||0)+amount)*10)/10;
        const operationId='match3_'+id+'_'+i;
        tx.update(db.doc('players/'+profile.id),{ updatedAt: now });
        writeXpLedgerTx({tx,db,FieldValue,now,ref:db.doc('xp_ledger/'+operationId),input:{
          uid:profile.uid,playerId:profile.id,name:profile.name,allianceId:profile.allianceId,allianceName:profile.alliance,
          operationId,type:amount>0?'solo_arena_match3_in':'solo_arena_match3_out',amount,xpAfter,source:id,
          result:{matchId:id,reason:result.reason,transfer}
        }});
      });
    }
  }
  match.result={...result,transfer,referralCandidate};
  for(const p of players) tx.delete(seat(db,p.id));
}
function view(m,i,now,accepted=true) {
  const me=m.players[i],other=m.players[1-i];
  const clean=p=>{
    const visible = {...p};
    delete visible.uid;
    delete visible.allianceId;
    return visible;
  };
  const opponent=clean(other);
  if(!m.started) opponent.deck=[];
  if(!(me.times.casus>now)) opponent.bars={};
  return {state:m.result?'done':m.started?'play':'pick',id:m.id,now,start:m.start,end:m.end,ranked:m.ranked,
    me:clean(me),other:opponent,accepted,referralCandidate:m.result?.referralCandidate||null,result:m.result?{reason:m.result.reason,
      status:m.result.winner<0?'draw':m.result.winner===i?'win':'loss',
      delta:m.result.winner===i?m.result.transfer:-m.result.transfer}:null};
}
async function run(db,uid,body) {
  const {userId,op}=body;
  const ref=seat(db,userId);
  return db.runTransaction(async tx=>{
    const now=Date.now();
    const direct=typeof body.id==='string' && /^[A-Za-z0-9]{20}$/.test(body.id);
    const current=direct?null:(await tx.get(ref)).data();
    if(current && current.uid!==uid) throw new ApiError(403,'PROFILE_LINK_MISMATCH');
    const id=direct?body.id:current?.match;
    if(id) {
      const doc=matchRef(db,id);
      const m=(await tx.get(doc)).data();
      const i=m?.players.findIndex(p=>p.id===userId&&p.uid===uid)??-1;
      if(i<0) throw new ApiError(403,'MATCH_ACCESS');
      if(m.result) return view(m,i,now);
      const me=m.players[i];
      const result=game.outcome(m,now);
      let changed=false, accepted=true;
      if(result) {
        await settle(tx,db,m,result,now);
        changed=true;
      } else {
        if(now>=m.start&&!m.started) {
          m.players.forEach(game.start);m.started=true;changed=true;
        }
        if(direct && op==='pick'&&!m.started && Array.isArray(body.deck)&&body.deck.length<=5&&
          new Set(body.deck).size===body.deck.length&&body.deck.every(k=>game.ids.includes(k))&&body.seq===me.seq+1) {
          me.deck=body.deck;me.seq++;changed=true;
        }
        if(direct&&m.started&&(op==='move'||op==='use')) {
          accepted=game.act(me,m.players[1-i],body,now);
          changed=changed||accepted;
        }
        if(changed||now-me.seen>=1300) {me.seen=now;changed=true;}
      }
      if(changed) tx.set(doc,m);
      return view(m,i,now,accepted);
    }
    if(op==='cancel') {if(current) tx.delete(ref);return {state:'idle'};}
    if(op!=='join' && !(op==='poll'&&current)) return {state:'idle'};
    const self=await account(tx,db,userId,uid);
    if(!self) throw new ApiError(403,'PROFILE_LINK_MISMATCH');
    if(!(Number(self.p.xp)>0)) throw new ApiError(409,'XP_REQUIRED');
    const waiting=await tx.get(db.collection('gem_seats').where('seen','>',now-6000).limit(30));
    for(const snap of waiting.docs) {
      const q=snap.data();
      if(q.uid===uid||q.match||!q.enabled||snap.id===userId||!validId(snap.id)||
        (q.allianceId&&q.allianceId===self.profile.allianceId)) continue;
      const rival=await account(tx,db,snap.id,q.uid);
      if(!rival||!(Number(rival.p.xp)>0)||!isXpEnabled(rival.p)||
        (rival.p.allianceId&&rival.p.allianceId===self.p.allianceId)) continue;
      const doc=db.collection('gem_duels').doc();
      const m={id:doc.id,start:now+12000,end:now+102000,started:false,ranked:isXpEnabled(self.p),
        players:[game.player(self.profile,now),game.player(rival.profile,now)]};
      tx.create(doc,m);
      for(const p of m.players) tx.set(seat(db,p.id),{match:m.id,uid:p.uid});
      return view(m,0,now);
    }
    tx.set(ref,{uid,seen:now,enabled:isXpEnabled(self.p),allianceId:self.profile.allianceId});
    return {state:'waiting'};
  });
}
module.exports=async function handler(req,res) {
  if(applyCors(req,res)) return;
  if(req.method!=='POST') return sendJson(res,405,{error:'METHOD_NOT_ALLOWED'});
  try {
    const body=req.body;
    if(!validId(body?.userId)||!['join','cancel','poll','pick','move','use'].includes(body.op)||
      JSON.stringify(body).length>1024) throw new ApiError(400,'BAD_REQUEST');
    const identity=body.op==='join'?await verifySecureRequest(req,'gemDuel',body,{requireIdempotency:true}):await verifyIdentityAndAppCheck(req);
    const db = getAdminFirestore();
    const result = await run(db,identity.uid,body);
    const { referralCandidate, ...clientResult } = result;
    if(referralCandidate) await settlePendingReferralsForPlayer(db,referralCandidate,{referred:true}).catch(error=>console.error('[Match3 referral]',error?.code||'FAILED'));
    return sendJson(res,200,clientResult);
  } catch(error) {
    if(!(error instanceof ApiError)) console.error('gem-duel',error.code||'SERVER_ERROR');
    return sendJson(res,error instanceof ApiError?error.status:500,{error:error instanceof ApiError?error.code:'DUEL_UNAVAILABLE'});
  }
};
