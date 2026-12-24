'use strict';
// Web Crypto is available in Node 22+ and secure browser contexts.
// Rejection sampling keeps shuffles unbiased in both environments.
function randomInt(max) {
  if (!Number.isSafeInteger(max) || max < 1 || max > 0x100000000) throw new RangeError('Invalid random range');
  const limit = Math.floor(0x100000000 / max) * max;
  const value = new Uint32Array(1);
  do { globalThis.crypto.getRandomValues(value); } while (value[0] >= limit);
  return value[0] % max;
}
const energy = { ogru:3, qutb:3, felaket:3, duman:4, joker:4, guzgu:4, tikanli:4, sehrbaz:5, casus:5, '2x':5, qaya:5 };
const ids = Object.keys(energy);
const choices = { qutb:['fire','ice'], felaket:['quake','wave'] };
const cells = Array.from({length:30}, (_,i)=>i);
const neighbors = cells.map(i=>[i-6,i+6,i%6 ? i-1 : -1,i%6<5 ? i+1 : -1].filter(j=>j>=0 && j<30));
const pick = list => list[randomInt(list.length)];
function shuffle(list) {
  const out = [...list];
  for(let i=out.length-1;i>0;i--) {
    const j=randomInt(i+1);
    [out[i],out[j]]=[out[j],out[i]];
  }
  return out;
}
function group(board,start) {
  const found = new Set([start]);
  for(const i of found) for(const j of neighbors[i]) if(board[j]===board[start]) found.add(j);
  return [...found];
}
function swap(board,a,b) {
  const copy=board.slice();
  [copy[a],copy[b]]=[copy[b],copy[a]];
  return copy;
}
function moves(board,blocked=[]) {
  const options=[];
  for(const i of cells) for(const j of neighbors[i]) {
    if(blocked.includes(i)||blocked.includes(j)||board[i]===board[j]) continue;
    const combo=group(swap(board,i,j),j);
    if(combo.length>=3 && !combo.some(k=>blocked.includes(k))) options.push(combo);
  }
  return options.sort((a,b)=>b.length-a.length);
}
function fresh(deck) {
  for(let attempt=0;attempt<50;attempt++) {
    const board=[];
    for(const i of cells) {
      const allowed=deck.filter(id=>{
        board[i]=id;
        return group(board,i).length<3;
      });
      board[i]=pick(allowed);
    }
    if(moves(board).length) return board;
  }
  throw Error('BOARD_GENERATION');
}
function player(profile,now) {
  return { ...profile, seen:now, deck:[], board:[], bars:{}, score:0, seq:0, rev:0,
    times:{}, shield:0, mirror:0, double:0, frozen:[], fog:[], wire:[], last:0, event:null };
}
function start(p) {
  p.deck=[...p.deck,...shuffle(ids.filter(id=>!p.deck.includes(id)))].slice(0,5);
  p.board=fresh(p.deck);
  for(const id of p.deck) p.bars[id]=0;
}
function locked(p,now) {
  return [...(p.times.ice>now?p.frozen:[]), ...(p.times.tikanli>now?p.wire:[])];
}
function drop(p,removed) {
  for(let col=0;col<6;col++) {
    let write=24+col;
    for(let k=write;k>=0;k-=6) if(!removed.has(k)) {
      p.board[write]=p.board[k]; write-=6;
    }
    for(;write>=0;write-=6) p.board[write]=pick(p.deck);
  }
}
function resolve(p,now,credit) {
  const blocked=locked(p,now);
  const before=p.board.slice();
  const clears=new Set();
  for(let n=0;n<20;n++) {
    const remove=new Set();
    for(const i of cells) {
      if(remove.has(i)) continue;
      const combo=group(p.board,i);
      if(combo.length>=3 && !combo.some(k=>blocked.includes(k))) for(const k of combo) remove.add(k);
    }
    if(!remove.size) break;
    for(const i of remove) {
      if(credit) p.bars[p.board[i]]++;
      clears.add(i);
    }
    drop(p,remove);
  }
  if(!blocked.length && (!moves(p.board).length || cells.some(i=>group(p.board,i).length>=3))) p.board=fresh(p.deck);
  p.rev++;
  p.changed=cells.filter(i=>clears.has(i)||p.board[i]!==before[i]);
}
function move(p,a,b,now) {
  if(!Number.isInteger(a)||!Number.isInteger(b)||!neighbors[a]?.includes(b)||p.board[a]===p.board[b]) return false;
  const blocked=locked(p,now);
  if(blocked.includes(a)||blocked.includes(b)||p.times.wave>now||p.times.quake>now) return false;
  const next=swap(p.board,a,b);
  if(![a,b].some(i=>{const g=group(next,i);return g.length>=3&&!g.some(k=>blocked.includes(k));})) return false;
  p.board=next;
  resolve(p,now,true);
  return true;
}
function burn(p,now) {
  const combos=moves(p.board,locked(p,now));
  const best=combos[0];
  if(!best) return;
  const removed=new Set(best.slice(0,5));
  if(best.length<5) {
    const extra=combos.find(c=>c.every(i=>!removed.has(i)));
    if(extra) for(const i of extra.slice(0,3)) removed.add(i);
  }
  drop(p,removed);
  resolve(p,now,false);
  p.changed=[...new Set([...removed,...p.changed])];
}
function applyCard(p,other,id,choice,now) {
  if(!p.deck.includes(id)||p.bars[id]<energy[id]*2) return false;
  let effect=id;
  if(id==='joker') {
    const ready=other.deck.filter(k=>k!=='joker' && other.bars[k]>=energy[k]*2);
    if(!ready.length) return false;
    effect=pick(ready);
    other.bars[effect]-=energy[effect]*2;
    if(choices[effect]) choice=pick(choices[effect]);
  }
  if(choices[effect]) {
    if(!choices[effect].includes(choice)) return false;
    effect=choice;
  }
  p.bars[id]-=energy[id]*2;
  const factor=p.times.ice>now?0:p.double>0?2:1;
  if(p.double>0) p.double--;
  p.score+=energy[id]*factor;
  let target=other, source=p;
  if(['fire','ice','wave','quake','tikanli','ogru','sehrbaz','duman'].includes(effect)) {
    if(other.mirror>0) {other.mirror--; target=p;source=other;}
    if(target.shield>0) {target.shield--;effect='blocked';}
  }
  const extend=(who,key,ms)=>{who.times[key]=Math.max(now,who.times[key]||0)+ms;};
  switch(effect) {
    case 'ogru': {
      const amount=Math.min(target.score,source.times.ice>now?0:40*factor);
      target.score-=amount;source.score+=amount;break;
    }
    case 'qaya': p.shield++; break;
    case 'guzgu': p.mirror++; break;
    case '2x': p.double+=3; break;
    case 'casus': extend(p,effect,10000); break;
    case 'fire': burn(target,now); break;
    case 'sehrbaz': target.board=shuffle(target.board);resolve(target,now,false);target.changed=cells;break;
    case 'duman': target.fog=shuffle(cells).slice(0,15);extend(target,effect,3000);break;
    case 'ice': target.frozen=shuffle(cells).slice(0,8);extend(target,effect,3000);break;
    case 'tikanli': {
      const cols=shuffle([0,1,2,3,4,5]).slice(0,2);
      target.wire=cells.filter(i=>cols.includes(i%6));extend(target,effect,3000);break;
    }
    case 'wave': case 'quake': extend(target,effect,3000);break;
  }
  p.event={id,effect,at:now,reflected:target===p};
  return true;
}
function act(p,other,body,now) {
  if(body.seq!==p.seq+1||now-p.last<180) return false;
  const ok=body.op==='move'?body.rev===p.rev&&move(p,body.a,body.b,now):
    body.op==='use'&&applyCard(p,other,body.card,body.choice,now);
  if(ok) {p.seq++;p.last=now;}
  return ok;
}
function outcome(match,now) {
  const [a,b]=match.players;
  const cutoff=Math.min(now,match.end);
  const gone=match.players.map(p=>cutoff-p.seen>=10000);
  if(gone.every(Boolean)) return {winner:-1,amount:0,reason:'abandoned'};
  if(gone.some(Boolean)) return {winner:gone[0]?1:0,amount:500,reason:'offline'};
  if(now>=match.end) return {winner:a.score===b.score?-1:a.score>b.score?0:1,amount:Math.abs(a.score-b.score),reason:'time'};
  return null;
}
module.exports={ids,energy,player,start,act,outcome,moves,group};

