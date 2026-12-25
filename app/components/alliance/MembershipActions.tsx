'use client';
import { useState, useEffect } from 'react';
import { collection, onSnapshot, where, query } from 'firebase/firestore';
import { Mail, UserPlus } from 'lucide-react';
import { db } from '@/firebase';
import { useUser } from '@/context/UserContext';
import { useClock } from '@/app/lib/useClock';
import { membership, type Membership } from './membership';
import { useAllianceBrain } from './AllianceBrainContext';
import AllianceMapSheet from './AllianceMapSheet';
import s from './membership.module.css';

export function MembershipAction({ target, allianceId }: { target?: string; allianceId?: string }) {
  const { userId, playerProfile } = useUser();
  const [status,setStatus] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const own = playerProfile?.odId === userId ? playerProfile.allianceId : null;
  const id = target ? own : allianceId;
  if (target && !own && target !== userId) return <small role="status" style={{color:'#ddd6fe', padding:10}}>
    {playerProfile?.odId === userId ? 'Dəvət göndərmək üçün ittifaq üzvü olmalısan.' : 'İttifaq məlumatı hələ yüklənməyib.'}
  </small>;
  if (!id || target === userId || (!target && own) || !/^\d{1,20}$/.test(userId)) return null;
  async function send() {
    if (busy || !id) return;
    setBusy(true); setError('');
    try {
      const result = await membership(target ? 'invite' : 'request', { userId, allianceId:id, ...(target ? {playerId:target} : {}) });
      setStatus(result.kind === 'invite' ? 'Dəvət gözləmədədir' : 'Müraciət gözləmədədir');
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return <div className={s.action}><button type="button" className={s.send} disabled={busy || !!status} onClick={send}><UserPlus size={16}/>{busy ? 'Göndərilir…' : status || (target ? 'İttifaqa dəvət et' : 'Qoşulmaq üçün müraciət et')}</button>{error && <small role="alert">{error}</small>}</div>;
}

export function MembershipInbox() {
  const { userId, activeAlliance } = useAllianceBrain();
  const manager = activeAlliance && (activeAlliance.leaderId === userId || activeAlliance.assistantLeaderIds?.includes(userId));
  const [open,setOpen] = useState(false);
  if (!/^\d{1,20}$/.test(userId)) return null;
  const id = manager ? activeAlliance?.id : undefined;
  return <>
    <button type="button" className={s.inbox} onClick={()=>setOpen(true)}><Mail size={15}/>Dəvətlər və müraciətlər</button>
    <AllianceMapSheet title="Dəvətlər və müraciətlər" open={open} onClose={()=>setOpen(false)}>
      {open && <InboxContent key={userId+':'+id} userId={userId} allianceId={id}/>}
    </AllianceMapSheet>
  </>;
}
function InboxContent({userId,allianceId}:{userId:string;allianceId?:string}) {
  const [rows,setRows] = useState<Membership[]|null>(null);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const now = useClock(15000);
  useEffect(()=>{
    const source = collection(db,'alliance_membership_requests');
    const filters = [where('playerId','==',userId), where('createdBy','==',userId)];
    if (allianceId) filters.push(where('allianceId','==',allianceId));
    const groups = new Map<number,Membership[]>();
    const stops = filters.map((filter,index)=>onSnapshot(query(source,filter,where('status','==','pending')),snap=>{
      groups.set(index,snap.docs.map(d=>d.data() as Membership));
      setRows([...new Map([...groups.values()].flat().map(row=>[row.allianceId+'_'+row.playerId,row])).values()]);
    },()=>setError('Sorğuları yükləmək mümkün olmadı.')));
    return ()=>stops.forEach(stop=>stop());
  },[userId,allianceId]);
  async function respond(row:Membership, decision:string) {
    setBusy(true); setError('');
    try { await membership('respond',{userId,playerId:row.playerId,allianceId:row.allianceId,version:String(row.createdAt),decision}); }
    catch(e) {setError((e as Error).message);}
    finally {setBusy(false);}
  }
  const pending = rows?.filter(row=>row.expiresAt>now && (row.playerId===userId || row.createdBy===userId || row.kind==='request'));
  return <section className={s.list}>
    {error && <p role="alert">{error}</p>}
    {!pending && !error && 'Yüklənir…'}
    {pending?.length===0 && !error && 'Gözləyən sorğu yoxdur.'}
    {pending?.map(row=>{
      const sent = row.createdBy===userId;
      return <article key={row.allianceId+'_'+row.playerId}>
        <strong>{row.allianceName}</strong>
        <p>{row.kind==='invite' ? sent ? row.playerName+' üçün dəvət' : row.createdByName+' səni dəvət edir' : sent ? 'Müraciətin gözləmədədir' : row.playerName+' qoşulmaq istəyir'}</p>
        {sent ? <button disabled={busy} onClick={()=>respond(row,'cancel')}>Geri götür</button> : <>
          <button disabled={busy} onClick={()=>respond(row,'accept')}>Qəbul et</button>
          <button disabled={busy} onClick={()=>respond(row,'reject')}>Rədd et</button>
        </>}
      </article>;
    })}
  </section>;
}
