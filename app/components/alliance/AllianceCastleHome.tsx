"use client";

import NextImage from 'next/image';
import React from 'react';
import { useAllianceBrain } from './AllianceBrainContext';
import { useAllianceHubBgSrc } from './useAllianceHubBg';
import styles from './alliance.module.css';

export default function AllianceCastleHome() {
  const { hubVisuals } = useAllianceBrain();
  const src = useAllianceHubBgSrc();

  return (
    <div
      className={styles.castlePixiWrap}
      style={src ? { backgroundImage: `url('${src}')` } : undefined}
      aria-label={`${hubVisuals.allianceName} qala · Lv.${hubVisuals.fortressLevel}`}
    >
      {src ? (
        <NextImage unoptimized width={960} height={540} loading="eager" src={src} alt="" className={styles.castleStaticImg} draggable={false} />
      ) : null}
    </div>
  );
}
