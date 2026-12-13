"use client";

import React, { useEffect, useRef, useState } from 'react';
import {
  Check, Crown, ImagePlus, LoaderCircle, Palette, Shapes, Shield,
  Sparkles, Trash2, UploadCloud, WandSparkles,
} from 'lucide-react';
import ProfilePhotoEditorModal from '@/app/components/profile/ProfilePhotoEditorModal';
import { uploadAllianceFlagImage } from '@/app/lib/allianceFlagMediaService';
import { useAllianceBrain } from './AllianceBrainContext';
import { AllianceFlagConfig } from './types';
import AllianceFlagPreview from './AllianceFlagPreview';
import AllianceFlagWaverPreview from './AllianceFlagWaverPreview';
import AllianceFlagEmblem from './AllianceFlagEmblem';
import {
  FLAG_ACCENT_PRESETS, FLAG_BG_PRESETS, FLAG_EMBLEM_PRESETS,
  FLAG_PATTERN_OPTIONS, FLAG_SHAPE_OPTIONS, FLAG_THIRD_PRESETS,
} from './allianceFlagConfig';
import styles from './alliance.module.css';

type FlagTab = 'style' | 'color' | 'emblem' | 'photo';

const TABS: { id: FlagTab; label: string; icon: React.ReactNode }[] = [
  { id: 'style', label: 'Dizayn', icon: <Shapes size={16} /> },
  { id: 'color', label: 'Rənglər', icon: <Palette size={16} /> },
  { id: 'emblem', label: 'Simvol', icon: <Shield size={16} /> },
  { id: 'photo', label: 'Şəkil', icon: <ImagePlus size={16} /> },
];

export default function AllianceFlagEditor() {
  const { activeAlliance, hubVisuals, handleUpdateAllianceFlag } = useAllianceBrain();
  const [draft, setDraft] = useState<AllianceFlagConfig>(hubVisuals.allianceFlag);
  const [tab, setTab] = useState<FlagTab>('style');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [flagPhotoFile, setFlagPhotoFile] = useState<File | null>(null);
  const [uploadingFlagImage, setUploadingFlagImage] = useState(false);
  const [error, setError] = useState('');
  const flagInputRef = useRef<HTMLInputElement>(null);
  const canEdit = hubVisuals.canEditAllianceFlag;

  useEffect(() => {
    setDraft(hubVisuals.allianceFlag);
  }, [hubVisuals.allianceFlag]);

  const patchDraft = (patch: Partial<AllianceFlagConfig>, clearImage = false) => {
    setDraft((prev) => {
      const next = { ...prev, ...patch };
      if (clearImage) {
        delete next.imageUrl;
        delete next.imageUpdatedAt;
      }
      return next;
    });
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
      setError('Yalnız PNG formatında bayraq şəkli seçə bilərsiniz.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('PNG şəkli 8 MB-dan kiçik olmalıdır.');
      return;
    }
    setError('');
    setFlagPhotoFile(file);
  };

  const uploadFlagPhoto = async (file: File) => {
    if (!activeAlliance || !canEdit || uploadingFlagImage) return;
    const previousDraft = draft;
    const previewUrl = URL.createObjectURL(file);
    setDraft({ ...previousDraft, imageUrl: previewUrl, imageUpdatedAt: Date.now() });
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
      };
      await handleUpdateAllianceFlag(persisted);
      setDraft(persisted);
      setSaved(true);
    } catch (err) {
      setDraft(previousDraft);
      setError(err instanceof Error ? err.message : 'Şəkil yüklənmədi. Yenidən cəhd edin.');
    } finally {
      URL.revokeObjectURL(previewUrl);
      setUploadingFlagImage(false);
      setSaving(false);
    }
  };

  const handleRemoveFlagImage = async () => {
    if (!canEdit || saving) return;
    const nextFlag = { ...draft };
    delete nextFlag.imageUrl;
    delete nextFlag.imageUpdatedAt;
    setSaving(true);
    setError('');
    try {
      await handleUpdateAllianceFlag(nextFlag);
      setDraft(nextFlag);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bayraq şəkli silinmədi.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className={styles.allianceFlagEditorSheet} aria-label="İttifaq bayrağı redaktoru">
      <header className={styles.flagStudioHeader}>
        <div>
          <span className={styles.flagStudioEyebrow}><Sparkles size={13} /> FLAG STUDIO</span>
          <h3>Öz bayrağını yarat</h3>
          <p>İttifaqının ruhunu əks etdirən unikal bayraq hazırla.</p>
        </div>
        <span className={styles.flagStudioCrest}><WandSparkles size={21} /></span>
      </header>

      <div className={styles.flagStudioStage}>
        <div className={styles.flagStudioStageGlow} />
        <div className={styles.flagStudioStageTop}>
          <span><span className={styles.flagStudioLiveDot} /> CANLI ÖNİZLƏMƏ</span>
          <span>{activeAlliance?.name || 'İttifaq bayrağı'}</span>
        </div>
        <div className={styles.allianceFlagEditorPreviewRow}>
          <AllianceFlagWaverPreview flag={draft} />
        </div>
        <div className={styles.flagStudioStageBottom}>
          <span><Sparkles size={12} /> Hər dəyişiklik dərhal görünür</span>
          {saved && <span className={styles.flagStudioSaved}><Check size={12} /> Yadda saxlanılıb</span>}
        </div>
      </div>

      {!canEdit && (
        <div className={styles.flagStudioPermission}><Crown size={16} /> Bayrağı yalnız ittifaq lideri dəyişə bilər.</div>
      )}

      <div className={styles.allianceFlagTabs} role="tablist" aria-label="Bayraq alətləri">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`${styles.allianceFlagTab} ${tab === item.id ? styles.allianceFlagTabActive : ''}`}
            onClick={() => setTab(item.id)}
          >
            {item.icon}<span>{item.label}</span>
          </button>
        ))}
      </div>

      {tab === 'style' && (
        <>
          <div className={styles.allianceFlagToolGroup}>
            <div className={styles.flagStudioSectionTitle}><span>Bayraq forması</span><small>GÖRÜNÜŞ</small></div>
            <div className={styles.allianceFlagShapes}>
              {FLAG_SHAPE_OPTIONS.map((option, index) => (
                <button key={option.id} type="button"
                  className={`${styles.allianceFlagPatternBtn} ${draft.shape === option.id ? styles.allianceFlagPatternBtnActive : ''}`}
                  disabled={!canEdit || saving}
                  aria-pressed={draft.shape === option.id}
                  onClick={() => patchDraft({ shape: option.id }, Boolean(draft.imageUrl))}>
                  <span className={styles.flagShapeGlyph}>{['▰', '⚑', '▱', '⬟'][index]}</span>{option.label}
                </button>
              ))}
            </div>
          </div>
          <div className={styles.allianceFlagToolGroup}>
            <div className={styles.flagStudioSectionTitle}><span>Naxış kolleksiyası</span><small>{FLAG_PATTERN_OPTIONS.length} DİZAYN</small></div>
            <div className={styles.allianceFlagPatternGrid}>
              {FLAG_PATTERN_OPTIONS.map((option) => (
                <button key={option.id} type="button"
                  className={`${styles.allianceFlagPatternCard} ${draft.pattern === option.id && !draft.imageUrl ? styles.allianceFlagPatternCardActive : ''}`}
                  disabled={!canEdit || saving} aria-pressed={draft.pattern === option.id && !draft.imageUrl}
                  onClick={() => patchDraft({ pattern: option.id }, true)} title={option.label}>
                  <AllianceFlagPreview flag={{ ...draft, pattern: option.id, imageUrl: undefined, shape: 'rect' }} size="sm" />
                  <span>{option.label}</span>
                </button>
              ))}
            </div>
          </div>
        </>
      )}

      {tab === 'color' && (
        <>
          {([
            ['Əsas rəng', 'backgroundColor', FLAG_BG_PRESETS],
            ['Vurğu rəngi', 'accentColor', FLAG_ACCENT_PRESETS],
            ['Əlavə rəng', 'thirdColor', FLAG_THIRD_PRESETS],
          ] as const).map(([label, key, colors]) => (
            <div className={styles.allianceFlagToolGroup} key={key}>
              <div className={styles.flagStudioSectionTitle}><span>{label}</span><small>{draft[key]}</small></div>
              <div className={styles.allianceFlagSwatches}>
                {colors.map((color) => (
                  <button key={color} type="button"
                    className={`${styles.allianceFlagSwatch} ${draft[key] === color ? styles.allianceFlagSwatchActive : ''}`}
                    style={{ backgroundColor: color }} disabled={!canEdit || saving}
                    onClick={() => patchDraft({ [key]: color })} aria-label={`${label}: ${color}`}
                    aria-pressed={draft[key] === color} />
                ))}
                <label className={styles.flagCustomColor} title="İstənilən rəngi seç">
                  <input type="color" value={draft[key]} disabled={!canEdit || saving}
                    onChange={(event) => patchDraft({ [key]: event.target.value })} />
                  <span>+</span>
                </label>
              </div>
            </div>
          ))}
        </>
      )}

      {tab === 'emblem' && (
        <div className={styles.allianceFlagToolGroup}>
          <div className={styles.flagStudioSectionTitle}><span>İttifaq simvolu</span><small>{FLAG_EMBLEM_PRESETS.length} SİMVOL</small></div>
          <div className={styles.allianceFlagEmblems}>
            {FLAG_EMBLEM_PRESETS.map((emblem) => (
              <button key={emblem} type="button"
                className={`${styles.allianceFlagEmblemBtn} ${draft.emblem === emblem ? styles.allianceFlagEmblemBtnActive : ''}`}
                disabled={!canEdit || saving} onClick={() => patchDraft({ emblem }, Boolean(draft.imageUrl))}
                aria-label={`Simvol ${emblem}`} aria-pressed={draft.emblem === emblem}>
                <AllianceFlagEmblem emblem={emblem} size={28} animated />
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'photo' && (
        <div className={styles.allianceFlagToolGroup}>
          <div className={styles.flagStudioSectionTitle}><span>Şəxsi bayraq şəkli</span><small>ÖZ DİZAYNIN</small></div>
          <p className={styles.allianceFlagPhotoHint}>Şəffaf fonlu PNG şəkli seç və ittifaq bayrağına yerləşdir. Şəkil bütün üzvlər üçün paylaşılacaq.</p>
          <button type="button" className={styles.allianceFlagImageDrop}
            disabled={!canEdit || uploadingFlagImage || saving} onClick={() => flagInputRef.current?.click()}>
            {draft.imageUrl ? <img src={draft.imageUrl} alt="Bayrağın hazırkı şəkli" className={styles.allianceFlagImageDropImg} /> :
              <span className={styles.flagUploadIcon}><UploadCloud size={27} /></span>}
            <strong>{uploadingFlagImage ? 'Şəkil yüklənir…' : draft.imageUrl ? 'Başqa şəkil seç' : 'Qalereyadan şəkil seç'}</strong>
            <span className={styles.allianceFlagImageDropLabel}>Yalnız PNG · maksimum 8 MB · şəffaf fon dəstəklənir</span>
          </button>
          <input ref={flagInputRef} type="file" accept="image/png,.png" hidden onChange={handleFlagFile} />
          {draft.imageUrl && canEdit && (
            <button type="button" className={styles.allianceFlagRemoveImageBtn}
              disabled={uploadingFlagImage || saving} onClick={() => void handleRemoveFlagImage()}>
              <Trash2 size={15} /> Şəkli sil və dizayna qayıt
            </button>
          )}
        </div>
      )}

      {error && <p className={styles.flagStudioError} role="alert">{error}</p>}
      {canEdit && tab !== 'photo' && (
        <button type="button" className={styles.allianceFlagSaveBtn}
          disabled={saving || uploadingFlagImage} onClick={() => void handleSave()}>
          {saving ? <><LoaderCircle size={17} className={styles.flagStudioSpinner} /> Saxlanılır…</> :
            saved ? <><Check size={17} /> Bayraq paylaşıldı</> : <><Sparkles size={17} /> Bayrağı yadda saxla</>}
        </button>
      )}
      <ProfilePhotoEditorModal open={flagPhotoFile !== null} kind="flag" file={flagPhotoFile}
        onClose={() => setFlagPhotoFile(null)} onConfirm={uploadFlagPhoto} />
    </section>
  );
}
