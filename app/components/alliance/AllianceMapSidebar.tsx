"use client";

import React, { useState } from 'react';
import { Pencil } from 'lucide-react';
import { useAllianceBrain } from './AllianceBrainContext';
import { AllianceCombinedRankButton, useServerLeaderboards } from './AllianceRankTables';
import AllianceMapSheet from './AllianceMapSheet';
import AllianceIconPicker from './AllianceIconPicker';
import styles from './alliance.module.css';

export default function AllianceMapSidebar() {
  const { activeAlliance, hubVisuals, handleRenameAlliance } = useAllianceBrain();
  const { xpAlliances } = useServerLeaderboards();
  const allianceXpRank = activeAlliance ? xpAlliances.find((row) => row.id === activeAlliance.id)?.rank : undefined;
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState('');

  function openRename() {
    setRenameValue(activeAlliance?.name ?? '');
    setRenameError('');
    setRenameOpen(true);
  }

  async function submitRename(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (renameBusy) return;
    setRenameBusy(true);
    setRenameError('');
    try {
      await handleRenameAlliance(renameValue);
      setRenameOpen(false);
    } catch (error) {
      setRenameError(error instanceof Error ? error.message : 'Ad dəyişmədi.');
    } finally {
      setRenameBusy(false);
    }
  }

  return (
    <aside className={styles.allianceMapSidebar}>
      <div className={styles.allianceMapSidebarHead}>
        <div className={styles.allianceMapSidebarTitleBlock}>
          {activeAlliance ? (
            <div className={styles.allianceHubIdentity}>
              <div className={styles.allianceHubEmblemColumn}>
                <AllianceIconPicker />
                <div className={styles.allianceHubStats} aria-label="İttifaq məlumatları">
                  <span><b>ÜZVLƏR</b><strong>{Math.min(50, activeAlliance.members?.length ?? 0)}/50</strong></span>
                  <span><b>REYTİNQ</b><strong>{allianceXpRank ? `#${allianceXpRank}` : '—'}</strong></span>
                  <span><b>QALA</b><strong>Səviyyə {Math.max(1, Number(activeAlliance.fortressLevel) || 1)}</strong></span>
                </div>
              </div>
              <div className={styles.allianceHubNameColumn}>
                <div className={styles.allianceMapSidebarTitleRow}>
                  <h1 className={styles.allianceMapSidebarTitle}>{hubVisuals.allianceName}</h1>
                  <button
                    type="button"
                    className={styles.allianceRenameBtn}
                    onClick={openRename}
                    aria-label="İttifaq adını dəyiş"
                    title="İttifaq adını dəyiş"
                  >
                    <Pencil size={14} />
                  </button>
                </div>
                <p className={styles.allianceMapSidebarMeta}>{activeAlliance.region}</p>
              </div>
            </div>
          ) : (
            <p className={styles.allianceMapSidebarMeta}>İttifaq seçilməyib</p>
          )}
        </div>
      </div>

      <div className={styles.mapRoundBtnRow}>
        <AllianceCombinedRankButton />
      </div>

      <AllianceMapSheet
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title="İttifaq adı"
      >
        <form className={styles.allianceRenameForm} onSubmit={(event) => void submitRename(event)}>
          <input
            className={styles.allianceRenameInput}
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
            maxLength={32}
            minLength={2}
            required
            autoComplete="off"
            aria-label="Yeni ittifaq adı"
          />
          <p className={styles.allianceRenameHint}>
            İttifaqın mövcud xalları və üzvləri saxlanılır.
          </p>
          {renameError ? <p className={styles.battleJoinWarn}>{renameError}</p> : null}
          <button type="submit" className={styles.battleAttackBtn} disabled={renameBusy}>
            {renameBusy ? 'Saxlanılır…' : 'Yadda saxla'}
          </button>
        </form>
      </AllianceMapSheet>
    </aside>
  );
}
