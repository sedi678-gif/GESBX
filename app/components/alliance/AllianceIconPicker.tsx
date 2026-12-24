"use client";

import NextImage from 'next/image';
import { useState } from 'react';
import { Check, ChevronLeft, X, Sparkles, Shield, Crown, Landmark, Swords } from 'lucide-react';
import { useAllianceBrain } from './AllianceBrainContext';
import AllianceMapSheet from './AllianceMapSheet';
import type { AllianceIconId } from './types';
import { ALLIANCE_ICON_GROUPS, getAllianceIconSrc } from './iconCatalog';
import styles from './alliance.module.css';

const themeMeta: Record<string, { subtitle: string; className: string; Icon: typeof Shield }> = {
  viking: { subtitle: 'Şimal döyüşçüləri', className: 'viking', Icon: Swords },
  misir: { subtitle: 'Fironlar və qədim Misir', className: 'misir', Icon: Crown },
  yunan: { subtitle: 'Qədim Yunan qəhrəmanları', className: 'yunan', Icon: Landmark },
  sparta: { subtitle: 'Sparta qalxanları və döyüşçüləri', className: 'sparta', Icon: Shield },
  doyuscu: { subtitle: 'Əfsanəvi döyüşçü nişanları', className: 'doyuscu', Icon: Swords },
};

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
      setOpenGroup(null);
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
          <NextImage unoptimized width={128} height={128} src={getAllianceIconSrc(currentId)} alt="" draggable={false} />
          <span className={styles.allianceIconHeadGlow} />
        </span>
      </button>

      <AllianceMapSheet open={open} onClose={() => { setOpen(false); setOpenGroup(null); }} title="İttifaqın döyüş nişanı" wide>
        <div className={styles.allianceIconPicker}>
          <div className={styles.allianceIconPickerTop}>
            <div className={styles.allianceIconCurrent}>
              <span className={styles.allianceIconCurrentImage}>
                <NextImage unoptimized width={128} height={128} src={getAllianceIconSrc(currentId)} alt="" />
              </span>
              <span><strong>Hazırkı ikon</strong><small>Seçilmiş nişan</small></span>
            </div>
            <button type="button" className={styles.allianceIconBackBtn} onClick={() => openGroup ? setOpenGroup(null) : setOpen(false)}>
              {openGroup ? <><ChevronLeft size={16} /> Bölmələr</> : <><X size={16} /> Bağla</>}
            </button>
          </div>

          {!openGroup ? (
            <>
              <p className={styles.allianceIconPickerIntro}>Öz döyüş üslubunu seç. Hər mövzunun içində ona uyğun 10 unikal ittifaq nişanı var.</p>
              <div className={styles.allianceThemeGrid}>
                {ALLIANCE_ICON_GROUPS.map((group) => {
                  const meta = themeMeta[group.id] ?? themeMeta.viking;
                  const ThemeIcon = meta.Icon;
                  return (
                    <button
                      type="button"
                      key={group.id}
                      className={`${styles.allianceThemeCard} ${styles[`allianceTheme_${meta.className}`]}`}
                      onClick={() => setOpenGroup(group.id)}
                    >
                      <span className={styles.allianceThemeArtwork}>
                        <NextImage unoptimized width={128} height={128} src={getAllianceIconSrc(group.icons[0].id)} alt="" />
                        <span className={styles.allianceThemeEmblem}><ThemeIcon size={19} /></span>
                      </span>
                      <span className={styles.allianceThemeText}>
                        <strong>{group.label}</strong>
                        <small>{meta.subtitle}</small>
                        <em>{group.icons.length} nişan <span>›</span></em>
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              {ALLIANCE_ICON_GROUPS.filter((group) => group.id === openGroup).map((group) => (
                <div key={group.id} className={styles.allianceThemeDetail}>
                  <div className={styles.allianceThemeDetailTitle}>
                    <strong>{group.label} nişanları</strong>
                    <small>Seçmək üçün istədiyin şəkilə toxun</small>
                  </div>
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
                            <NextImage unoptimized width={128} height={128} src={getAllianceIconSrc(item.id)} alt="" draggable={false} />
                            {selected ? <span className={styles.allianceIconSelectedMark}><Check size={16} /></span> : null}
                          </span>
                          <span className={styles.allianceIconOptionName}>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </>
          )}
          {saving ? <p className={styles.allianceIconStatus}>İkon yadda saxlanılır…</p> : null}
          {error ? <p className={styles.allianceIconError} role="alert">{error}</p> : null}
          {!canEdit ? <p className={styles.allianceIconStatus}>İkonu yalnız ittifaq lideri dəyişə bilər.</p> : null}
          <div className={styles.allianceIconFolderHint}><Sparkles size={18} /> Seçilən nişan ittifaqın xəritədəki və profilindəki ikonunu yeniləyəcək.</div>
        </div>
      </AllianceMapSheet>
    </>
  );
}
