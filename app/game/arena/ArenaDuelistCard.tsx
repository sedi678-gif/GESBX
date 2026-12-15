"use client";

import { useEffect, useState } from 'react';
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/firebase';
import { getUserProfile } from '@/app/lib/socialService';
import AllianceFlagPreview from '@/app/components/alliance/AllianceFlagPreview';
import { DEFAULT_ALLIANCE_FLAG, normalizeAllianceFlag } from '@/app/components/alliance/allianceFlagConfig';
import type { AllianceData, PlayerProfile } from '@/app/components/alliance/types';
import type { ArenaSlotPlayer } from './types';
import styles from '../table/gameTable.module.css';

interface ArenaDuelistCardProps {
  player: ArenaSlotPlayer | null;
  current: boolean;
  side: 'home' | 'away';
  viewerSide?: 'home' | 'away';
}

export default function ArenaDuelistCard({ player, current, side, viewerSide = 'home' }: ArenaDuelistCardProps) {
  const isViewer = side === viewerSide;
  const [avatar, setAvatar] = useState('');
  const [alliance, setAlliance] = useState<AllianceData | null>(null);
  const [open, setOpen] = useState(false);
  const [rank, setRank] = useState<number | null>(null);
  const [members, setMembers] = useState<Array<{ id: string; name: string }>>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);

  useEffect(() => {
    let alive = true;
    if (!player?.id || player.id.startsWith('local-')) return () => { alive = false; };
    void (async () => {
      try {
        const [profile, playerDoc, userDoc] = await Promise.all([
          getUserProfile(player.id).catch(() => null),
          getDoc(doc(db, 'players', player.id)).catch(() => null),
          getDoc(doc(db, 'users', player.id)).catch(() => null),
        ]);
        if (!alive) return;
        setAvatar(profile?.avatar || '');
        const playerData = (playerDoc?.exists() ? playerDoc.data() : {}) as Record<string, unknown>;
        const userData = (userDoc?.exists() ? userDoc.data() : {}) as Record<string, unknown>;
        const allianceId = String(playerData.allianceId || userData.allianceId || '');
        if (!allianceId) return;
        const allianceSnap = await getDoc(doc(db, 'alliances', allianceId)).catch(() => null);
        if (!alive || !allianceSnap?.exists()) return;
        setAlliance({ id: allianceSnap.id, ...allianceSnap.data() } as AllianceData);
      } catch (error) {
        console.warn('[Arena] Oyunçu profili yüklənmədi:', error);
      }
    })();
    return () => { alive = false; };
  }, [player?.id]);

  async function openAlliance() {
    if (!alliance) return;
    setOpen(true);
    if (rank !== null || loadingMembers) return;
    setLoadingMembers(true);
    try {
      const [allianceSnap, memberSnap] = await Promise.all([
        getDocs(collection(db, 'alliances')),
        getDocs(query(collection(db, 'public_players'), where('allianceId', '==', alliance.id))),
      ]);
      const ranked = allianceSnap.docs
        .map((item) => ({ id: item.id, score: Number(item.data().score) || 0 }))
        .sort((a, b) => b.score - a.score);
      const position = ranked.findIndex((item) => item.id === alliance.id);
      setRank(position >= 0 ? position + 1 : null);
      setMembers(memberSnap.docs.map((item) => {
        const data = item.data() as Partial<PlayerProfile> & Record<string, unknown>;
        return { id: item.id, name: String(data.displayName || data.name || item.id.slice(0, 8)) };
      }));
    } catch (error) {
      console.warn('[Arena] İttifaq məlumatları yüklənmədi:', error);
    } finally {
      setLoadingMembers(false);
    }
  }

  if (!player) {
    return <div className={styles.duelistEmpty}><span>?</span><small>{side === 'home' ? 'Sənin yerin' : 'Rəqib'}</small></div>;
  }

  return (
    <div className={`${styles.duelistCard} ${side === 'home' ? styles.duelistHome : styles.duelistAway} ${current ? styles.duelistCurrent : ''}`}>
      <div className={styles.duelistTopline}>
        <span>{isViewer ? 'SƏN' : 'RƏQİB'}</span>
        <span className={styles.duelistStatus}>{player.online ? 'ONLAYN' : 'OFFLAYN'}</span>
      </div>
      <div className={styles.duelistIdentity}>
        <div className={styles.duelistAvatar}>
          {avatar ? <img src={avatar} alt="" /> : <span>{player.name.trim().slice(0, 1).toUpperCase()}</span>}
          <i className={player.online ? styles.duelistOnline : styles.duelistOffline} />
        </div>
        <div className={styles.duelistNames}>
          <strong>{player.name}</strong>
          {alliance ? (
            <button type="button" className={styles.duelistAlliance} onClick={() => void openAlliance()}>
              <AllianceFlagPreview flag={normalizeAllianceFlag(alliance.flag || DEFAULT_ALLIANCE_FLAG)} size="sm" wave pole={false} />
              <span>{alliance.name}</span>
              <span className={styles.duelistAllianceArrow}>›</span>
            </button>
          ) : <small className={styles.duelistNoAlliance}>İttifaqsız oyunçu</small>}
        </div>
      </div>
      {current ? <div className={styles.duelistTurn}>NÖVBƏSİDİR</div> : null}
      {open && alliance ? (
        <div className={styles.duelistModalBackdrop} onClick={() => setOpen(false)} role="presentation">
          <section className={styles.duelistModal} onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label={alliance.name}>
            <button type="button" className={styles.duelistModalClose} onClick={() => setOpen(false)} aria-label="Bağla">×</button>
            <AllianceFlagPreview flag={normalizeAllianceFlag(alliance.flag || DEFAULT_ALLIANCE_FLAG)} size="lg" />
            <h3>{alliance.name}</h3>
            <p className={styles.duelistRank}>{rank ? `Ümumi xal reytinqi · #${rank}` : 'Reytinq hesablanır…'}</p>
            <div className={styles.duelistStats}>
              <div><strong>{Number(alliance.score || 0).toLocaleString('az-AZ')}</strong><small>İttifaq xalı</small></div>
              <div><strong>{alliance.members?.length || 0}</strong><small>Üzv sayı</small></div>
            </div>
            <h4>İttifaq üzvləri</h4>
            {loadingMembers ? <p>Üzvlər yüklənir…</p> : members.length ? (
              <ul>{members.map((member) => <li key={member.id}>{member.name}</li>)}</ul>
            ) : <p>Üzv siyahısı hazırda əlçatan deyil.</p>}
          </section>
        </div>
      ) : null}
    </div>
  );
}
