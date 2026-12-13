"use client";

import React, { useEffect, useRef, useState } from 'react';
import { Check, Crown, ImagePlus, LoaderCircle, RotateCcw, Sparkles, Trash2, UploadCloud } from 'lucide-react';
import ProfilePhotoEditorModal from '@/app/components/profile/ProfilePhotoEditorModal';
import { uploadAllianceFlagImage } from '@/app/lib/allianceFlagMediaService';
import { useAllianceBrain } from './AllianceBrainContext';
import type { AllianceFlagConfig, AllianceFlagPattern, AllianceFlagShape } from './types';
import AllianceFlagPreview from './AllianceFlagPreview';
import styles from './allianceFlagPremium.module.css';

type Preset = { id: string; name: string; colors: [string,string,string]; pattern: AllianceFlagPattern; emblem: string };
const PRESETS: Preset[] = [
  { id:'imperial', name:'Imperial Gold', colors:['#111827','#f6c453','#7c2d12'], pattern:'gradient', emblem:'🦁' },
  { id:'aurora', name:'Aurora', colors:['#082f49','#22d3ee','#312e81'], pattern:'diagonal', emblem:'🐺' },
  { id:'obsidian', name:'Obsidian', colors:['#09090b','#a1a1aa','#27272a'], pattern:'border', emblem:'⚔️' },
  { id:'royal', name:'Royal Purple', colors:['#2e1065','#c4b5fd','#701a75'], pattern:'sunburst', emblem:'👑' },
  { id:'inferno', name:'Inferno', colors:['#450a0a','#fb923c','#facc15'], pattern:'chevron', emblem:'🔥' },
  { id:'glacier', name:'Glacier', colors:['#0c4a6e','#bae6fd','#164e63'], pattern:'tricolor-h', emblem:'❄️' },
  { id:'emerald', name:'Emerald', colors:['#064e3b','#6ee7b7','#14532d'], pattern:'saltire', emblem:'🐉' },
  { id:'crimson', name:'Crimson', colors:['#4c0519','#fb7185','#fda4af'], pattern:'split-v', emblem:'🦂' },
  { id:'storm', name:'Storm', colors:['#172554','#60a5fa','#0f172a'], pattern:'stripes-h', emblem:'⚡' },
  { id:'sunrise', name:'Solar', colors:['#7c2d12','#fde68a','#be123c'], pattern:'sunburst', emblem:'☀️' },
  { id:'ocean', name:'Oceanic', colors:['#082f49','#67e8f9','#0f766e'], pattern:'saltire', emblem:'🌊' },
  { id:'steel', name:'Steel Legion', colors:['#1e293b','#e2e8f0','#475569'], pattern:'cross', emblem:'🛡️' },
];
const EMBLEMS = ['🐺','🦁','🦅','🐉','🦊','🐻','🦂','🐗','⚔️','🛡️','🏰','👑','🔱','🏹','🔥','❄️','⚡','🌙','☀️','⭐','💎','🔮','🌹','🌊','🏔️','⚜️','🎯','💀'];
const SHAPES: {id:AllianceFlagShape;label:string}[] = [
  {id:'rect',label:'Klassik'},{id:'swallowtail',label:'Quyruqlu'},{id:'banner',label:'Banner'},{id:'shield',label:'Qalxan'}
];

export default function AllianceFlagEditor() {
  const { activeAlliance, hubVisuals, handleUpdateAllianceFlag } = useAllianceBrain();
  const [draft,setDraft] = useState<AllianceFlagConfig>(hubVisuals.allianceFlag);
  const [saving,setSaving] = useState(false);
  const [saved,setSaved] = useState(false);
  const [file,setFile] = useState<File|null>(null);
  const [uploading,setUploading] = useState(false);
  const [error,setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const canEdit = hubVisuals.canEditAllianceFlag;

  useEffect(()=>setDraft(hubVisuals.allianceFlag),[hubVisuals.allianceFlag]);
  const patch = (value:Partial<AllianceFlagConfig>) => { setDraft(old=>({...old,...value})); setSaved(false); setError(''); };
  const save = async () => {
    if(!canEdit || saving) return;
    setSaving(true); setError('');
    try { await handleUpdateAllianceFlag(draft); setSaved(true); }
    catch(e) { setError(e instanceof Error ? e.message : 'Bayraq saxlanmadı. Yenidən cəhd edin.'); }
    finally { setSaving(false); }
  };
  const chooseFile = (event:React.ChangeEvent<HTMLInputElement>) => {
    const selected=event.target.files?.[0]; event.target.value='';
    if(!selected || !canEdit) return;
    if(!selected.type.startsWith('image/')) { setError('Qalereyadan şəkil faylı seçin.'); return; }
    if(selected.size>20*1024*1024) { setError('Şəklin ilkin ölçüsü 20 MB-dan kiçik olmalıdır.'); return; }
    setError(''); setFile(selected);
  };
  const upload = async (cropped:File) => {
    if(!activeAlliance || !canEdit || uploading) return;
    setUploading(true); setSaving(true); setError(''); setSaved(false);
    try {
      const url=await uploadAllianceFlagImage(activeAlliance.id,cropped);
      const next={...draft,imageUrl:url,imageUpdatedAt:Date.now(),imageOffsetX:0,imageOffsetY:0,imageScale:100,imageTint:'none' as const,imageFrame:'gold' as const};
      await handleUpdateAllianceFlag(next); setDraft(next); setSaved(true);
    } catch(e) {
      const detail=e instanceof Error?e.message:'Naməlum xəta';
      setError(`Şəkil yüklənmədi: ${detail}`);
    } finally { setUploading(false); setSaving(false); }
  };
  const removeImage = async () => {
    if(!canEdit || saving) return;
    const next={...draft}; delete next.imageUrl; delete next.imageUpdatedAt;
    setSaving(true); setError('');
    try { await handleUpdateAllianceFlag(next); setDraft(next); setSaved(true); }
    catch(e) { setError(e instanceof Error?e.message:'Şəkil silinmədi.'); }
    finally { setSaving(false); }
  };
  const applyPreset = (p:Preset) => patch({backgroundColor:p.colors[0],accentColor:p.colors[1],thirdColor:p.colors[2],pattern:p.pattern,emblem:p.emblem,imageUrl:undefined});
  const activePreset=PRESETS.find(p=>p.colors[0]===draft.backgroundColor && p.colors[1]===draft.accentColor && p.emblem===draft.emblem);

  return <section className={styles.studio} aria-label="Premium ittifaq bayrağı studiyası">
    <header className={styles.header}>
      <div><span className={styles.kicker}><Sparkles size={13}/> GESBX • FLAG STUDIO</span><h2>Bayraq emalatxanası</h2><p>İttifaqının özünəməxsus nişanını yarat.</p></div>
      <span className={styles.headerGem}><Crown size={23}/></span>
    </header>
    <div className={styles.stage}>
      <div className={styles.stageTop}><span><i/> CANLI ÖNİZLƏMƏ</span><span>{activeAlliance?.name || 'İttifaq'}</span></div>
      <div className={styles.preview}><AllianceFlagPreview flag={draft} size="lg" wave pole/></div>
      <div className={styles.stageBottom}><span>3D parça • metal işıqlandırma</span>{saved&&<span className={styles.saved}><Check size={13}/> Yadda saxlanılıb</span>}</div>
    </div>
    {!canEdit&&<p className={styles.permission}><Crown size={15}/> Bayrağı yalnız ittifaq lideri dəyişə bilər.</p>}
    <section className={styles.panel}>
      <div className={styles.sectionHead}><div><span className={styles.kicker}>01 / KOLLEKSİYA</span><h3>Hazır premium dizaynlar</h3></div><span className={styles.count}>12 ÜSLUB</span></div>
      <div className={styles.presets}>{PRESETS.map(p=><button key={p.id} type="button" disabled={!canEdit||saving} onClick={()=>applyPreset(p)} className={`${styles.preset} ${activePreset?.id===p.id?styles.presetActive:''}`}>
        <span className={styles.presetFlag} style={{'--p1':p.colors[0],'--p2':p.colors[1],'--p3':p.colors[2]} as React.CSSProperties}><b>{p.emblem}</b></span><span>{p.name}</span>
      </button>)}</div>
    </section>
    <section className={styles.panel}>
      <div className={styles.sectionHead}><div><span className={styles.kicker}>02 / RƏMZ</span><h3>Mərkəzi emblem</h3></div><span className={styles.count}>BÖYÜK FORMAT</span></div>
      <div className={styles.emblems}>{EMBLEMS.map(e=><button key={e} type="button" disabled={!canEdit||saving} aria-pressed={draft.emblem===e} className={draft.emblem===e?styles.emblemActive:styles.emblem} onClick={()=>patch({emblem:e,imageUrl:undefined})}>{e}</button>)}</div>
    </section>
    <section className={styles.panel}>
      <div className={styles.sectionHead}><div><span className={styles.kicker}>03 / FƏRDİLƏŞDİR</span><h3>Rəng və forma</h3></div></div>
      <div className={styles.colors}>
        {([{key:'backgroundColor',label:'Əsas rəng'},{key:'accentColor',label:'İşıq rəngi'},{key:'thirdColor',label:'Dərinlik rəngi'}] as const).map(c=><label key={c.key} className={styles.color}><input type="color" value={draft[c.key]||'#ffffff'} disabled={!canEdit||saving} onChange={e=>patch({[c.key]:e.target.value})}/><span>{c.label}<small>{draft[c.key]}</small></span></label>)}
      </div>
      <div className={styles.shapes}>{SHAPES.map(s=><button key={s.id} type="button" disabled={!canEdit||saving} aria-pressed={(draft.shape||'rect')===s.id} className={(draft.shape||'rect')===s.id?styles.shapeActive:styles.shape} onClick={()=>patch({shape:s.id})}><i data-shape={s.id}/>{s.label}</button>)}</div>
    </section>
    <section className={styles.panel}>
      <div className={styles.sectionHead}><div><span className={styles.kicker}>04 / ŞƏKİL</span><h3>Öz təsvirini əlavə et</h3></div><span className={styles.count}>JPG · PNG · WEBP</span></div>
      <button type="button" className={styles.upload} disabled={!canEdit||saving} onClick={()=>inputRef.current?.click()}>
        {draft.imageUrl?<img src={draft.imageUrl} alt="Cari ittifaq bayrağı təsviri"/>:<span className={styles.uploadIcon}><UploadCloud size={24}/></span>}
        <span><b>{draft.imageUrl?'Şəkli dəyiş':'Qalereyadan şəkil seç'}</b><small>Şəkil kəsilir, optimallaşdırılır və bayrağa yerləşdirilir.</small></span><ImagePlus size={20}/>
      </button>
      <input ref={inputRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={chooseFile}/>
      {draft.imageUrl&&<button type="button" className={styles.remove} disabled={!canEdit||saving} onClick={()=>void removeImage()}><Trash2 size={15}/> Şəkli sil</button>}
    </section>
    {error&&<p className={styles.error} role="alert">{error}</p>}
    {canEdit&&<button type="button" className={styles.save} disabled={saving||uploading} onClick={()=>void save()}>{saving?<><LoaderCircle size={17} className={styles.spin}/> Saxlanılır…</>:saved?<><Check size={17}/> Dəyişikliklər yadda saxlanılıb</>:<><Sparkles size={17}/> Premium bayrağı yadda saxla</>}</button>}
    <button type="button" className={styles.reset} disabled={!canEdit||saving} onClick={()=>{setDraft(hubVisuals.allianceFlag);setSaved(false);setError('');}}><RotateCcw size={14}/> Son saxlanılan dizayna qayıt</button>
    <ProfilePhotoEditorModal open={file!==null} kind="flag" file={file} onClose={()=>setFile(null)} onConfirm={upload}/>
  </section>;
}
