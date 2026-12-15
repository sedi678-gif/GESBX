"use client";

import { useState } from 'react';
import { Check, ChevronDown, ChevronRight, FolderOpen, Sparkles } from 'lucide-react';
import { useAllianceBrain } from './AllianceBrainContext';
import AllianceMapSheet from './AllianceMapSheet';
import type { AllianceIconId } from './types';
import { ALLIANCE_ICON_GROUPS, getAllianceIconSrc } from './iconCatalog';
import styles from './alliance.module.css';

export default function AllianceIconPicker() {
  const { activeAlliance, userId, myProfile, handleUpdateAllianceIcon } = useAllianceBrain();
  const [open, setOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const currentId = activeAlliance?.iconId ?? 'viking-01';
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
        onClick={() => { setError(''); setOpenGroup(null); setOpen(true); }}
        aria-label={canEdit ? 'İttifaq ikonunu seç' : 'İttifaq ikonlarına bax'}
        title={canEdit ? 'İttifaq ikonunu dəyiş' : 'İttifaq ikonu'}
      >
        <span className={styles.allianceIconHeadImage}>
          <img src={getAllianceIconSrc(currentId)} alt="" draggable={false} />
          <span className={styles.allianceIconHeadGlow} />
        </span>
        <span className={styles.allianceIconHeadLabel}>İttifaq ikonu</span>
      </button>

      <AllianceMapSheet open={open} onClose={() => setOpen(false)} title="İttifaq ikonu" wide>
        <div className={styles.allianceIconPicker}>
          <p className={styles.allianceIconPickerIntro}>
            İttifaqınızın profil şəklini seçin. Seçilən ikon xəritədə və ittifaq məlumatlarında görünəcək.
          </p>
          {ALLIANCE_ICON_GROUPS.map((group) => {
            const expanded = openGroup === group.id;
            return (
              <div key={group.id}>
                <button
                  type="button"
                  className={styles.allianceIconFolder}
                  onClick={() => setOpenGroup(expanded ? null : group.id)}
                  aria-expanded={expanded}
                >
                  <span className={styles.allianceIconFolderLead}>
                    <FolderOpen size={20} />
                    <span><strong>{group.label}</strong><small>{group.icons.length} döyüşçü ikonu</small></span>
                  </span>
                  {expanded ? <ChevronDown size={19} /> : <ChevronRight size={19} />}
                </button>
                {expanded ? (
                  <div className={styles.allianceIconGrid}>
                    {group.icons.map((item) => {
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
                            <img src={getAllianceIconSrc(item.id)} alt="" draggable={false} />
                            {selected ? <span className={styles.allianceIconSelectedMark}><Check size={16} /></span> : null}
                          </span>
                          <span className={styles.allianceIconOptionName}>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            );
          })}
          {saving ? <p className={styles.allianceIconStatus}>İkon yadda saxlanılır…</p> : null}
          {error ? <p className={styles.allianceIconError} role="alert">{error}</p> : null}
          {!canEdit ? <p className={styles.allianceIconStatus}>İkonu yalnız ittifaq lideri dəyişə bilər.</p> : null}
          <div className={styles.allianceIconFolderHint}>
            <Sparkles size={18} /> Döyüşçü qovluğuna şəkillər əlavə ediləndə o da burada görünəcək.
          </div>
        </div>
      </AllianceMapSheet>
    </>
  );
}
