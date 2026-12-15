"use client";

import type { AllianceIconId } from './types';
import styles from './alliance.module.css';

export default function AllianceIconAvatar({
  iconId,
  size = 44,
}: {
  iconId?: AllianceIconId;
  size?: number;
}) {
  const selected = iconId ?? 'viking-01';
  return (
    <span className={styles.allianceIconAvatar} style={{ width: size, height: size }} aria-hidden="true">
      <img src={`/alliance-icons/viking/IMG-20261215-WA00${29 + Number(selected.slice(-2))}.jpg`} alt="" draggable={false} />
    </span>
  );
}
