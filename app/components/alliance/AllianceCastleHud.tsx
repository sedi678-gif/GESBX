"use client";

import React from 'react';
import { AllianceData, PlayerProfile } from './types';
import styles from './alliance.module.css';

interface AllianceCastleHudProps {
  alliances: AllianceData[];
  players: PlayerProfile[];
  currentUserId: string;
  currentUserName: string;
  activeAlliance: AllianceData | null;
  onAdReward?: () => void;
}

const AllianceCastleHud: React.FC<AllianceCastleHudProps> = () => {
  return (
    <div className={styles.castleHudLayer}>
      <div className={styles.castleHudLeft}>
        <h1 className={styles.castleBrandTitle}>GESBX</h1>
      </div>
    </div>
  );
}

export default AllianceCastleHud;
