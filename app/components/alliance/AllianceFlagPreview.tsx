"use client";

import React, { useId } from 'react';
import { AllianceFlagConfig } from './types';
import styles from './allianceFlagPremium.module.css';
import AllianceFlagEmblem from './AllianceFlagEmblem';

interface Props { flag: AllianceFlagConfig; size?: 'sm'|'md'|'lg'|'hub'; wave?: boolean; pole?: boolean; }

export default function AllianceFlagPreview({flag,size='md',wave=false,pole=false}:Props) {
  const uid=useId().replace(/:/g,'');
  const shape=flag.shape||'rect';
  const emblemSize=size==='lg'?92:size==='hub'?48:size==='sm'?24:54;
  return <div className={`${styles.flagMount} ${styles['size_'+size]} ${wave?styles.wave:''}`} data-shape={shape}>
    {pole&&<span className={styles.pole}><i/><b/><em/></span>}
    <div className={styles.flagShadow}/>
    <div className={styles.cloth} data-shape={shape} style={{'--flag-bg':flag.backgroundColor,'--flag-accent':flag.accentColor,'--flag-third':flag.thirdColor||'#f8fafc',filter:wave?`url(#cloth-${uid}) saturate(1.18) contrast(1.08)`:undefined} as React.CSSProperties} data-pattern={flag.pattern}>
      {flag.imageUrl?<img className={styles.uploadedArt} src={flag.imageUrl} alt="" draggable={false}/>:<span className={styles.crest}><i/><b><AllianceFlagEmblem emblem={flag.emblem} size={emblemSize} animated/></b></span>}
      <span className={styles.fabricSheen}/><span className={styles.fabricFold}/><span className={styles.fabricEdge}/>
    </div>
    <svg className={styles.filters} aria-hidden="true"><defs>
      <filter id={`cloth-${uid}`} x="-15%" y="-15%" width="130%" height="130%"><feTurbulence type="fractalNoise" baseFrequency=".018 .055" numOctaves="2" seed="8" result="noise"><animate attributeName="baseFrequency" values=".018 .055;.012 .07;.018 .055" dur="5s" repeatCount="indefinite"/></feTurbulence><feDisplacementMap in="SourceGraphic" in2="noise" scale={wave?7:3}/></filter>
    </defs></svg>
  </div>;
}
