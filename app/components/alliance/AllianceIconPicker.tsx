"use client";

import { useState } from 'react';
import { Check, ChevronDown, ChevronRight, FolderOpen, Shield, Sparkles } from 'lucide-react';
import { useAllianceBrain } from './AllianceBrainContext';
import AllianceMapSheet from './AllianceMapSheet';
import type { AllianceIconId } from './types';
import styles from './alliance.module.css';

const VIKING_ICONS: { id: AllianceIconId; label: string; src: string }[] = [
  { id: 'viking-01', label: 'Kölgə döyüşçüsü', src: '/alliance-icons/viking/viking-01.svg' },
  { id: 'viking-02', label: 'Alov berserki', src: '/alliance-icons/viking/viking-02.svg' },
  { id: 'viking-03', label: 'Qızıl qoruyucu', src: '/alliance-icons/viking/viking-03.svg' },
  { id: 'viking-04', label: 'Şimal mühafizəçisi', src: '/alliance-icons/viking/viking-04.svg' },
  { id: 'viking-05', label: 'Buz hökmdarı', src: '/alliance-icons/viking/viking-05.svg' },
  { id: 'viking-06', label: 'Dəmir cəngavər', src: '/alliance-icons/viking/viking-06.svg' },
  { id: 'viking-07', label: 'Qırmızı basqınçı', src: '/alliance-icons/viking/viking-07.svg' },
  { id: 'viking-08', label: 'Bənövşəyi kölgə', src: '/alliance-icons/viking/viking-08.svg' },
  { id: 'viking-09', label: 'Buz baltası', src: '/alliance-icons/viking/viking-09.svg' },
  { id: 'viking-10', label: 'Zümrüd döyüşçüsü', src: '/alliance-icons/viking/viking-10.svg' },
];

export default function AllianceIconPicker() {
  const { activeAlliance, userId, myProfile, handleUpdateAllianceIcon } = useAllianceBrain();
  const [open, setOpen] = useState(false);
  const [vikingOpen, setVikingOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const currentId = activeAlliance?.iconId ?? 'viking-01';
  const current = VIKING_ICONS.find((item) => item.id === currentId) ?? VIKING_ICONS[0];
  const canEdit = Boolean(activeAlliance && (
    activeAlliance.leaderId === userId || myProfile?.isLeader === true
  ));

  async function chooseIcon(iconId: AllianceIconId) {
    if (!canEdit || saving || !activeAlliance) return;
    setSaving(true);
    setError('');
    try {
      await handleUpdateAllianceIcon(iconId);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'İkon yadda saxlanmadı.');
    } finally {
      setSaving(false);
    }
  }

  if (!activeAlliance) return null;

  return (
    <>
      <button
        type="button"
        className={styles.allianceIconHeadBtn}
        onClick={() => { setError(''); setVikingOpen(false); setOpen(true); }}
        disabled={!canEdit}
        aria-label={canEdit ? 'İttifaq ikonunu seç' : 'İttifaq ikonu'}
        title={canEdit ? 'İttifaq ikonunu dəyiş' : 'İttifaq ikonu'}
      >
        <span className={styles.allianceIconHeadImage}>
          <img src={current.src} alt="" />
          <span className={styles.allianceIconHeadGlow} />
        </span>
        <span className={styles.allianceIconHeadLabel}>İttifaq ikonu</span>
      </button>

      <AllianceMapSheet open={open} onClose={() => setOpen(false)} title="İttifaq ikonu" wide>
        <div className={styles.allianceIconPicker}>
          <p className={styles.allianceIconPickerIntro}>
            İttifaqınızın profil şəklini seçin. Seçilən ikon xəritədə və ittifaq məlumatlarında görünəcək.
          </p>
          <button
            type="button"
            className={styles.allianceIconFolder}
            onClick={() => setVikingOpen((value) => !value)}
            aria-expanded={vikingOpen}
          >
            <span className={styles.allianceIconFolderLead}>
              <FolderOpen size={20} />
              <span><strong>Viking</strong><small>10 döyüşçü ikonu</small></span>
            </span>
            {vikingOpen ? <ChevronDown size={19} /> : <ChevronRight size={19} />}
          </button>

          {vikingOpen ? (
            <div className={styles.allianceIconGrid}>
              {VIKING_ICONS.map((item) => {
                const selected = currentId === item.id;
                return (
                  <button
                    type="button"
                    key={item.id}
                    className={`${styles.allianceIconOption} ${selected ? styles.allianceIconOptionSelected : ''}`}
                    onClick={() => void chooseIcon(item.id)}
                    disabled={!canEdit || saving}
                    aria-pressed={selected}
                    aria-label={`${item.label}${selected ? ', seçilib' : ''}`}
                  >
                    <span className={styles.allianceIconOptionImage}>
                      <img src={item.src} alt="" loading="lazy" />
                      {selected ? <span className={styles.allianceIconSelectedMark}><Check size={16} /></span> : null}
                    </span>
                    <span className={styles.allianceIconOptionName}>{item.label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className={styles.allianceIconFolderHint}>
              <Sparkles size={18} /> Şəkilləri görmək üçün Viking qovluğunu açın.
            </div>
          )}

          {saving ? <p className={styles.allianceIconStatus}>İkon yadda saxlanılır…</p> : null}
          {error ? <p className={styles.allianceIconError} role="alert">{error}</p> : null}
          {!canEdit ? <p className={styles.allianceIconStatus}>İkonu yalnız ittifaq lideri dəyişə bilər.</p> : null}
        </div>
      </AllianceMapSheet>
    </>
  );
}
