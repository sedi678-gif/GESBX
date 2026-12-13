"use client";

import React, { useEffect, useRef, useState } from 'react';
import { Check, Crown, ImagePlus, LoaderCircle, RotateCcw, Sparkles, Trash2, UploadCloud } from 'lucide-react';
import ProfilePhotoEditorModal from '@/app/components/profile/ProfilePhotoEditorModal';
import { uploadAllianceFlagImage } from '@/app/lib/allianceFlagMediaService';
import { useAllianceBrain } from './AllianceBrainContext';
import type { AllianceFlagConfig, AllianceFlagPattern, AllianceFlagShape } from './types';
import AllianceFlagPreview from './AllianceFlagPreview';
import AllianceFlagEmblem from './AllianceFlagEmblem';
import styles from './allianceFlagPremium.module.css';

type Preset = { id: string; name: string; colors: [string,string,string]; pattern: AllianceFlagPattern; emblem: string; shape: AllianceFlagShape };
const PRESETS: Preset[] = [
  { id:'aegis', name:'Aegis Pact', colors:['#071b43','#d8b45d','#163d72'], pattern:'diagonal', emblem:'faction-lion', shape:'swallowtail' },
  { id:'celestial', name:'Celestial', colors:['#17152f','#c7c5ed','#34305d'], pattern:'gradient', emblem:'faction-celestial', shape:'banner' },
  { id:'iron', name:'Iron Coalition', colors:['#101316','#b94a4d','#34383d'], pattern:'border', emblem:'faction-iron', shape:'rect' },
  { id:'syndicate', name:'Syndicate', colors:['#063d43','#65e3d2','#087b80'], pattern:'saltire', emblem:'faction-star', shape:'swallowtail' },
  { id:'vanguard', name:'Eternal Vanguard', colors:['#e8dfc8','#a8794e','#591f35'], pattern:'cross', emblem:'faction-vanguard', shape:'banner' },
];
const EMBLEMS: {id:string;label:string}[] = [
  {id:'crest-lion',label:'Aslan'},{id:'crest-celestial',label:'Kosmos'},{id:'crest-fist',label:'Dəmir yumruq'},
  {id:'crest-compass',label:'Ulduz kompası'},{id:'crest-winged-sword',label:'Qanadlı qılınc'},
  {id:'crest-wolf',label:'Canavar'},{id:'crest-eagle',label:'Qartal'},{id:'crest-dragon',label:'Əjdaha'},
  {id:'crest-crown',label:'Tac'},{id:'crest-tower',label:'Qala'},{id:'crest-crossed-swords',label:'Çarpaz qılınclar'},
  {id:'crest-trident',label:'Üçdişli nizə'},{id:'crest-phoenix',label:'Feniks'},{id:'crest-scorpion',label:'Əqrəb'},
  {id:'crest-fleur',label:'Heraldik zanbaq'}
];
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
  const applyPreset = (p:Preset) => patch({backgroundColor:p.colors[0],accentColor:p.colors[1],thirdColor:p.colors[2],pattern:p.pattern,emblem:p.emblem,shape:p.shape,imageUrl:undefined});
  const activePreset=PRESETS.find(p=>p.colors[0]===draft.backgroundColor && p.colors[1]===draft.accentColor && p.emblem===draft.emblem);

  return <section className={styles.studio} aria-label="Premium ittifaq bayrağı studiyası">
    <header className={styles.header}>
      <div><span className={styles.kicker}><Sparkles size={13}/> GESBX • FLAG STUDIO</span><h2>Bayraq emalatxanası</h2><p>İttifaqının özünəməxsus nişanını yarat.</p></div>
      <span className={styles.headerGem}><Crown size={23}/></span>
    </header>
    <div className={styles.stage}>
      <div className={styles.stageTop}><span><i/> CANLI ÖNİZLƏMƏ</span><span>{activeAlliance?.name || 'İttifaq'}</span></div>
      <div className={styles.preview}><AllianceFlagPreview flag={draft} size="lg" wave/></div>
      <div className={styles.stageBottom}><span>3D parça • metal işıqlandırma</span>{saved&&<span className={styles.saved}><Check size={13}/> Yadda saxlanılıb</span>}</div>
    </div>
    {!canEdit&&<p className={styles.permission}><Crown size={15}/> Bayrağı yalnız ittifaq lideri dəyişə bilər.</p>}
    <section className={styles.panel}>
      <div className={styles.sectionHead}><div><span className={styles.kicker}>01 / KOLLEKSİYA</span><h3>Hazır premium dizaynlar</h3></div><span className={styles.count}>5 FRAKSİYA ÜSLUBU</span></div>
      <div className={styles.presets}>{PRESETS.map(p=><button key={p.id} type="button" disabled={!canEdit||saving} onClick={()=>applyPreset(p)} className={`${styles.preset} ${activePreset?.id===p.id?styles.presetActive:''}`}>
        <span className={styles.presetFlag} style={{'--p1':p.colors[0],'--p2':p.colors[1],'--p3':p.colors[2]} as React.CSSProperties}><AllianceFlagEmblem emblem={p.emblem} size={34}/></span><span>{p.name}</span>
      </button>)}</div>
    </section>
    <section className={styles.panel}>
      <div className={styles.sectionHead}><div><span className={styles.kicker}>02 / RƏMZ</span><h3>Mərkəzi emblem</h3></div><span className={styles.count}>BÖYÜK FORMAT</span></div>
      <div className={styles.emblems}>{EMBLEMS.map(e=><button key={e.id} type="button" disabled={!canEdit||saving} aria-label={e.label} title={e.label} aria-pressed={draft.emblem===e.id} className={draft.emblem===e.id?styles.emblemActive:styles.emblem} onClick={()=>patch({emblem:e.id,imageUrl:undefined})}><AllianceFlagEmblem emblem={e.id} size={38}/></button>)}</div>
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
