"use client";

import { MembershipInbox } from '@/app/components/alliance/MembershipActions';
import NextImage from 'next/image';
import React, { useState } from 'react';
import { Pencil } from 'lucide-react';
import { useAllianceBrain } from './AllianceBrainContext';
import { AllianceCombinedRankButton, useServerLeaderboards } from './AllianceRankTables';
import AllianceMapSheet from './AllianceMapSheet';
import AllianceIconPicker from './AllianceIconPicker';
import styles from './alliance.module.css';

interface AllianceMapSidebarProps {
  onOpenAllianceLocation: (allianceId: string) => void;
}

export default function AllianceMapSidebar({ onOpenAllianceLocation }: AllianceMapSidebarProps) {
  const { activeAlliance, hubVisuals, handleRenameAlliance, players } = useAllianceBrain();
  const board = useServerLeaderboards();
  const { xpAlliances } = board;
  const allianceXpRank = activeAlliance ? xpAlliances.find((row) => row.id === activeAlliance.id)?.rank : undefined;
  const [membersOpen, setMembersOpen] = useState(false);
  const allianceMembers = activeAlliance?.members?.map((memberId) => players.find((player) => player.odId === memberId) ?? {
    odId: memberId,
    displayName: `Oyunçu ${memberId.slice(0, 6)}`,
    avatarUrl: undefined,
  }) ?? [];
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
                  <button type="button" className={styles.allianceHubMembersButton} onClick={() => setMembersOpen(true)} aria-label="İttifaq üzvlərini göstər"><b>ÜZVLƏR</b><strong>{Math.min(50, activeAlliance.members?.length ?? 0)}/50</strong></button>
                  <span><b>REYTİNQ</b><strong>{allianceXpRank ? `#${allianceXpRank}` : '—'}</strong></span>
                  <span><b>QALA</b><strong>Səviyyə {Math.max(1, Number(activeAlliance.fortressLevel) || 1)}</strong></span>
                </div>
              </div>
              <div className={styles.allianceHubNameColumn}>
                <div className={styles.allianceMapSidebarTitleRow}>
                  <h1 className={styles.allianceMapSidebarTitle}><span className={styles.allianceHubFieldLabel}>İttifaq adı</span><span className={styles.allianceHubFieldValue}>{hubVisuals.allianceName}</span></h1>
                  <button
                    type="button"
                    className={styles.allianceRenameBtn}
                    onClick={openRename}
                    aria-label="İttifaq adını dəyiş"
                    title="İttifaq adını dəyiş"
                  >
                    <Pencil size={11} />
                  </button>
                </div>
                <button
                  type="button"
                  className={styles.allianceMapSidebarMeta}
                  onClick={() => onOpenAllianceLocation(activeAlliance.id)}
                  title={`${activeAlliance.region} — xəritədə ittifaq qalasını göstər`}
                  aria-label={`${activeAlliance.region} lokasiyasını xəritədə aç`}
                  style={{ display: 'block', marginTop: 0, padding: 0, border: 0, background: 'transparent', textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit' }}
                >
                  <span className={styles.allianceHubFieldLabel}>Şəhər</span><span className={styles.allianceHubFieldValue}>{activeAlliance.region}</span>
                </button>
              </div>
            </div>
          ) : (
            <p className={styles.allianceMapSidebarMeta}>İttifaq seçilməyib</p>
          )}
          <MembershipInbox />
        </div>
      </div>

      <div className={styles.mapRoundBtnRow}>
        <AllianceCombinedRankButton board={board} onLocate={onOpenAllianceLocation} />
      </div>

      <AllianceMapSheet
        open={membersOpen}
        onClose={() => setMembersOpen(false)}
        title={`İttifaq üzvləri · ${allianceMembers.length}/50`}
      >
        <div className={styles.allianceHubMembersList}>
          {allianceMembers.length ? allianceMembers.map((member) => (
            <div className={styles.allianceHubMemberRow} key={member.odId}>
              <span className={styles.allianceHubMemberAvatar}>
                {member.avatarUrl ? <NextImage unoptimized width={40} height={40} src={member.avatarUrl} alt="" /> : member.displayName.trim().slice(0, 1).toUpperCase()}
              </span>
              <span className={styles.allianceHubMemberName}>{member.displayName}</span>
              {member.odId === activeAlliance?.leaderId ? <b className={styles.allianceHubMemberRole}>LİDER</b> : null}
            </div>
          )) : <p className={styles.rankTableEmpty}>İttifaqda hələ üzv yoxdur.</p>}
        </div>
      </AllianceMapSheet>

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
