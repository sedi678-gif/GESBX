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
      <svg viewBox="0 0 64 64">
        <use href={`/alliance-icons/viking/sprite.svg#${selected}`} />
      </svg>
    </span>
  );
}
