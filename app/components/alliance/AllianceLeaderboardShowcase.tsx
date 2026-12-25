"use client";

import Image from 'next/image';
import { useEffect, useRef, useState } from 'react';
import { Crown, Shield, Trophy, Users, MapPin, X } from 'lucide-react';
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
  if (allianceMode && item.alliance?.iconId) return <AllianceIconAvatar iconId={item.alliance?.iconId} size={size} />;
  return <span className={styles.avatar} style={{ width: size, height: size }}>
    {!allianceMode && item.avatarUrl ? <Image src={item.avatarUrl} alt="" width={size} height={size} unoptimized referrerPolicy="no-referrer" /> : item.name.trim()[0]?.toUpperCase() || '?'}
  </span>;
}

export default function AllianceLeaderboardShowcase({ retry, onLocate, weekly, xpPlayers, weekKey, dayKey, sheetMode = false, dailyStatus = 'loading', weeklyStatus = 'loading' }: {
  retry: () => void;
  onLocate?: (id: string) => void;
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
  const [selected, select] = useState('');
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selected) panel.current?.scrollIntoView({block:'nearest'});
  }, [selected]);
  const detail = allianceMode ? allianceItems.find(item => item.id === selected) : undefined;
  const podium = status === 'ready' ? items.slice(0, 3) : [];
  const key = allianceMode ? weekKey : dayKey;
  const date = key ? new Date(key + 'T00:00:00Z') : null;
  const formatDate = (value: Date) => value.toLocaleDateString('az-AZ', {day:'numeric',month:'short',timeZone:'UTC'});
  const period = date ? formatDate(date) + (allianceMode ? ' – ' + formatDate(new Date(date.getTime() + 6 * 86400000)) : '') : '';


  function linkItem(item: RankItem, className: string, content: React.ReactNode) {
    if (!allianceMode) return <AppLink key={item.id} className={className} href={`/profile/?user=${encodeURIComponent(item.id)}`}>{content}</AppLink>;

    return <button key={item.id} type="button" className={className} aria-expanded={selected === item.id} onClick={() => {
      select(selected === item.id ? '' : item.id);
      if (selected !== item.id && item.alliance) notifyAllianceInfoViewed(item.alliance); }}>{content}</button>;
  }

  return <div className={`${styles.board} ${sheetMode ? styles.sheet : ''}`}>
    <div className={styles.tabs} role="tablist" aria-label="Reytinq növü">
      <button role="tab" type="button" aria-selected={allianceMode} onClick={() => setTab('alliances')}><Shield size={19}/> <span>İttifaqlar<small>Həftəlik</small></span></button>
      <button role="tab" type="button" aria-selected={!allianceMode} onClick={() => {select(''); setTab('players');}}><Users size={19}/> <span>Oyunçular<small>Gündəlik</small></span></button>
    </div>
    <header className={styles.heading}>
      <div><h2>{allianceMode ? 'Həftənin liderləri' : 'Günün liderləri'}</h2><p>{allianceMode ? 'Üzv başına orta XP' : 'Gündəlik xalis XP'}</p></div>
      <span>{period}</span>
    </header>
    <div className={styles.podium} aria-label="İlk üç yer">
      {[1,0,2].map(index => {
        const item = podium[index];
        if (!item) return <div key={'place-' + index} className={`${styles.contender} ${styles.vacant} ${[styles.gold, styles.silver, styles.bronze][index]}`}>
          {index === 0 && <Crown size={23} className={styles.crown}/>}
          <span className={styles.emptyAvatar}><Trophy size={22}/></span>
          <span className={styles.name}>—</span>
          <div className={styles.step}><b>{index + 1}</b></div>
        </div>;
        const medal = item.rank === 1 ? styles.gold : item.rank === 2 ? styles.silver : styles.bronze;
        return linkItem(item, `${styles.contender} ${medal} ${item.rank === 1 ? styles.first : ''}`, <>
          {item.rank === 1 && <Crown size={23} className={styles.crown}/>}
          <Identity item={item} allianceMode={allianceMode} size={item.rank === 1 ? 67 : 49}/>
          <strong className={styles.name}>{item.name}</strong>
          <span className={styles.score}>{fmt.format(item.score)} XP</span>
          <div className={styles.step}><b>{item.rank}</b></div>
        </>);
      })}
    </div>
    {status !== 'ready' && <div className={styles.state} role={status === 'error' ? 'alert' : 'status'}>{status === 'error' ? 'Reytinq məlumatı alınmadı. Bağlantını yoxlayın.' : 'Reytinq yüklənir…'}{status === 'error' && <button type="button" onClick={retry}>Yenidən yoxla</button>}</div>}
    {status === 'ready' && items.length === 0 && <div className={styles.state}><Trophy size={28}/><span>Bu dövrdə hələ reytinq formalaşmayıb.</span></div>}
    {detail && status === 'ready' && <aside ref={panel} className={styles.detail} aria-live="polite">
      <strong>#{detail.rank} · {detail.name}</strong>
      <button type="button" aria-label="Məlumatı bağla" onClick={() => select('')}><X size={18}/></button>
      <span>{[detail.alliance?.region, detail.subtitle, fmt.format(detail.score)+' XP'].filter(Boolean).join(' · ')}</span>
      {onLocate && detail.alliance && <button type="button" onClick={() => onLocate(detail.id)}><MapPin size={16}/>Xəritədə göstər</button>}
    </aside>}
    {status === 'ready' && items.length > 0 && <>
      {!detail && <div className={styles.own}>
        <div><small>{allianceMode ? 'İttifaqının sırası' : 'Sənin sıran'}</small><strong>{mine ? `#${mine.rank} · ${mine.name}` : allianceMode && !activeAlliance ? 'İttifaqda deyilsən' : 'Göstərilən sıralamada yoxdur'}</strong></div>
        {mine && <b>{fmt.format(mine.score)} XP</b>}
      </div>}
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
