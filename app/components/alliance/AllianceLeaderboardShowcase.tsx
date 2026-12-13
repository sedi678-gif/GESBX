"use client";

import React, { useMemo, useState } from 'react';
import { Shield, Users, Sparkles, Trophy } from 'lucide-react';
import { useUser } from '@/context/UserContext';
import { useAllianceBrain } from './AllianceBrainContext';
import { useAppStrings } from '@/app/lib/useAppStrings';
import AppLink from '@/app/components/AppLink';
import AllianceFlagPreview from './AllianceFlagPreview';
import { normalizeAllianceFlag } from './allianceFlagConfig';
import styles from './alliance.module.css';
import type { XpLeaderboardRow } from '@/app/lib/leaderboard/xpLeaderboardService';
import type { AllianceData } from './types';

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
    .find((item) => typeof item === 'string' && item.startsWith('http'));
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

function WinnerInsignia({ place }: { place: 1 | 2 | 3 }) {
  if (place === 1) return (
    <svg className={styles.rankInsigniaSvg} viewBox="0 0 96 96" aria-hidden="true">
      <defs><linearGradient id="rankGold" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff7b0"/><stop offset=".38" stopColor="#ffd43b"/><stop offset=".72" stopColor="#e58a08"/><stop offset="1" stopColor="#fff0a0"/></linearGradient></defs>
      <path d="M17 66 9 27l23 17 16-31 16 31 23-17-8 39Z" fill="url(#rankGold)" stroke="#fff4b0" strokeWidth="3" strokeLinejoin="round"/>
      <path d="M19 70h58l-5 12H24Z" fill="#a85b08" stroke="#ffe58a" strokeWidth="2"/>
      <circle cx="9" cy="25" r="6" fill="#fff7bf"/><circle cx="48" cy="12" r="7" fill="#fff"/><circle cx="87" cy="25" r="6" fill="#fff7bf"/>
      <path d="m48 31 4 8 9 1-7 6 2 9-8-5-8 5 2-9-7-6 9-1Z" fill="#fff8d4"/>
    </svg>
  );
  if (place === 2) return (
    <svg className={styles.rankInsigniaSvg} viewBox="0 0 96 96" aria-hidden="true">
      <defs><linearGradient id="rankSilver" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#fff"/><stop offset=".45" stopColor="#cbd5e1"/><stop offset="1" stopColor="#64748b"/></linearGradient></defs>
      <path d="M48 7 62 25 84 28 72 48 77 70 48 63 19 70 24 48 12 28 34 25Z" fill="url(#rankSilver)" stroke="#f8fafc" strokeWidth="3"/>
      <path d="m48 25 7 15 17 2-12 11 3 17-15-8-15 8 3-17-12-11 17-2Z" fill="#f8fafc" opacity=".85"/>
      <circle cx="48" cy="48" r="10" fill="#64748b" stroke="#fff" strokeWidth="2"/>
    </svg>
  );
  return (
    <svg className={styles.rankInsigniaSvg} viewBox="0 0 96 96" aria-hidden="true">
      <defs><linearGradient id="rankBronze" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ffdfad"/><stop offset=".5" stopColor="#d97732"/><stop offset="1" stopColor="#78350f"/></linearGradient></defs>
      <path d="M48 8 59 23 78 19 76 39 90 51 73 63 70 83 49 76 28 84 24 64 7 52 21 38 18 19 38 24Z" fill="url(#rankBronze)" stroke="#fed7aa" strokeWidth="3"/>
      <path d="M48 29c-13 0-19 11-15 22 3 8 10 11 15 17 5-6 12-9 15-17 4-11-2-22-15-22Z" fill="#fff0d9" opacity=".88"/>
      <path d="M48 40c-5 6-8 10 0 19 8-9 5-13 0-19Z" fill="#b45309"/>
    </svg>
  );
}

function Podium({ items, allianceMode, onAllianceClick }: { items: RankItem[]; allianceMode: boolean; onAllianceClick?: (alliance: AllianceData) => void }) {
  const first = items[0];
  const second = items[1];
  const third = items[2];
  const renderWinner = (item: RankItem | undefined, place: 1 | 2 | 3) => {
    if (!item) return (
      <div className={`${styles.rankPodiumWinner} ${styles['rankPodiumPlace' + place]} ${styles.rankPodiumEmpty}`} key={`empty-${place}`}>
        <div className={styles.rankPodiumIdentity}>
          <span className={styles.rankInsignia}><WinnerInsignia place={place} /></span>
          <span className={styles.rankPodiumEmptyMark}>{place}</span>
        </div>
        <strong className={styles.rankPodiumName}>Boş yer</strong>
        <span className={styles.rankPodiumScore}>Hələ iştirakçı yoxdur</span>
        <div className={styles.rankPodiumStep}>
          <span className={styles.rankStepLabel}>{place === 1 ? 'ÇEMPİON' : place === 2 ? 'ELİT' : 'USTA'}</span>
          <b>{place}</b>
          <span className={styles.rankStepRoman}>{place === 1 ? 'I' : place === 2 ? 'II' : 'III'}</span>
        </div>
      </div>
    );
    return (
      <div className={`${styles.rankPodiumWinner} ${styles['rankPodiumPlace' + place]}`} key={item.id}>
        <div className={styles.rankPodiumGlow} /><div className={styles.rankEmbers} aria-hidden="true"><i/><i/><i/><i/><i/><i/></div>
        {allianceMode ? (
          <button type="button" className={styles.rankPodiumProfileLink} onClick={() => { if (item.alliance) onAllianceClick?.(item.alliance); }} aria-label={`${item.name} ittifaqına bax`}>
            <div className={styles.rankPodiumIdentity}><span className={styles.rankInsignia}><WinnerInsignia place={place} /></span>{item.alliance ? <AllianceFlagPreview flag={normalizeAllianceFlag(item.alliance.flag)} size="md" wave pole={false} /> : <Shield size={30} />}</div>
            <strong className={styles.rankPodiumName}>{item.name}</strong>
          </button>
        ) : (
          <AppLink href={`/profile/?user=${encodeURIComponent(item.id)}`} className={styles.rankPodiumProfileLink} aria-label={`${item.name} profilinə keç`}>
            <div className={styles.rankPodiumIdentity}><span className={styles.rankInsignia}><WinnerInsignia place={place} /></span><PlayerAvatar item={item} size="large" /></div>
            <strong className={styles.rankPodiumName}>{item.name}</strong>
          </AppLink>
        )}
        <span className={styles.rankPodiumScore}>{item.score.toLocaleString('en-US')} {'XP'}</span>
        <div className={styles.rankPodiumStep}>
          <span className={styles.rankStepLabel}>{place === 1 ? 'ÇEMPİON' : place === 2 ? 'ELİT' : 'USTA'}</span>
          <b>{place}</b>
          <span className={styles.rankStepRoman}>{place === 1 ? 'I' : place === 2 ? 'II' : 'III'}</span>
        </div>
      </div>
    );
  };
  return (
    <section className={styles.rankPodium}>
      <div className={styles.rankPodiumHeading}><span className={styles.rankHeadingLine}/><Trophy size={15} /> ŞÖHRƏT KÜRSÜSÜ <Sparkles size={14} /><span className={styles.rankHeadingLine}/></div>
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

  const allianceItems = useMemo<RankItem[]>(() => (weekly?.rows ?? [])
    .map((row) => {
      const alliance = alliances.find((item) => item.id === row.id);
      const memberCount = Math.max(1, alliance?.members?.length ?? row.activeUsers ?? 1);
      return {
        id: row.id, rank: 0, name: alliance?.name || row.name,
        score: Math.round((row.score / memberCount) * 10) / 10,
        subtitle: `${memberCount} üzv · üzv başına XP`,
        alliance,
      };
    })
    .sort((a, b) => b.score - a.score)
    .map((item, index) => ({ ...item, rank: index + 1 })),
  [weekly, alliances]);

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

      <Podium items={items.slice(0, 3)} allianceMode={tab === 'alliances'} onAllianceClick={notifyAllianceInfoViewed} />
      {items.length === 0 && (
        <div className={styles.rankShowEmpty}><Trophy size={22} /><strong>Reytinq hələ formalaşmayıb</strong><span>{tab === 'alliances' ? 'İttifaqlar xal topladıqca ilk üçlük burada görünəcək.' : 'Oyunçular XP qazandıqca ilk üçlük burada görünəcək.'}</span></div>
      )}

      {items.length > 3 && (
        <section className={styles.rankShowList}>
          <div className={styles.rankShowListHead}><strong>Digər sıralamalar</strong><span>4–{items.length}</span></div>
          {items.slice(3, 100).map((item) => {
            const rowContent = <>
              <span className={styles.rankShowRank}>{item.rank}</span>
              {tab === 'alliances'
                ? (item.alliance ? <AllianceFlagPreview flag={normalizeAllianceFlag(item.alliance.flag)} size="sm" wave pole={false} /> : <Shield size={20} />)
                : <PlayerAvatar item={item} />}
              <span className={styles.rankShowRowInfo}><strong>{item.name}</strong><small>{item.subtitle}</small></span>
              <b className={styles.rankShowPoints}>{item.score.toLocaleString('en-US')}<small>{tab === 'alliances' ? 'xal' : 'XP'}</small></b>
            </>;
            const className = `${styles.rankShowRow} ${currentRank?.id === item.id ? styles.rankShowRowMe : ''}`;
            return tab === 'players' ? (
              <AppLink key={item.id} href={`/profile/?user=${encodeURIComponent(item.id)}`} className={className} aria-label={`${item.name} profilinə keç`}>{rowContent}</AppLink>
            ) : (
              <button type="button" key={item.id} className={className} onClick={() => { if (item.alliance) notifyAllianceInfoViewed(item.alliance); }}>{rowContent}</button>
            );
          })}
        </section>
      )}

      <div className={styles.rankShowMyRank}>
        <span>{tab === 'alliances' ? 'SƏNİN İTTİFAQIN' : 'SƏNİN SIRAN'}</span>
        {currentRank ? <strong>#{currentRank.rank} · {currentRank.name} · {currentRank.score.toLocaleString('en-US')} {tab === 'alliances' ? 'xal' : 'XP'}</strong> : <strong>{tab === 'alliances' ? 'Hələ ittifaq sıralamasında deyilsən' : (user?.displayName || t.ranking.title) + ' — hələ sıralamada deyilsən'}</strong>}
      </div>
    </div>
  );
}
