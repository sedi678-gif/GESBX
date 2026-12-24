"use client";

import NextImage from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { X, Swords, Shield, Timer, Trophy, Eye, WifiOff } from 'lucide-react';
import { callSecureApi } from '@/app/lib/secureFunctions';
import { MODEL_CARD_INFO_DEFS, modelCardImageUrl } from './modelCardsCatalog';
import { getMatch3CardRule, match3RuleStats } from './match3CardRules';
import { useAllianceBrain } from './AllianceBrainContext';
import { useAllianceScreenHold } from './AllianceScreenBusy';
import { portrait, stones, tint } from './GemStones';
import s from './gemDuel.module.css';
import { createPractice, stepPractice } from '../../../services/gemDuelPractice';

type Fighter = {
  name:string; avatar:string; alliance:string; seen:number; score:number; bars:Record<string,number>;
  board:string[]; deck:string[]; seq:number; rev:number; times:Record<string,number>;
  shield:number; mirror:number; double:number; frozen:number[]; fog:number[]; wire:number[];
  changed?:number[]; event?:{id:string;at:number;effect:string;reflected:boolean};
};
type Match = {
  state:'pick'|'play'|'done'; id:string; now:number; start:number; end:number; ranked:boolean; practice?:boolean;
  me:Fighter; other:Fighter; accepted:boolean; result?:{status:'win'|'loss'|'draw';reason:string;delta:number};
};
type Reply = Match | {state:'waiting'|'idle'};
type Request = Record<string,unknown> & {op:string};
const cards=MODEL_CARD_INFO_DEFS;
const art=(id:string)=>modelCardImageUrl(cards.find(c=>c.id===id)!);
const effects:Record<string,string>={fire:'Yanğın',ice:'Buz',quake:'Zəlzələ',wave:'Sunami',blocked:'Qalxan'};
const variants:Record<string,string[]>={qutb:['fire','ice'],felaket:['quake','wave']};
const count=(p:Fighter,id:string)=>Math.floor((p.bars[id]||0)/(2*getMatch3CardRule(id)!.energy));
const seconds=(ms:number)=>Math.max(0,Math.ceil(ms/1000));
const clock=(n:number)=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');

function Profile({p,now,enemy=false}:{p:Fighter;now:number;enemy?:boolean}) {
  const last=useRef(p.score);
  const [delta,setDelta]=useState(0);
  const [broken,setBroken]=useState(false);
  useEffect(()=>{
    setDelta(p.score-last.current);
    last.current=p.score;
  },[p.score]);
  return <div className={s.profile} data-enemy={enemy}>
    <div className={s.avatar}>{p.avatar&&!broken?<NextImage unoptimized width={64} height={64} loading="eager" src={p.avatar} alt="" onError={()=>setBroken(true)}/>:p.name.slice(0,1)}</div>
    <div className={s.identity}><b>{p.name}</b><span>{p.alliance||'İttifaqsız'}</span></div>
    <div className={s.buffs}>
      {p.shield>0&&<span><Shield size={13}/>{p.shield}</span>}
      {p.mirror>0&&<span>↩ {p.mirror}</span>}
      {p.double>0&&<span>2× · {p.double}</span>}
      {p.times.casus>now&&<span><Eye size={13}/>{seconds(p.times.casus-now)}</span>}
    </div>
    <div className={s.score} aria-live="polite" key={p.score}><b>{p.score}</b> XP
      {delta!==0&&<i className={delta<0?s.negative:''}>{delta>0?'+':''}{delta}</i>}
    </div>
  </div>;
}

function Board({p,now,onMove,hit}:{p:Fighter;now:number;hit?:Fighter['event'];onMove?:(a:number,b:number)=>void}) {
  const [selection,setSelection]=useState<{rev:number;index:number|null}>({rev:p.rev,index:null});
  const selected=selection.rev===p.rev?selection.index:null;
  const select=(index:number|null)=>setSelection({rev:p.rev,index});
  const drag=useRef<{x:number;y:number;i:number;rev:number}|null>(null);
  const stopped=p.times.wave>now||p.times.quake>now;
  const active=Object.keys(p.times).filter(k=>p.times[k]>now&&k!=='casus');
  function release(e:PointerEvent<HTMLButtonElement>) {
    const src=drag.current;
    drag.current=null;
    if(!onMove||!src||src.rev!==p.rev||stopped) return;
    const dx=e.clientX-src.x,dy=e.clientY-src.y;
    const i=src.i;
    if(Math.max(Math.abs(dx),Math.abs(dy))>10) {
      const j=i+(Math.abs(dx)>Math.abs(dy)?Math.sign(dx):6*Math.sign(dy));
      select(null);
      if(j>=0&&j<30&&Math.abs(i%6-j%6)<=1) onMove(i,j);
    } else if(selected!==null&&Math.abs(selected%6-i%6)+Math.abs(Math.floor(selected/6)-Math.floor(i/6))===1) {
      onMove(selected,i);select(null);
    } else select(selected===i?null:i);
  }
  const impact=hit&&now-hit.at<1450?hit.effect:'';
  const cast=p.event&&now-p.event.at<1450?p.event:null;
  return <div className={s.board} data-enemy={!onMove} data-quake={p.times.quake>now} data-wave={p.times.wave>now}>
    {p.board.map((id,i)=>{
      const mist=p.times.duman>now&&p.fog.includes(i);
      const ice=p.times.ice>now&&p.frozen.includes(i);
      const wire=p.times.tikanli>now&&p.wire.includes(i);
      return <button key={i} className={s.stone} style={tint(id)} data-id={id} data-on={selected===i}
        data-cover={mist?'fog':ice?'ice':wire?'wire':''} disabled={!onMove||stopped||ice||wire}
        aria-label={mist?'Duman':stones[id][0]} onPointerDown={e=>{
          if(!e.isPrimary) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current={i,x:e.clientX,y:e.clientY,rev:p.rev};
        }} onPointerCancel={()=>{drag.current=null;}} onPointerUp={release}
        onClick={e=>{
          if(e.detail!==0||!onMove) return;
          if(selected!==null&&Math.abs(selected%6-i%6)+Math.abs(Math.floor(selected/6)-Math.floor(i/6))===1) {
            onMove(selected,i);select(null);
          } else select(selected===i?null:i);
        }}>
        {mist?<i className={s.smoke}/> : <span key={p.changed?.includes(i)?p.rev:0}><NextImage unoptimized width={64} height={64} loading="eager" src={art(id)} style={portrait(id)} alt="" draggable={false}/></span>}
      </button>;
    })}
    {p.times.duman>now&&<div className={s.vapor} aria-hidden="true"><i/><i/><i/></div>}
    {p.times.quake>now&&<div className={s.fracture} aria-hidden="true"><i/><i/><i/>
      {Array.from({length:18},(_,i)=><span key={i} style={{left:(i*37%98)+'%',top:(i*17%80+10)+'%',animationDelay:-(i%9)*.12+'s',width:5+(i%5)*2+'px'}}/>)}
    </div>}
    {p.times.wave>now&&<div className={s.tide} aria-hidden="true"><i/><i/>{Array.from({length:20},(_,i)=><span key={i} style={{left:(i*31%98)+'%',animationDelay:-(i%11)*.13+'s'}}/>)}</div>}
    {cast&&<div className={s.cast} key={'cast'+cast.at} data-card={cast.id} aria-hidden="true" style={tint(cast.id)}>
      <NextImage unoptimized width={128} height={128} loading="eager" src={art(cast.id)} alt=""/>
      {cast.id==='joker'&&<NextImage unoptimized width={128} height={128} loading="eager" src={art(({fire:'qutb',ice:'qutb',wave:'felaket',quake:'felaket',blocked:'qaya'} as Record<string,string>)[cast.effect]||cast.effect)} alt=""/>}
    </div>}
    {impact&&<div key={hit?.at} className={s.impact} data-kind={impact} aria-hidden="true">
      <b/>
      {impact==='2x'&&<strong>2×</strong>}
      {impact==='casus'&&<em><Eye size={34}/></em>}
      {(impact==='qaya'||impact==='blocked')&&<em><Shield size={44}/></em>}
      {impact==='guzgu'&&<em>↩</em>}
      {impact==='ogru'&&<em>XP</em>}
      {Array.from({length:14},(_,i)=><i key={i} style={{'--angle':(i*360/14)+'deg','--delay':(i%4)*48+'ms'} as CSSProperties}/>)}
    </div>}
    {active.length>0&&<div className={s.conditions}>{active.map(id=><b key={id} data-fx={id}>{effects[id]||stones[id]?.[0]} · {seconds(p.times[id]-now)} s</b>)}</div>}
  </div>;
}

function Hand({p,show,activate}:{p:Fighter;show:boolean;activate?:(id:string)=>void}) {
  return <div className={s.hand} data-enemy={!activate}>
    {p.deck.map(id=>{
      const need=getMatch3CardRule(id)!.energy*2;
      const total=p.bars[id]||0, stock=count(p,id);
      return <button key={id} style={tint(id)} data-ready={show&&stock>0}
        aria-label={stones[id][0]+(show?' · '+stock+' istifadə':'')} disabled={!activate||!stock} onClick={()=>activate?.(id)}>
        <span><NextImage unoptimized width={64} height={64} loading="eager" src={art(id)} alt="" style={portrait(id)} draggable={false}/></span>
        {activate&&<b>{stones[id][0]}</b>}
        {show&&<><div className={s.track} key={stock}><i style={{width:(stock&&total%need===0?100:total%need/need*100)+'%'}}/></div>
          <em key={'count'+stock}>{stock>0?'×'+stock:total+'/'+need}</em></>}
      </button>;
    })}
  </div>;
}

function Duel({close}:{close:()=>void}) {
  const {userId,myProfile,activeAlliance}=useAllianceBrain();
  const [match,setMatch]=useState<Match|null>(null);
  const [draft,setDraft]=useState<string[]|null>(null);
  const [waiting,setWaiting]=useState(false);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState('');
  const [hint,setHint]=useState('');
  const [choice,setChoice]=useState('');
  const [confirm,setConfirm]=useState(false);
  const [now,setNow]=useState(Date.now);
  const offset=useRef(0);
  const onExit=useRef(close);
  useEffect(()=>{onExit.current=close;},[close]);
  const state=useRef<Match|null>(null);
  const practice=useRef<ReturnType<typeof createPractice>|null>(null);
  const updatePractice=useCallback((action:Request)=>{
    if(!practice.current) return;
    const data=stepPractice(practice.current,action,Date.now()) as Match;
    state.current=data;
    setMatch(data);
    setNow(data.now);
    setDraft(null);
    if(data.state==='play') setChoice(old=>old&&!count(data.me,old)?'':old);
    if(!data.accepted) setHint(action.card==='joker'?'Rəqibin hazır kartı yoxdur':'Gediş alınmadı');
    if(data.state==='done') {setChoice('');setConfirm(false);}
  },[]);
  function beginPractice() {
    if(busy.current||searching.current||waiting) return;
    practice.current=createPractice({
      name:myProfile?.displayName||'Sən',
      avatar:myProfile?.avatarUrl||'',
      alliance:activeAlliance?.name||myProfile?.allianceName||'İttifaqsız',
    },Date.now());
    setError('');
    setHint('');
    offset.current=0;
    updatePractice({op:'poll'});
  }
  const busy=useRef(false);
  const alive=useRef(true);
  const queue=useRef<Request[]>([]);
  const searching=useRef(false);
  const boundaryPoll=useRef(0);
  const pump=useRef<()=>void>(()=>{});
  const request=useCallback(async (action:Request)=>{
    if(practice.current) {updatePractice(action);return;}
    if(busy.current) {
      if(action.op==='pick') queue.current=queue.current.filter(x=>x.op!=='pick');
      if(action.op!=='poll'&&queue.current.length<6) queue.current.push(action);
      return;
    }
    busy.current=true;
    const current=state.current;
    if(action.op==='join') {setPending(true);searching.current=true;}
    const payload={userId,...action,...(current?{id:current.id,seq:current.me.seq+1}:{})};
    const sent=Date.now();
    try {
      const data=await callSecureApi<typeof payload,Reply>('/api/gem-duel','gemDuel',payload);
      if(!alive.current) return;
      setError('');
      searching.current=data.state==='waiting';
      setWaiting(searching.current);
      if('me' in data) {
        offset.current=data.now-(sent+Date.now())/2;
        setNow(Date.now()+offset.current);
        state.current=data;setMatch(data);
        if(!queue.current.some(x=>x.op==='pick')) setDraft(null);
        if(data.state==='play') setChoice(old=>old&&!count(data.me,old)?'':old);
        if(!data.accepted) setHint(action.card==='joker'?'Rəqibin hazır kartı yoxdur':'Gediş alınmadı');
        if(data.state==='done') {queue.current=[];setChoice('');setConfirm(false);}
      } else if(action.op==='cancel') onExit.current();
    } catch(err) {
      const msg=String(err);
      if(action.op==='join') searching.current=false;
      if(action.op==='pick') setDraft(null);
      setError(msg.includes('XP_REQUIRED')?'Döyüş üçün balansında XP olmalıdır.':msg.includes('PROFILE_LINK_MISMATCH')?'Profilin Firebase hesabına bağlanmayıb.':current?'Bağlantı bərpa olunur…':'Serverə qoşulmaq mümkün olmadı. Yenidən cəhd et.');
    } finally {
      busy.current=false;setPending(false);
      if(alive.current&&queue.current.length) window.setTimeout(()=>pump.current(),200);
    }
  },[userId,updatePractice]);
  useEffect(()=>{
    pump.current=()=>{if(alive.current&&!busy.current&&queue.current.length) void request(queue.current.shift()!);};
    alive.current=true;
    const tick=window.setInterval(()=>{
      const m=state.current;
      if(!m||m.state==='done') return;
      if(practice.current) {updatePractice({op:'poll'});return;}
      const at=Date.now()+offset.current;setNow(at);
      if(!busy.current&&!queue.current.length&&at>=(m.state==='pick'?m.start:m.end)&&at-boundaryPoll.current>950) {
        boundaryPoll.current=at;void request({op:'poll'});
      }
    },180);
    const poll=window.setInterval(()=>{
      if(!practice.current&&!busy.current&&!queue.current.length&&(searching.current||(state.current&&state.current.state!=='done'))) void request({op:'poll'});
    },1450);
    return ()=>{alive.current=false;clearInterval(tick);clearInterval(poll);};
  },[request,updatePractice]);
  useEffect(()=>{
    if(!hint) return;
    const t=setTimeout(()=>setHint(''),1200);return ()=>clearTimeout(t);
  },[hint]);
  function exit() {
    if(match&&match.state!=='done') setConfirm(true);
    else if(waiting) void request({op:'cancel'});
    else if(!pending) close();
  }
  const me=match?.me,other=match?.other;
  const chosen=draft??me?.deck??[];
  const left=match?seconds(match.end-now):0;
  const event=[me?.event,other?.event].sort((a,b)=>(b?.at||0)-(a?.at||0))[0];
  const eventLabel=event&&now-event.at<2100?(event===me?.event?'Sən':'Rəqib')+' · '+(effects[event.effect]||stones[event.effect]?.[0])+(event.reflected?' ↩':''):'';
  const strikes=['ogru','fire','ice','quake','wave','duman','tikanli','sehrbaz','blocked'];
  const landsOnOpponent=(e:Fighter['event'])=>!!e&&strikes.includes(e.effect)&&!e.reflected;
  const latestHit=(own:Fighter,rival:Fighter)=>[own.event&&!landsOnOpponent(own.event)?own.event:undefined,
    rival.event&&landsOnOpponent(rival.event)?rival.event:undefined].sort((a,b)=>(b?.at||0)-(a?.at||0))[0];
  const gap=other?now-other.seen:0;
  const activate=(card:string,variant?:string)=>{
    if(!left) return;
    if(!variant&&variants[card]) {setChoice(card);return;}
    setChoice('');void request({op:'use',card,choice:variant||''});
  };
  return <div className={s.overlay} role="dialog" aria-modal="true" aria-label="Gespix Match-3">

    <div className={s.shell}>
      {!match&&<div className={s.lobby}>
        <button className={s.close} onClick={exit} aria-label="Bağla"><X/></button>
        <div className={s.orbit} data-spin={waiting}>
          {['qutb','ogru','joker','felaket','2x'].map((id,i)=><div key={id} style={{...tint(id),'--i':i} as CSSProperties}><NextImage unoptimized width={64} height={64} loading="eager" src={art(id)} alt=""/></div>)}
        </div>
        <h1>{waiting?'Rəqib axtarılır…':'Match-3'}</h1>
        <p>{myProfile?.displayName||'Sən'} · {activeAlliance?.name||myProfile?.allianceName||'İttifaqsız'}</p>
        <div className={s.rules}>
          <b><Swords size={18}/> 1v1 · 90 saniyə · 5 kart</b>
          <p>Daşları sürüşdürüb eyni növdən ən azı 3-nü birləşdir. Hər dolan bar bir istifadə haqqı verir. XP üçün hazır karta toxun.</p>
          <p>Qalib xal fərqi qədər XP alır. İtki mövcud balansla məhdudlaşır. Bağlantı 10 saniyə ərzində bərpa olunmasa, məğlubiyyət və 500 XP-yə qədər itki qeydə alınır.</p>
        </div>
        {error&&<p role="alert">{error}</p>}
        <button className={s.primary} disabled={pending} onClick={()=>waiting?exit():void request({op:'join'})}>{waiting?'Axtarışı dayandır':pending?'Qoşulur…':'Rəqib axtar'}</button>
        {!waiting&&!pending&&<button className={s.practiceButton} onClick={beginPractice}>AI ilə sınaq oyna</button>}
        {!waiting&&!pending&&<small className={s.practiceNote}>Müvəqqəti sınaq · real XP balansın dəyişmir.</small>}
      </div>}
      {match&&me&&other&&match.state==='pick'&&<div className={s.picker}>
        <header><b>5 kart seç · {chosen.length}/5</b><span><Timer size={17}/> {seconds(match.start-now)} s</span><button onClick={exit} aria-label="Çıx"><X/></button></header>
        <p>{other.name} · {other.alliance||'İttifaqsız'}<br/>{error||'Vaxt bitəndə boş yerlər avtomatik tamamlanacaq.'}</p>
        {match.practice&&<button className={s.practiceStart} disabled={chosen.length!==5} onClick={()=>void request({op:'start'})}>Döyüşə başla</button>}
        <section>{cards.map(c=>{
          const rule=getMatch3CardRule(c.id)!;
          const on=chosen.includes(c.id);
          return <button key={c.id} style={tint(c.id)} aria-pressed={on} disabled={!on&&chosen.length>=5}
            onClick={()=>{
              const deck=on?chosen.filter(k=>k!==c.id):[...chosen,c.id];
              setDraft(deck);
              void request({op:'pick',deck});
            }}>
            <NextImage unoptimized width={96} height={96} loading="eager" src={art(c.id)} alt=""/><div><b>{on?'✓ ':''}{c.title}</b><small>{match3RuleStats(rule)}</small>{rule.description}</div>
          </button>;
        })}</section>
      </div>}
      {match&&me&&other&&match.state==='play'&&<div className={s.arena}>
        <Profile p={other} now={now} enemy/>
        <Hand p={other} show={me.times.casus>now}/>
        <Board p={other} now={now} hit={latestHit(other,me)}/>
        <div className={s.mid}>
          <button onClick={exit} aria-label="Çıx"><X size={19}/></button>
          <strong data-urgent={left<=10}><i className={s.dial} style={{'--arc':left*4+'deg'} as CSSProperties}/>{clock(left)}</strong>
          <b className={s.versus}>{match.practice?'AI':'VS'}</b>
          {(hint||error||gap>4500||eventLabel)&&<span key={event?.at}>{error||(gap>4500?'Rəqib yenidən qoşulur · '+seconds(10000-gap)+' s':hint||eventLabel)}</span>}
        </div>
        <Board p={me} now={now} hit={latestHit(me,other)} onMove={(a,b)=>{if(left) void request({op:'move',a,b,rev:me.rev});}}/>
        <Hand p={me} show activate={activate}/>
        <Profile p={me} now={now}/>
      </div>}
      {match?.result&&<div className={s.lobby}>
        {match.result.reason==='offline'?<WifiOff size={46}/>:<Trophy size={54} color="#ffe58d"/>}
        <h1>{{win:'Qələbə',loss:'Məğlubiyyət',draw:'Heç-heçə'}[match.result.status]}</h1>
        <p>{match.me.name} · {match.me.score} — {match.other.score} · {match.other.name}</p>
        <h2>{match.practice?match.me.score+' XP · Sınaq':(match.result.delta>0?'+':'')+match.result.delta+' XP'}</h2>
        <p>{match.result.reason==='time'?'Vaxt bitdi':'Bağlantı bərpa olunmadı'}{match.practice?' · Sınaq nəticəsi':!match.ranked?' · XP rejimi bağlıdır':''}</p>
        {match.practice&&<button className={s.primary} onClick={beginPractice}>Yenidən sına</button>}
        <button className={match.practice?s.practiceButton:s.primary} onClick={close}>İttifaqa qayıt</button>
      </div>}
      {(choice||confirm)&&<div className={s.scrim}><section>
        {!confirm&&choice&&<NextImage unoptimized width={128} height={128} loading="eager" className={s.choiceArt} src={art(choice)} alt=""/>}
        <h3>{confirm?'Döyüşdən çıxırsan?':'Təsiri seç'}</h3>
        {confirm?<><p>{match?.practice?'Sınağı bitirə bilərsən. Real XP balansın dəyişməyəcək.':'10 saniyəyə qayıtmasan, 500 XP-yə qədər itirə bilərsən.'}</p><button onClick={close}>Çıx</button></>:
          variants[choice].map(v=><button key={v} data-power={v} onClick={()=>activate(choice,v)}>{effects[v]}</button>)}
        <button onClick={()=>{setConfirm(false);setChoice('');}}>Geri</button>
      </section></div>}
    </div>
  </div>;
}

export default function GemMatchPractice({open,onClose}:{open:boolean;onClose:()=>void}) {
  useAllianceScreenHold(open);
  useEffect(()=>{
    if(!open) return;
    document.body.classList.add('gem-match-open');
    return ()=>{document.body.classList.remove('gem-match-open');};
  },[open]);
  return open&&typeof document!=='undefined'?createPortal(<Duel close={onClose}/>,document.body):null;
}

