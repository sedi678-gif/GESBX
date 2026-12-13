"use client";

import React, { useMemo, useState } from 'react';
import { Crown, Medal, Shield, Users, Sparkles, Trophy } from 'lucide-react';
import { useUser } from '@/context/UserContext';
import { useAllianceBrain } from './AllianceBrainContext';
import { useAppStrings } from '@/app/lib/useAppStrings';
import AllianceFlagPreview from './AllianceFlagPreview';
import { normalizeAllianceFlag } from './allianceFlagConfig';
import styles from './alliance.module.css';
import type { XpLeaderboardRow } from '@/app/lib/leaderboard/xpLeaderboardService';
import type { AllianceData, PlayerProfile } from './types';

type RankItem = {
  id: string;
  rank: number;
  name: string;
  score: number;
  subtitle?: string;
  avatarUrl?: string;
  alliance?: AllianceData;
};

function avatarOf(value: unknown): string | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const data = value as Record<string, unknown>;
  const candidate = [data.avatarUrl, data.avatar, data.photoURL, data.photoUrl, data.userAvatar, data.profileImage, data.profilePhoto]
    .find((item) => typeof item === 'string' && /^https?:\\/\\//i.test(item));
  return typeof candidate === 'string' ? candidate : undefined;
}

function PlayerAvatar({ item, size = 'normal' }: { item: RankItem; size?: 'normal' | 'large' }) {
  const initials = item.name.trim().slice(0, 1).toUpperCase() || 'O';
  return (
    <span className={`${styles.rankShowAvatar} ${size === 'large' ? styles.rankShowAvatarLarge : ''}`}>
      {item.avatarUrl ? <img src={item.avatarUrl} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span>{initials}</span>}
    </span>
  );
}

function Podium({ items, allianceMode }: { items: RankItem[]; allianceMode: boolean }) {
  const first = items[0];
  if (!first) return null;
  const second = items[1];
  const third = items[2];
  const renderWinner = (item: RankItem | undefined, place: 1 | 2 | 3) => {
    if (!item) return <div className={`${styles.rankPodiumWinner} ${styles['rankPodiumPlace' + place]}`} />;
    return (
      <div className={`${styles.rankPodiumWinner} ${styles['rankPodiumPlace' + place]}`} key={item.id}>
        <div className={styles.rankPodiumGlow} />
        <div className={styles.rankPodiumIdentity}>
          {allianceMode && item.alliance
            ? <AllianceFlagPreview flag={normalizeAllianceFlag(item.alliance.flag)} size="md" pole={false} />
            : <PlayerAvatar item={item} size="large" />}
        </div>
        <strong className={styles.rankPodiumName}>{item.name}</strong>
        <span className={styles.rankPodiumScore}>{item.score.toLocaleString('en-US')} {allianceMode ? 'xal' : 'XP'}</span>
        <div className={styles.rankPodiumStep}>
          {place === 1 ? <Crown size={20} /> : <Medal size={18} />}
          <b>{place}</b>
        </div>
      </div>
    );
  };
  return (
    <section className={styles.rankPodium}>
      <div className={styles.rankPodiumHeading}><Trophy size={15} /> LİDERLƏR KÜRSÜSÜ <Sparkles size={14} /></div>
      <div className={styles.rankPodiumGrid}>
        {renderWinner(second, 2)}
        {renderWinner(first, 1)}
        {renderWinner(third, 3)}
      </div>
    </section>
  );
}

export default function AllianceLeaderboardShowcase({
  weekly,
  xpPlayers,
  weekKey,
  dayKey,
  sheetMode = false,
}: {
  weekly: { rows?: Array<{ id: string; rank: number; name: string; score: number; activeUsers?: number }> } | null;
  xpPlayers: XpLeaderboardRow[];
  weekKey?: string;
  dayKey?: string;
  sheetMode?: boolean;
}) {
  const [tab, setTab] = useState<'alliances' | 'players'>('alliances');
  const { userId, user } = useUser();
  const { alliances, activeAlliance, players, notifyAllianceInfoViewed } = useAllianceBrain();
  const t = useAppStrings();

  const allianceItems = useMemo<RankItem[]>(() => (weekly?.rows ?? []).map((row, index) => {
    const alliance = alliances.find((item) => item.id === row.id);
    return {
      id: row.id, rank: row.rank || index + 1, name: alliance?.name || row.name,
      score: row.score, subtitle: `${alliance?.members?.length ?? row.activeUsers ?? 0} üzv`,
      alliance,
    };
  }), [weekly, alliances]);

  const playerItems = useMemo<RankItem[]>(() => xpPlayers.map((row, index) => {
    const profile = players.find((item) => item.odId === row.id);
    const userAvatar = row.id === userId ? user?.photoURL : undefined;
    return {
      id: row.id, rank: row.rank || index + 1, name: profile?.displayName || row.name,
      score: row.score, subtitle: profile?.allianceName || 'Oyunçu',
      avatarUrl: avatarOf(profile) || userAvatar || avatarOf(row),
    };
  }), [xpPlayers, players, userId, user?.photoURL]);

  const items = tab === 'alliances' ? allianceItems : playerItems;
  const currentRank = tab === 'alliances'
    ? allianceItems.find((item) => item.id === activeAlliance?.id)
    : playerItems.find((item) => item.id === userId);

  return (
    <div className={`${styles.rankShowcase} ${sheetMode ? styles.rankShowcaseSheet : ''}`}>
      <div className={styles.rankShowTabs} role="tablist" aria-label="Reytinq növü">
        <button type="button" role="tab" aria-selected={tab === 'alliances'} className={tab === 'alliances' ? styles.rankShowTabActive : styles.rankShowTab} onClick={() => setTab('alliances')}>
          <Shield size={16} /> İttifaqlar
          <small>Həftəlik</small>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'players'} className={tab === 'players' ? styles.rankShowTabActive : styles.rankShowTab} onClick={() => setTab('players')}>
          <Users size={16} /> Oyunçular
          <small>Gündəlik XP</small>
        </button>
      </div>

      <header className={styles.rankShowHeader}>
        <div><span className={styles.rankShowEyebrow}>GESBX · CHAMPIONS</span><h2>{tab === 'alliances' ? 'İttifaq reytinqi' : 'Oyunçu reytinqi'}</h2></div>
        <span className={styles.rankShowPeriod}>{tab === 'alliances' ? (weekKey ? `Həftə ${weekKey}` : 'Həftəlik') : (dayKey || 'Bu gün')}</span>
      </header>

      {items.length >= 1 ? <Podium items={items.slice(0, 3)} allianceMode={tab === 'alliances'} /> : (
        <div className={styles.rankShowEmpty}><Trophy size={28} /><strong>Reytinq hələ formalaşmayıb</strong><span>{tab === 'alliances' ? 'Həftəlik ittifaq xalları yeniləndikdə burada görünəcək.' : 'Bu gün XP qazanan oyunçu yoxdur.'}</span></div>
      )}

      {items.length > 3 && (
        <section className={styles.rankShowList}>
          <div className={styles.rankShowListHead}><strong>Digər sıralamalar</strong><span>4–{items.length}</span></div>
          {items.slice(3, 100).map((item) => (
            <button type="button" key={item.id} className={`${styles.rankShowRow} ${currentRank?.id === item.id ? styles.rankShowRowMe : ''}`} onClick={() => {
              if (tab === 'alliances' && item.alliance) notifyAllianceInfoViewed(item.alliance);
            }}>
              <span className={styles.rankShowRank}>{item.rank}</span>
              {tab === 'alliances' && item.alliance
                ? <AllianceFlagPreview flag={normalizeAllianceFlag(item.alliance.flag)} size="sm" pole={false} />
                : <PlayerAvatar item={item} />}
              <span className={styles.rankShowRowInfo}><strong>{item.name}</strong><small>{item.subtitle}</small></span>
              <b className={styles.rankShowPoints}>{item.score.toLocaleString('en-US')}<small>{tab === 'alliances' ? 'xal' : 'XP'}</small></b>
            </button>
          ))}
        </section>
      )}

      <div className={styles.rankShowMyRank}>
        <span>{tab === 'alliances' ? 'SƏNİN İTTİFAQIN' : 'SƏNİN SIRAN'}</span>
        {currentRank ? <strong>#{currentRank.rank} · {currentRank.name} · {currentRank.score.toLocaleString('en-US')} {tab === 'alliances' ? 'xal' : 'XP'}</strong> : <strong>{tab === 'alliances' ? 'Hələ ittifaq sıralamasında deyilsən' : (user?.displayName || t.ranking.title) + ' — hələ sıralamada deyilsən'}</strong>}
      </div>
    </div>
  );
}
