"use client";

import NextImage from 'next/image';
import type { AllianceIconId } from './types';
import { getAllianceIconSrc } from './iconCatalog';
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
      <NextImage unoptimized width={size} height={size} src={getAllianceIconSrc(selected)} alt="" draggable={false} />
    </span>
  );
}
