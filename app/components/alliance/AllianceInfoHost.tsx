"use client";

import { useMemo } from 'react';
import AllianceFlagPreview from './AllianceFlagPreview';
import AllianceMapSheet from './AllianceMapSheet';
import { DEFAULT_ALLIANCE_FLAG, normalizeAllianceFlag } from './allianceFlagConfig';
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
  const rank = useMemo(() => {
    if (!alliance) return null;
    const ordered = [...alliances].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0));
    const index = ordered.findIndex((item) => item.id === alliance.id);
    return index >= 0 ? index + 1 : null;
  }, [alliance, alliances]);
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
      title={alliance?.name || 'İttifaq məlumatı'}
    >
      {alliance ? (
        <section className={styles.battleTargetInfo} aria-label="İttifaq məlumatları">
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
            <AllianceFlagPreview flag={normalizeAllianceFlag(alliance.flag || DEFAULT_ALLIANCE_FLAG)} size="lg" wave pole={false} />
          </div>
          <h3>{alliance.name}</h3>
          <p>📍 {alliance.region}</p>
          <p>👑 Lider: {alliance.leader}</p>
          <p>🏆 Reytinq: {rank ? `#${rank}` : 'hesablanır'}</p>
          <p>⭐ İttifaq xalı: {(Number(alliance.score) || 0).toLocaleString('az-AZ')}</p>
          <p>👥 Üzvlər: {(alliance.members ?? []).length}/50</p>
          <p>🏰 Qala səviyyəsi: Lv.{alliance.fortressLevel ?? 1}</p>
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
