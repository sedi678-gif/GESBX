"use client";

import { useCallback, useEffect, useState } from 'react';
import { useAllianceBrain } from './AllianceBrainContext';
import GameTable from '@/app/game/table/GameTable';
import { listenArenaMatch, type ArenaMatchState } from '@/app/game/arena/match';
import {
  cancelSoloArenaQueue,
  listenSoloArenaQueue,
  queueSoloArenaMatch,
  listOfflineSoloArenaOpponents,
  listAllianceArenaMatches,
  startOfflineSoloArenaMatch,
  type OfflineSoloArenaOpponent,
  type AllianceLiveArenaMatch,
  type SoloArenaQueueState,
} from '@/app/lib/soloArenaQueueService';
import AllianceMapRoundBtn from './AllianceMapRoundBtn';
import styles from './alliance.module.css';

const IDLE_QUEUE: SoloArenaQueueState = { state: 'idle', matchId: null, opponentName: null, updatedAt: 0 };

export default function SoloArenaMatchmaking() {
  const { userId, activeAlliance, myProfile } = useAllianceBrain();
  const [queue, setQueue] = useState<SoloArenaQueueState>(IDLE_QUEUE);
  const [match, setMatch] = useState<ArenaMatchState | null>(null);
  const [tableOpen, setTableOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offlineOpponents, setOfflineOpponents] = useState<OfflineSoloArenaOpponent[]>([]);
  const [offlineLoading, setOfflineLoading] = useState(false);
  const [offlineBusyId, setOfflineBusyId] = useState<string | null>(null);
  const [liveMatches, setLiveMatches] = useState<AllianceLiveArenaMatch[]>([]);
  const [liveMatchesOpen, setLiveMatchesOpen] = useState(false);
  const [spectatingMatch, setSpectatingMatch] = useState<AllianceLiveArenaMatch | null>(null);

  useEffect(() => {
    if (!userId) return undefined;
    return listenSoloArenaQueue(setQueue, (reason) => {
      setError(reason.message || 'Döyüş axtarışı açıla bilmədi.');
    });
  }, [userId]);

  const refreshOfflineOpponents = useCallback(async () => {
    if (!userId) return;
    setOfflineLoading(true);
    try {
      const rows = await listOfflineSoloArenaOpponents(userId);
      setOfflineOpponents(rows);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Offline rəqiblər yüklənmədi.');
    } finally {
      setOfflineLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId || queue.state !== 'waiting') return undefined;
    void refreshOfflineOpponents();
    const timer = window.setInterval(() => void refreshOfflineOpponents(), 90_000);
    return () => window.clearInterval(timer);
  }, [queue.state, refreshOfflineOpponents, userId]);

  useEffect(() => {
    if (!userId || !activeAlliance?.id) {
      setLiveMatches([]);
      return undefined;
    }
    let active = true;
    let running = false;
    const refresh = async () => {
      if (running || document.visibilityState !== 'visible') return;
      running = true;
      try {
        const rows = await listAllianceArenaMatches(userId);
        if (active) setLiveMatches(rows);
      } catch (reason) {
        if (active) console.warn('[Arena spectator] live match list failed:', reason);
      } finally {
        running = false;
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 30_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [activeAlliance?.id, userId]);

  useEffect(() => {
    if (queue.state !== 'waiting' || !userId || offlineBusyId) return undefined;
    let running = false;
    const timer = window.setInterval(() => {
      if (running) return;
      running = true;
      void queueSoloArenaMatch(userId)
        .then((next) => setQueue((current) => next.state === 'waiting' ? { ...current, ...next } : next))
        .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Rəqib axtarışı davam edə bilmədi.'))
        .finally(() => { running = false; });
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [offlineBusyId, queue.state, userId]);

  useEffect(() => {
    if (!queue.matchId) {
      setMatch(null);
      return undefined;
    }
    return listenArenaMatch(queue.matchId, (next) => {
      setMatch(next);
      if (next.status !== 'closed') setTableOpen(true);
    }, (reason) => setError(reason.message || 'Döyüş məlumatı yüklənmədi.'));
  }, [queue.matchId]);

  const startSearch = useCallback(async () => {
    if (!userId || busy || offlineBusyId) return;
    setBusy(true);
    setError(null);
    try {
      const next = await queueSoloArenaMatch(userId);
      setQueue((current) => ({ ...current, ...next }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Döyüş axtarışı baş tutmadı.');
    } finally {
      setBusy(false);
    }
  }, [busy, offlineBusyId, userId]);

  const cancelSearch = useCallback(async () => {
    if (!userId || busy || offlineBusyId) return;
    setBusy(true);
    setError(null);
    try {
      await cancelSoloArenaQueue(userId);
      setQueue(IDLE_QUEUE);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Axtarış dayandırılmadı.');
    } finally {
      setBusy(false);
    }
  }, [busy, offlineBusyId, userId]);

  const closeTable = useCallback(() => {
    setTableOpen(false);
    if (match?.status !== 'closed' || !userId) return;
    void cancelSoloArenaQueue(userId).catch(() => undefined);
    setQueue(IDLE_QUEUE);
    setMatch(null);
  }, [match?.status, userId]);

  const challengeOffline = useCallback(async (opponentPlayerId: string) => {
    if (!userId || busy || offlineBusyId) return;
    setOfflineBusyId(opponentPlayerId);
    setError(null);
    try {
      const next = await startOfflineSoloArenaMatch(userId, opponentPlayerId);
      setQueue((current) => ({ ...current, ...next }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Offline döyüş başlatılmadı.');
      void refreshOfflineOpponents();
    } finally {
      setOfflineBusyId(null);
    }
  }, [busy, offlineBusyId, refreshOfflineOpponents, userId]);

  return (
    <>
      <section className={styles.soloArenaDock} aria-label="Döyüş rejimləri">
        {queue.state === 'waiting' ? (
          <div className={styles.soloArenaPanel}>
            <strong>Rəqib axtarılır…</strong>
            <span>1v1 · Rəqib axtarılır</span>
            <button type="button" className={styles.soloArenaCancel} disabled={busy || Boolean(offlineBusyId)} onClick={() => void cancelSearch()}>
              Axtarışı dayandır
            </button>
          </div>
        ) : queue.state === 'invite_pending' ? (
          <div className={styles.soloArenaPanel}>
            <strong>Dəvət göndərildi</strong>
            <span>{queue.opponentName || 'Oyunçu'} 7 saniyə ərzində qəbul və ya rədd etməlidir. Cavab gəlməsə, müdafiə ardıcıllığına qarşı AI döyüşü başlayacaq.</span>
            <button type="button" className={styles.soloArenaCancel} disabled={busy} onClick={() => void cancelSearch()}>
              Dəvəti ləğv et
            </button>
          </div>
        ) : queue.state === 'matched' && queue.matchId ? (
          <div className={styles.soloArenaPanel}>
            <strong>Rəqib tapıldı: {queue.opponentName || 'Oyunçu'}</strong>
            <span>{match?.status === 'closed'
              ? 'Döyüş bitdi. XP təkrar döyüş və gündəlik limit qaydasına görə hesablanır.'
              : '1v1 döyüşü hazırdır.'}</span>
            {match?.status === 'closed' ? (
              <button type="button" className={styles.soloArenaButton} onClick={() => void cancelSearch()}>
                Bağla
              </button>
            ) : (
              <button type="button" className={styles.soloArenaButton} onClick={() => setTableOpen(true)}>
                Döyüşə qayıt
              </button>
            )}
          </div>
        ) : (
          <div className={styles.soloArenaIdle}>
            <AllianceMapRoundBtn
              icon={<span aria-hidden="true">⚔️</span>}
              label="HÜCUM"
              disabled={!userId || busy || Boolean(offlineBusyId)}
              onClick={() => void startSearch()}
              title="1-ə 1 döyüş axtar"
            />
          </div>
        )}
        {error ? <p className={styles.soloArenaError}>{error}</p> : null}
        {userId ? (
          <>

            {queue.state === 'waiting' ? <div style={{ marginTop: 14, padding: 12, borderRadius: 12, background: 'rgba(15,23,42,.48)', border: '1px solid rgba(148,163,184,.2)' }}>
              <strong>Offline rəqiblər</strong>
              <p style={{ fontSize: 12, opacity: .75, margin: '5px 0 10px' }}>
                Aktiv online rəqib tapılmadıqda burada offline oyunçunu seçib onun saxladığı müdafiə ardıcıllığına qarşı oynaya bilərsən. Nəticə qeydə alınır; offline AI döyüşü XP qazandırmır və XP çıxmır.
              </p>
              {offlineLoading && offlineOpponents.length === 0 ? <p style={{ fontSize: 12 }}>Rəqiblər yüklənir…</p> : null}
              {!offlineLoading && offlineOpponents.length === 0 ? <p style={{ fontSize: 12, opacity: .7 }}>Hazırda uyğun offline rəqib yoxdur.</p> : null}
              <div style={{ display: 'grid', gap: 8 }}>
                {offlineOpponents.map((opponent) => (
                  <div key={opponent.playerId} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: 8, borderRadius: 9, background: 'rgba(30,41,59,.7)' }}>
                    {opponent.avatar ? <img src={opponent.avatar} alt="" width={34} height={34} style={{ borderRadius: '50%', objectFit: 'cover' }} /> : <span aria-hidden="true">👤</span>}
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ display: 'block', fontSize: 13 }}>{opponent.displayName}</strong>
                      <small style={{ opacity: .7 }}>Reytinq: {opponent.score} · {opponent.hasDefenseLoadout ? 'Müdafiə ardıcıllığı var' : 'Standart müdafiə dəsti'}</small>
                    </span>
                    <button
                      type="button"
                      disabled={Boolean(offlineBusyId) || busy}
                      onClick={() => void challengeOffline(opponent.playerId)}
                      style={{ padding: '8px 10px', borderRadius: 8, border: 0, fontWeight: 800, cursor: 'pointer' }}
                    >
                      {offlineBusyId === opponent.playerId ? 'Açılır…' : 'Döyüş'}
                    </button>
                  </div>
                ))}
              </div>
            </div> : null}
          </>
        ) : null}
      </section>



      {activeAlliance?.id ? (
        <>
          <button type="button" className={styles.soloArenaLiveTrigger} onClick={() => setLiveMatchesOpen(true)} aria-label="Canlı ittifaq döyüşləri">
            <span aria-hidden="true">◉</span><small>Canlı</small>{liveMatches.length > 0 ? <b>{liveMatches.length}</b> : null}
          </button>
          {liveMatchesOpen ? (
            <div className={styles.soloArenaLiveBackdrop} onClick={() => setLiveMatchesOpen(false)}>
              <section className={styles.soloArenaLiveModal} role="dialog" aria-modal="true" aria-labelledby="solo-arena-live-title" onClick={(event) => event.stopPropagation()}>
                <header className={styles.soloArenaLiveHeader}>
                  <div><strong id="solo-arena-live-title">Canlı ittifaq döyüşləri</strong><small>İttifaq döyüşlərini izlə və öz döyüşçünün səs otağına qoşul.</small></div>
                  <button type="button" onClick={() => setLiveMatchesOpen(false)} aria-label="Bağla">×</button>
                </header>
                {liveMatches.length === 0 ? <p className={styles.soloArenaLiveEmpty}>Hazırda izlənə bilən canlı döyüş yoxdur.</p> : (
                  <div className={styles.soloArenaLiveList}>
                    {liveMatches.map((item) => (
                      <div key={item.matchId + ':' + item.voiceOwnerPlayerId} className={styles.soloArenaLiveItem}>
                        <span className={styles.soloArenaLiveDot} aria-hidden="true">●</span>
                        <span className={styles.soloArenaLiveNames}><strong>{item.fighterName}</strong><small>Rəqib: {item.opponentName}</small></span>
                        <button type="button" onClick={() => { setLiveMatchesOpen(false); setTableOpen(false); setSpectatingMatch(item); }}>İzlə</button>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          ) : null}
        </>
      ) : null}

      <GameTable
        open={tableOpen || Boolean(spectatingMatch)}
        onClose={() => {
          if (spectatingMatch) setSpectatingMatch(null);
          else closeTable();
        }}
        matchId={spectatingMatch?.matchId ?? queue.matchId}
        playerId={userId}
        allianceId={activeAlliance?.id ?? null}
        voiceOwnerPlayerId={spectatingMatch?.voiceOwnerPlayerId ?? null}
        viewerName={myProfile?.displayName ?? `Oyunçu ${userId}`}
      />
    </>
  );
}
