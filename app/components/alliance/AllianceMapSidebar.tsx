"use client";

import React, { useState } from 'react';
import { useAllianceBrain } from './AllianceBrainContext';
import { AllianceCombinedRankButton } from './AllianceRankTables';
import AllianceMapSheet from './AllianceMapSheet';
import AllianceMapRoundBtn from './AllianceMapRoundBtn';
import styles from './alliance.module.css';

export default function AllianceMapSidebar() {
  const { activeAlliance, hubVisuals, fortressHub, handleRenameAlliance } = useAllianceBrain();
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState('');

  function openRename() {
    setRenameValue(activeAlliance?.name ?? '');
    setRenameError('');
    setRenameOpen(true);
  }

  async function submitRename(event: React.FormEvent) {
    event.preventDefault();
    if (renameBusy) return;
    setRenameBusy(true);
    setRenameError('');
    try {
      await handleRenameAlliance(renameValue);
      setRenameOpen(false);
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : 'Ad dəyişmədi');
    } finally {
      setRenameBusy(false);
    }
  }

  return (
    <aside className={styles.allianceMapSidebar}>
      <div className={styles.allianceMapSidebarHead}>
        <div className={styles.allianceMapSidebarTitleBlock}>
          <div className={styles.allianceMapSidebarTitleRow}>
            <h1 className={styles.allianceMapSidebarTitle}>{hubVisuals.allianceName}</h1>
            <AllianceMapSheet open={renameOpen} onClose={() => setRenameOpen(false)} title="İttifaq adı">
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
          <p className={styles.allianceRenameHint}>İttifaqın mövcud xalları və üzvləri saxlanılır.</p>
          {renameError ? <p className={styles.battleJoinWarn}>{renameError}</p> : null}
          <button type="submit" className={styles.battleAttackBtn} disabled={renameBusy}>
            {renameBusy ? 'Saxlanılır…' : 'Yadda saxla'}
          </button>
        </form>
      </AllianceMapSheet>
    </aside>
  );
}
