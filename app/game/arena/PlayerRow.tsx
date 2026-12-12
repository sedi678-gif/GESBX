"use client";

import PlayerSlot from './PlayerSlot';
import ArenaDuelistCard from './ArenaDuelistCard';
import { padArenaSlots } from './slotLayout';
import type { ArenaSlotPlayer } from './types';
import styles from '../table/gameTable.module.css';

interface PlayerRowProps {
  players: Array<ArenaSlotPlayer | null>;
  label: string;
  currentPlayerId?: string;
  gameMode: '1v1' | '5v5';
  viewerSide?: 'home' | 'away';
}

export default function PlayerRow({ players, label, currentPlayerId, gameMode, viewerSide = 'home' }: PlayerRowProps) {
  if (gameMode === '1v1') {
    const player = players.find((item) => Boolean(item)) ?? null;
    return (
      <section className={styles.duelistRow} aria-label={label}>
        <ArenaDuelistCard
          player={player}
          side={label === 'Öz tərəf' ? 'home' : 'away'}
          current={Boolean(player && currentPlayerId && player.id === currentPlayerId)}
          viewerSide={viewerSide}
        />
      </section>
    );
  }

  const slots = padArenaSlots(players);
  return (
    <section className={styles.row5} aria-label={label}>
      {slots.map((player, index) => (
        <PlayerSlot
          key={`${label}-${index}`}
          player={player}
          index={index}
          current={Boolean(player && currentPlayerId && player.id === currentPlayerId)}
        />
      ))}
    </section>
  );
}
