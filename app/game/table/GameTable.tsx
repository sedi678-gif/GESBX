"use client";

import { useBrowserReady } from '@/app/lib/useBrowserReady';
import { createPortal } from 'react-dom';
import ArenaScreen from '../arena/ArenaScreen';
import type { GameTableProps } from './types';
import styles from './gameTable.module.css';

export default function GameTable({ open, onClose, matchId, playerId, allianceId, voiceOwnerPlayerId, viewerName }: GameTableProps) {
  const mounted = useBrowserReady();


  if (!open || !mounted) return null;

  return createPortal(
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="Döyüş masası">
      <div className={styles.panel}>
        <ArenaScreen onClose={onClose} matchId={matchId} playerId={playerId} allianceId={allianceId} voiceOwnerPlayerId={voiceOwnerPlayerId} viewerName={viewerName} />
      </div>
    </div>,
    document.body
  );
}
