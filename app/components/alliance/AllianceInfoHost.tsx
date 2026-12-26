"use client";

import { MembershipAction } from '@/app/components/alliance/MembershipActions';
import { useMemo } from 'react';
import AllianceMapSheet from './AllianceMapSheet';
import AllianceIconAvatar from './AllianceIconAvatar';
import CastlePreviewScene from './CastlePreviewScene';
import { useAllianceBrain } from './AllianceBrainContext';
import styles from './alliance.module.css';

export default function AllianceInfoHost({
  selectedAllianceId,
  onClose,
}: {
  selectedAllianceId: string | null;
  onClose: () => void;
}) {
  const { alliances, players } = useAllianceBrain();
  const alliance = useMemo(
    () => alliances.find((item) => item.id === selectedAllianceId) ?? null,
    [alliances, selectedAllianceId]
  );
  const members = useMemo(() => {
    if (!alliance) return [];
    return (alliance.members ?? []).map((id) => ({
      id,
      name: players.find((player) => player.odId === id)?.displayName || (id === alliance.leaderId ? alliance.leader : `Oyunçu ${id}`),
      leader: id === alliance.leaderId,
    }));
  }, [alliance, players]);

  return (
    <AllianceMapSheet
      open={Boolean(selectedAllianceId)}
      onClose={onClose}
      title={alliance ? `Qala ön izləməsi · ${alliance.name}` : 'Qala ön izləməsi'}
    >
      {alliance ? (
        <section className={styles.battleTargetInfo} aria-label="İttifaq məlumatları">
          <CastlePreviewScene
            level={alliance.fortressLevel ?? 1}
            allianceId={alliance.id}
            allianceName={alliance.name}
            region={alliance.region}
            memberCount={(alliance.members ?? []).length}
            score={alliance.score ?? 0}
          />
          <div className={styles.allianceInfoIdentity}>
            <AllianceIconAvatar iconId={alliance.iconId} size={86} />
            <div className={styles.allianceInfoDetails}>
              <h3>{alliance.name}</h3>
              <p>⭐ İttifaq səviyyəsi: Lv.{Math.max(1, Number((alliance as typeof alliance & { level?: number }).level) || 1)}</p>
              <p>🏰 Qala səviyyəsi: Lv.{alliance.fortressLevel ?? 1}</p>
              <p>👥 İstifadəçi sayı: {(alliance.members ?? []).length}/50</p>
              <p>⚡ XP: {(Number(alliance.score) || 0).toLocaleString('az-AZ')}</p>
            </div>
          </div>
          <MembershipAction key={alliance.id} allianceId={alliance.id} />
          <h4>İttifaq üzvləri</h4>
          {members.length ? (
            <ul>
              {members.map((member) => (
                <li key={member.id}>{member.leader ? '👑 ' : ''}{member.name}</li>
              ))}
            </ul>
          ) : (
            <p>Üzv siyahısı boşdur.</p>
          )}
        </section>
      ) : (
        <p>İttifaq məlumatları yüklənir…</p>
      )}
    </AllianceMapSheet>
  );
}
