"use client";

import Image from 'next/image';
import { useState } from 'react';
import { Crown, Shield, Trophy, Users } from 'lucide-react';
import { useUser } from '@/context/UserContext';
import { useAllianceBrain } from './AllianceBrainContext';
import AppLink from '@/app/components/AppLink';
import AllianceIconAvatar from './AllianceIconAvatar';
import type { XpLeaderboardRow } from '@/app/lib/leaderboard/xpLeaderboardService';
import type { AllianceData } from './types';
import styles from './leaderboard.module.css';

type RankItem = XpLeaderboardRow & { subtitle?: string; alliance?: AllianceData };
type Status = 'loading' | 'ready' | 'error';
const fmt = new Intl.NumberFormat('az-AZ', { maximumFractionDigits: 1 });

function Identity({ item, allianceMode, size }: { item: RankItem; allianceMode: boolean; size: number }) {
  if (allianceMode) return <AllianceIconAvatar iconId={item.alliance?.iconId} size={size} />;
  return <span className={styles.avatar} style={{ width: size, height: size }}>
    {item.avatarUrl ? <Image src={item.avatarUrl} alt="" width={size} height={size} unoptimized referrerPolicy="no-referrer" /> : item.name.trim()[0]?.toUpperCase() || '?'}
  </span>;
}

export default function AllianceLeaderboardShowcase({ weekly, xpPlayers, weekKey, dayKey, sheetMode = false, dailyStatus = 'loading', weeklyStatus = 'loading' }: {
  weekly: { rows?: Array<{ id: string; rank: number; name: string; score: number; activeUsers?: number }> } | null;
  xpPlayers: XpLeaderboardRow[];
  weekKey?: string;
  dayKey?: string;
  sheetMode?: boolean;
  dailyStatus?: Status;
  weeklyStatus?: Status;
}) {
  const [tab, setTab] = useState<'alliances' | 'players'>('alliances');
  const { userId, user } = useUser();
  const { alliances, activeAlliance, players, notifyAllianceInfoViewed } = useAllianceBrain();
  const allianceMode = tab === 'alliances';
  const allianceItems: RankItem[] = (weekly?.rows ?? []).map(row => {
    const alliance = alliances.find(item => item.id === row.id);
    return { ...row, name: alliance?.name || row.name, subtitle: row.activeUsers ? `${row.activeUsers} üzv` : undefined, alliance };
  });
  const playerItems: RankItem[] = xpPlayers.map(row => {
    const player = players.find(item => item.odId === row.id);
    return { ...row, name: player?.displayName || row.name, subtitle: player?.allianceName || 'Oyunçu', avatarUrl: row.avatarUrl || (row.id === userId ? user?.photoURL || undefined : undefined) };
  });
  const items = allianceMode ? allianceItems : playerItems;
  const status = allianceMode ? weeklyStatus : dailyStatus;
  const mine = items.find(item => item.id === (allianceMode ? activeAlliance?.id : userId));
  const podium = items.slice(0, 3);

  function linkItem(item: RankItem, className: string, content: React.ReactNode) {
    if (!allianceMode) return <AppLink key={item.id} className={className} href={`/profile/?user=${encodeURIComponent(item.id)}`}>{content}</AppLink>;
    if (!item.alliance) return <div key={item.id} className={className}>{content}</div>;
    return <button key={item.id} type="button" className={className} onClick={() => { if (item.alliance) notifyAllianceInfoViewed(item.alliance); }}>{content}</button>;
  }

  return <div className={`${styles.board} ${sheetMode ? styles.sheet : ''}`}>
    <div className={styles.tabs} role="tablist" aria-label="Reytinq növü">
      <button role="tab" type="button" aria-selected={allianceMode} onClick={() => setTab('alliances')}><Shield size={19}/> <span>İttifaqlar<small>Həftəlik</small></span></button>
      <button role="tab" type="button" aria-selected={!allianceMode} onClick={() => setTab('players')}><Users size={19}/> <span>Oyunçular<small>Gündəlik</small></span></button>
    </div>
    <header className={styles.heading}>
      <div><h2>{allianceMode ? 'Həftənin liderləri' : 'Günün liderləri'}</h2><p>{allianceMode ? 'Ümumi XP / üzv sayı' : 'Bu gün qazanılan xalis reytinq XP'}</p></div>
      <span>{allianceMode ? weekKey : dayKey}</span>
    </header>
    {status !== 'ready' && <div className={styles.state} role={status === 'error' ? 'alert' : 'status'}>{status === 'error' ? 'Reytinq məlumatı alınmadı. Bağlantını yoxlayın.' : 'Reytinq yüklənir…'}</div>}
    {status === 'ready' && items.length === 0 && <div className={styles.state}><Trophy size={28}/><span>Bu dövrdə hələ reytinq formalaşmayıb.</span></div>}
    {status === 'ready' && podium.length > 0 && <div className={styles.podium} aria-label="İlk üç iştirakçı">
      {[1,0,2].map(index => {
        const item = podium[index];
        if (!item) return <div key={index} className={styles.vacant} />;
        const medal = item.rank === 1 ? styles.gold : item.rank === 2 ? styles.silver : styles.bronze;
        return linkItem(item, `${styles.contender} ${medal} ${index === 0 ? styles.first : ''}`, <>
          {item.rank === 1 && <Crown size={23} className={styles.crown}/>}
          <Identity item={item} allianceMode={allianceMode} size={index === 0 ? 67 : 49}/>
          <strong className={styles.name}>{item.name}</strong>
          <span className={styles.score}>{fmt.format(item.score)} XP</span>
          <div className={styles.step}><b>{item.rank}</b></div>
        </>);
      })}
    </div>}
    {status === 'ready' && items.length > 0 && <>
      <div className={styles.own}>
        <div><small>{allianceMode ? 'İttifaqının sırası' : 'Sənin sıran'}</small><strong>{mine ? `#${mine.rank} · ${mine.name}` : allianceMode && !activeAlliance ? 'İttifaqda deyilsən' : 'Göstərilən sıralamada yoxdur'}</strong></div>
        {mine && <b>{fmt.format(mine.score)} XP</b>}
      </div>
      {items.length > 3 && <section className={styles.list}>
        <header><span>Sıra / iştirakçı</span><span>XP</span></header>
        {items.slice(3, 100).map(item => linkItem(item, `${styles.row} ${mine?.id === item.id ? styles.me : ''}`, <>
          <span className={styles.rank}>{item.rank}</span>
          <Identity item={item} allianceMode={allianceMode} size={35}/>
          <span className={styles.details}><strong>{item.name}</strong>{item.subtitle && <small>{item.subtitle}</small>}</span>
          <b>{fmt.format(item.score)}</b>
        </>))}
      </section>}
    </>}
  </div>;
}
