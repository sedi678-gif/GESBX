"use client";

import NextImage from 'next/image';
import { normalizeFortressLevel, getFortressHubBgUrl } from '@/app/lib/allianceFortressConfig';
import CastlePreviewMap from './CastlePreviewMap';
import styles from './castlePreviewScene.module.css';

interface CastlePreviewSceneProps {
  level: number;
  allianceId?: string;
  allianceName: string;
  region: string;
  memberCount: number;
  score: number;
}

export default function CastlePreviewScene({
  level,
  allianceId,
  allianceName,
  region,
  memberCount,
  score,
}: CastlePreviewSceneProps) {
  const safeLevel = normalizeFortressLevel(level);

  return (
    <div>
      <section className={styles.scene} aria-label={`${allianceName} qalası, səviyyə ${safeLevel} ön izləməsi`}>
        <NextImage
          unoptimized
          priority
          width={960}
          height={540}
          src={getFortressHubBgUrl(safeLevel)}
          alt=""
          className={styles.background}
          draggable={false}
        />
        <div className={styles.topIdentity}>
          <strong>İttifaq adı — {allianceName}</strong>
          <span>Şəhər — {region}</span>
        </div>
        <div className={styles.levelBadge}>QALA · Lv.{safeLevel}</div>
        <div className={styles.stats}>
          <span><b>ÜZVLƏR</b><strong>{Math.min(50, Math.max(0, memberCount))}/50</strong></span>
          <span><b>REYTİNQ</b><strong>{score > 0 ? score.toLocaleString('az-AZ') : '—'}</strong></span>
          <span><b>QALA</b><strong>Lv.{safeLevel}</strong></span>
        </div>
        <div className={styles.leftActions} aria-hidden="true">
          <span>🏆 <small>Reytinq</small></span>
          <span>🃏 <small>Kartlar</small></span>
        </div>
        <div className={styles.rightActions} aria-hidden="true">
          <span>🗺️ <small>Xəritə</small></span>
          <span>🛡️ <small>Müdafiə</small></span>
          <span>⚡ <small>XP oyunları</small></span>
        </div>
        <div className={styles.chatDock} aria-hidden="true">💬 İttifaq söhbəti</div>
        <div className={styles.previewLabel}>ÖN İZLƏMƏ · ALDIQDAN SONRA GÖRÜNÜŞ</div>
      </section>
      <CastlePreviewMap
        allianceId={allianceId || allianceName}
        allianceName={allianceName}
        region={region}
        level={safeLevel}
      />
    </div>
  );
}
