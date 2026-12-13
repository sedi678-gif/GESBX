"use client";

import React, { useEffect, useRef, useState } from 'react';
import {
  Check, Crown, ImagePlus, LoaderCircle, Palette, RotateCcw,
  Sparkles, Trash2, UploadCloud, WandSparkles, Move, Frame,
} from 'lucide-react';
import ProfilePhotoEditorModal from '@/app/components/profile/ProfilePhotoEditorModal';
import { uploadAllianceFlagImage } from '@/app/lib/allianceFlagMediaService';
import { useAllianceBrain } from './AllianceBrainContext';
import { AllianceFlagConfig, AllianceFlagImageFrame, AllianceFlagImageTint } from './types';
import AllianceFlagPreview from './AllianceFlagPreview';
import { FLAG_EMBLEM_PRESETS, FLAG_PATTERN_OPTIONS, FLAG_SHAPE_OPTIONS } from './allianceFlagConfig';
import styles from './alliance.module.css';

type FlagTab = 'design' | 'image' | 'finish' | 'color';

const TINTS: { id: AllianceFlagImageTint; label: string; color: string }[] = [
  { id: 'none', label: 'Orijinal', color: 'linear-gradient(135deg,#e2e8f0,#64748b)' },
  { id: 'gold', label: 'Qızılı', color: 'linear-gradient(135deg,#fff0a8,#b7791f)' },
  { id: 'ice', label: 'Buz', color: 'linear-gradient(135deg,#ecfeff,#38bdf8)' },
  { id: 'violet', label: 'Bənövşəyi', color: 'linear-gradient(135deg,#ede9fe,#7c3aed)' },
  { id: 'crimson', label: 'Al-qırmızı', color: 'linear-gradient(135deg,#fecdd3,#be123c)' },
];
const FRAMES: { id: AllianceFlagImageFrame; label: string }[] = [
  { id: 'none', label: 'Çərçivəsiz' },
  { id: 'gold', label: 'Qızıl' },
  { id: 'silver', label: 'Gümüş' },
  { id: 'obsidian', label: 'Obsidian' },
];

export default function AllianceFlagEditor() {
  const { activeAlliance, hubVisuals, handleUpdateAllianceFlag } = useAllianceBrain();
  const [draft, setDraft] = useState<AllianceFlagConfig>(hubVisuals.allianceFlag);
  const [tab, setTab] = useState<FlagTab>('image');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [flagPhotoFile, setFlagPhotoFile] = useState<File | null>(null);
  const [uploadingFlagImage, setUploadingFlagImage] = useState(false);
  const [error, setError] = useState('');
  const flagInputRef = useRef<HTMLInputElement>(null);
  const canEdit = hubVisuals.canEditAllianceFlag;

  useEffect(() => setDraft(hubVisuals.allianceFlag), [hubVisuals.allianceFlag]);

  const patchDraft = (patch: Partial<AllianceFlagConfig>) => {
    setDraft((previous) => ({ ...previous, ...patch }));
    setSaved(false);
    setError('');
  };

  const handleSave = async () => {
    if (!canEdit || saving) return;
    setSaving(true);
    setError('');
    try {
      await handleUpdateAllianceFlag(draft);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bayraq saxlanmadı. Yenidən cəhd edin.');
    } finally {
      setSaving(false);
    }
  };

  const handleFlagFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !canEdit) return;
    if (file.type !== 'image/png' || !file.name.toLowerCase().endsWith('.png')) {
      setError('Yalnız PNG formatında şəkil seçə bilərsiniz.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('Şəkil 8 MB-dan kiçik olmalıdır.');
      return;
    }
    setError('');
    setFlagPhotoFile(file);
  };

  const uploadFlagPhoto = async (file: File) => {
    if (!activeAlliance || !canEdit || uploadingFlagImage) return;
    const previousDraft = draft;
    setFlagPhotoFile(null);
    setUploadingFlagImage(true);
    setSaving(true);
    setSaved(false);
    setError('');
    try {
      const url = await uploadAllianceFlagImage(activeAlliance.id, file);
      const persisted: AllianceFlagConfig = {
        ...previousDraft,
        imageUrl: url,
        imageUpdatedAt: Date.now(),
        imageOffsetX: 0,
        imageOffsetY: 0,
        imageScale: 100,
        imageTint: previousDraft.imageTint ?? 'none',
        imageFrame: previousDraft.imageFrame ?? 'gold',
      };
      await handleUpdateAllianceFlag(persisted);
      setDraft(persisted);
      setSaved(true);
    } catch (err) {
      setDraft(previousDraft);
      setError(err instanceof Error ? err.message : 'Şəkil yüklənmədi. Yenidən cəhd edin.');
    } finally {
      setUploadingFlagImage(false);
      setSaving(false);
    }
  };

  const removeImage = async () => {
    if (!canEdit || saving) return;
    const next = { ...draft };
    delete next.imageUrl;
    delete next.imageUpdatedAt;
    setSaving(true);
    setError('');
    try {
      await handleUpdateAllianceFlag(next);
      setDraft(next);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Şəkil silinmədi.');
    } finally {
      setSaving(false);
    }
  };

  const tabs: { id: FlagTab; label: string; icon: React.ReactNode }[] = [
    { id: 'design', label: 'Dizayn', icon: <WandSparkles size={16} /> },
    { id: 'image', label: 'Şəkil', icon: <ImagePlus size={16} /> },
    { id: 'finish', label: 'Görünüş', icon: <Frame size={16} /> },
    { id: 'color', label: 'Rəng', icon: <Palette size={16} /> },
  ];

  return (
    <section className={styles.allianceFlagEditorSheet} aria-label="İttifaq bayrağı redaktoru">
      <header className={styles.flagStudioHeader}>
        <div>
          <span className={styles.flagStudioEyebrow}><Sparkles size={13} /> FLAG ATELIER</span>
          <h3>İttifaqının bayrağını yarat</h3>
          <p>Şəklini seç, yerləşdir və öz üslubunu ver.</p>
        </div>
        <span className={styles.flagStudioCrest}><WandSparkles size={21} /></span>
      </header>

      <div className={styles.flagStudioStage}>
        <div className={styles.flagStudioStageGlow} />
        <div className={styles.flagStudioStageTop}>
          <span><span className={styles.flagStudioLiveDot} /> CANLI 3D ÖNİZLƏMƏ</span>
          <span>{activeAlliance?.name || 'İttifaq bayrağı'}</span>
        </div>
        <div className={styles.allianceFlagEditorPreviewRow}>
          <AllianceFlagPreview flag={draft} size="lg" wave pole={false} />
        </div>
        <div className={styles.flagStudioStageBottom}>
          <span><Sparkles size={12} /> Dəyişikliklər dərhal görünür</span>
          {saved && <span className={styles.flagStudioSaved}><Check size={12} /> Yadda saxlanılıb</span>}
        </div>
      </div>

      {!canEdit && <div className={styles.flagStudioPermission}><Crown size={16} /> Bayrağı yalnız ittifaq lideri dəyişə bilər.</div>}

      <div className={styles.allianceFlagTabs} role="tablist" aria-label="Bayraq alətləri">
        {tabs.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id}
            className={`${styles.allianceFlagTab} ${tab === item.id ? styles.allianceFlagTabActive : ''}`}
            onClick={() => setTab(item.id)}>
            {item.icon}<span>{item.label}</span>
          </button>
        ))}
      </div>

      {tab === 'design' && (
        <div className={styles.flagStudioControlPanel}>
          <div className={styles.flagStudioSectionTitle}><span>Bayrağın quruluşu</span><small>NAQŞ VƏ RƏMZ</small></div>
          <div className={styles.flagStudioPatternGrid}>
            {FLAG_PATTERN_OPTIONS.map((pattern) => (
              <button key={pattern.id} type="button" disabled={!canEdit || saving}
                className={`${styles.flagStudioPatternChoice} ${draft.pattern === pattern.id ? styles.flagStudioPatternChoiceActive : ''}`}
                aria-pressed={draft.pattern === pattern.id} onClick={() => patchDraft({ pattern: pattern.id })}>
                <span className={styles.flagStudioPatternSample} data-pattern={pattern.id}
                  style={{ '--flag-bg': draft.backgroundColor, '--flag-accent': draft.accentColor, '--flag-third': draft.thirdColor || '#f8fafc' } as React.CSSProperties} />
                <small>{pattern.label}</small>
              </button>
            ))}
          </div>
          <div className={styles.flagStudioSectionTitle}><span>İttifaq rəmzi</span><small>3D EMBLEM</small></div>
          <div className={styles.flagStudioEmblemGrid}>
            {FLAG_EMBLEM_PRESETS.map((emblem) => (
              <button key={emblem} type="button" disabled={!canEdit || saving}
                className={`${styles.flagStudioEmblemChoice} ${draft.emblem === emblem ? styles.flagStudioEmblemChoiceActive : ''}`}
                aria-pressed={draft.emblem === emblem} onClick={() => patchDraft({ emblem })}>{emblem}</button>
            ))}
          </div>
          <div className={styles.flagStudioSectionTitle}><span>Bayrağın silueti</span><small>FORM</small></div>
          <div className={styles.flagStudioShapeGrid}>
            {FLAG_SHAPE_OPTIONS.map((shape) => (
              <button key={shape.id} type="button" disabled={!canEdit || saving}
                className={`${styles.flagStudioShapeChoice} ${(draft.shape ?? 'rect') === shape.id ? styles.flagStudioShapeChoiceActive : ''}`}
                aria-pressed={(draft.shape ?? 'rect') === shape.id} onClick={() => patchDraft({ shape: shape.id })}>
                <span className={styles.flagStudioShapeSample} data-shape={shape.id} /><span>{shape.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'image' && (
        <div className={styles.flagStudioControlPanel}>
          <div className={styles.flagStudioSectionTitle}><span>Bayraq təsviri</span><small>PNG · MAX 8 MB</small></div>
          <button type="button" className={styles.allianceFlagImageDrop}
            disabled={!canEdit || uploadingFlagImage || saving} onClick={() => flagInputRef.current?.click()}>
            {draft.imageUrl
              ? <img src={draft.imageUrl} alt="Bayrağın hazırkı şəkli" className={styles.allianceFlagImageDropImg} />
              : <span className={styles.flagUploadIcon}><UploadCloud size={27} /></span>}
            <strong>{uploadingFlagImage ? 'Şəkil yüklənir…' : draft.imageUrl ? 'Şəkli dəyiş' : 'Qalereyadan şəkil seç'}</strong>
            <span className={styles.allianceFlagImageDropLabel}>Şəffaf fonlu PNG daha təmiz nəticə verir</span>
          </button>
          <input ref={flagInputRef} type="file" accept="image/png,.png" hidden onChange={handleFlagFile} />
          {draft.imageUrl ? (
            <>
              <div className={styles.flagStudioSectionTitle}><span><Move size={13} /> Şəklin mövqeyi</span><small>SAĞA / SOLA · YUXARI / AŞAĞI</small></div>
              <label className={styles.flagStudioSlider}>
                <span>Üfüqi yerləşmə <output>{draft.imageOffsetX ?? 0}</output></span>
                <input type="range" min="-100" max="100" step="1" value={draft.imageOffsetX ?? 0}
                  disabled={!canEdit || saving} onChange={(event) => patchDraft({ imageOffsetX: Number(event.target.value) })} />
              </label>
              <label className={styles.flagStudioSlider}>
                <span>Şaquli yerləşmə <output>{draft.imageOffsetY ?? 0}</output></span>
                <input type="range" min="-100" max="100" step="1" value={draft.imageOffsetY ?? 0}
                  disabled={!canEdit || saving} onChange={(event) => patchDraft({ imageOffsetY: Number(event.target.value) })} />
              </label>
              <label className={styles.flagStudioSlider}>
                <span>Şəklin ölçüsü <output>{draft.imageScale ?? 100}%</output></span>
                <input type="range" min="100" max="220" step="1" value={draft.imageScale ?? 100}
                  disabled={!canEdit || saving} onChange={(event) => patchDraft({ imageScale: Number(event.target.value) })} />
              </label>
              <button type="button" className={styles.flagStudioResetBtn}
                disabled={!canEdit || saving} onClick={() => patchDraft({ imageOffsetX: 0, imageOffsetY: 0, imageScale: 100 })}>
                <RotateCcw size={14} /> Mövqeyi sıfırla
              </button>
              <button type="button" className={styles.allianceFlagRemoveImageBtn}
                disabled={!canEdit || saving || uploadingFlagImage} onClick={() => void removeImage()}>
                <Trash2 size={15} /> Şəkli sil
              </button>
            </>
          ) : (
            <p className={styles.allianceFlagPhotoHint}>Yüklədiyin şəkli bayrağın üzərində istədiyin yerə yerləşdirə biləcəksən.</p>
          )}
        </div>
      )}

      {tab === 'finish' && (
        <div className={styles.flagStudioControlPanel}>
          <div className={styles.flagStudioSectionTitle}><span>Bayrağın çərçivəsi</span><small>METAL ÜSLUB</small></div>
          <div className={styles.flagStudioFrameGrid}>
            {FRAMES.map((frame) => (
              <button key={frame.id} type="button" disabled={!canEdit || saving}
                className={`${styles.flagStudioFrameChoice} ${(draft.imageFrame ?? 'gold') === frame.id ? styles.flagStudioFrameChoiceActive : ''}`}
                aria-pressed={(draft.imageFrame ?? 'gold') === frame.id}
                onClick={() => patchDraft({ imageFrame: frame.id })}>
                <span className={styles.flagStudioFrameSample} data-frame={frame.id}><i /></span>
                <span>{frame.label}</span>
              </button>
            ))}
          </div>
          <div className={styles.flagStudioSectionTitle}><span>Bayraq forması</span><small>SİLUET</small></div>
          <div className={styles.flagStudioShapeGrid}>
            {([{id:'rect',label:'Klassik'},{id:'swallowtail',label:'Quyruqlu'},{id:'banner',label:'Banner'},{id:'shield',label:'Qalxan'}] as const).map((shape) => (
              <button key={shape.id} type="button" disabled={!canEdit || saving}
                className={`${styles.flagStudioShapeChoice} ${(draft.shape ?? 'rect') === shape.id ? styles.flagStudioShapeChoiceActive : ''}`}
                aria-pressed={(draft.shape ?? 'rect') === shape.id} onClick={() => patchDraft({ shape: shape.id })}>
                <span className={styles.flagStudioShapeSample} data-shape={shape.id} />
                <span>{shape.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'color' && (
        <div className={styles.flagStudioControlPanel}>
          <div className={styles.flagStudioSectionTitle}><span>Şəkilə rəng tonu ver</span><small>TONLAMA</small></div>
          <div className={styles.flagStudioTintGrid}>
            {TINTS.map((tint) => (
              <button key={tint.id} type="button" disabled={!canEdit || saving}
                className={`${styles.flagStudioTintChoice} ${(draft.imageTint ?? 'none') === tint.id ? styles.flagStudioTintChoiceActive : ''}`}
                aria-pressed={(draft.imageTint ?? 'none') === tint.id}
                onClick={() => patchDraft({ imageTint: tint.id })}>
                <span style={{ background: tint.color }} />
                <small>{tint.label}</small>
              </button>
            ))}
          </div>
          <div className={styles.flagStudioSectionTitle}><span>Bayrağın fon rəngi</span><small>{draft.backgroundColor}</small></div>
          <div className={styles.flagStudioColorPicker}>
            <input type="color" value={draft.backgroundColor} disabled={!canEdit || saving}
              onChange={(event) => patchDraft({ backgroundColor: event.target.value })} aria-label="Bayrağın fon rəngi" />
            <span>Şəklin şəffaf hissələrində görünən fon</span>
          </div>
          <div className={styles.flagStudioSectionTitle}><span>Üçüncü rəng</span><small>{draft.thirdColor || '#f8fafc'}</small></div>
          <div className={styles.flagStudioColorPicker}>
            <input type="color" value={draft.thirdColor || '#f8fafc'} disabled={!canEdit || saving}
              onChange={(event) => patchDraft({ thirdColor: event.target.value })} aria-label="Bayrağın üçüncü rəngi" />
            <span>Üçrəngli naxışlarda istifadə olunur</span>
          </div>
          <div className={styles.flagStudioSectionTitle}><span>Vurğu rəngi</span><small>{draft.accentColor}</small></div>
          <div className={styles.flagStudioColorPicker}>
            <input type="color" value={draft.accentColor} disabled={!canEdit || saving}
              onChange={(event) => patchDraft({ accentColor: event.target.value })} aria-label="Vurğu rəngi" />
            <span>Haşiyə və simvol rəngi</span>
          </div>
        </div>
      )}

      {error && <p className={styles.flagStudioError} role="alert">{error}</p>}
      {canEdit && (
        <button type="button" className={styles.allianceFlagSaveBtn}
          disabled={saving || uploadingFlagImage} onClick={() => void handleSave()}>
          {saving ? <><LoaderCircle size={17} className={styles.flagStudioSpinner} /> Saxlanılır…</> :
            saved ? <><Check size={17} /> Bayraq yadda saxlanılıb</> : <><Sparkles size={17} /> Bayrağı yadda saxla</>}
        </button>
      )}
      <ProfilePhotoEditorModal open={flagPhotoFile !== null} kind="flag" file={flagPhotoFile}
        onClose={() => setFlagPhotoFile(null)} onConfirm={uploadFlagPhoto} />
    </section>
  );
}
