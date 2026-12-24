"use client";

import NextImage from 'next/image';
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
import GemMatchPractice from './GemMatchPractice';

const IDLE_QUEUE: SoloArenaQueueState = { state: 'idle', matchId: null, opponentName: null, updatedAt: 0 };

export default function SoloArenaMatchmaking() {
  const { userId, activeAlliance, myProfile } = useAllianceBrain();
  const [queue, setQueue] = useState<SoloArenaQueueState>(IDLE_QUEUE);
  // Matchmaking is opt-in: opening the alliance page must never resume a saved queue.
  const [searchEnabled, setSearchEnabled] = useState(false);
  const [match, setMatch] = useState<ArenaMatchState | null>(null);
  const [tableOpen, setTableOpen] = useState(false);
  const [localPracticeOpen, setLocalPracticeOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [offlineOpponents, setOfflineOpponents] = useState<OfflineSoloArenaOpponent[]>([]);
  const [offlineLoading, setOfflineLoading] = useState(false);
  const [offlineBusyId, setOfflineBusyId] = useState<string | null>(null);
  const [spectatingMatch, setSpectatingMatch] = useState<AllianceLiveArenaMatch | null>(null);
  const [gamePickerOpen, setGamePickerOpen] = useState(false);
  const [arenaModePickerOpen, setArenaModePickerOpen] = useState(false);
  const [gemMatchOpen, setGemMatchOpen] = useState(false);

  useEffect(() => {
    if (!userId || !searchEnabled || localPracticeOpen) return undefined;
    return listenSoloArenaQueue(setQueue, (reason) => {
      setError(reason.message || 'Döyüş axtarışı açıla bilmədi.');
    });
  }, [userId, searchEnabled, localPracticeOpen]);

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
    if (!userId || !searchEnabled || localPracticeOpen || queue.state !== 'waiting') return undefined;
    let active = true;
    void listOfflineSoloArenaOpponents(userId).then(rows => {
      if (active) setOfflineOpponents(rows);
    }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : 'Offline rəqiblər yüklənmədi.');
    });
    const timer = window.setInterval(() => void refreshOfflineOpponents(), 90_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [localPracticeOpen, searchEnabled, queue.state, refreshOfflineOpponents, userId]);

  useEffect(() => {
    if (!searchEnabled || localPracticeOpen || queue.state !== 'waiting' || !userId || offlineBusyId) return undefined;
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
  }, [localPracticeOpen, offlineBusyId, queue.state, searchEnabled, userId]);

  const matchKey = searchEnabled && !localPracticeOpen ? queue.matchId : null;
  const [lastMatchKey, setLastMatchKey] = useState(matchKey);
  if (lastMatchKey !== matchKey) {
    setLastMatchKey(matchKey);
    setMatch(null);
  }
  useEffect(() => {
    if (!searchEnabled || localPracticeOpen || !queue.matchId) {
      return undefined;
    }
    return listenArenaMatch(queue.matchId, (next) => {
      setMatch(next);
      if (next.status !== 'closed') setTableOpen(true);
    }, (reason) => setError(reason.message || 'Döyüş məlumatı yüklənmədi.'));
  }, [localPracticeOpen, queue.matchId, searchEnabled]);

  const startSearch = useCallback(async () => {
    if (!userId || busy || offlineBusyId) return;
    setSearchEnabled(true);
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
      setSearchEnabled(false);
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
    setSearchEnabled(true);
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

  useEffect(() => {
    const onWatchArena = (event: Event) => {
      const detail = (event as CustomEvent<{ matchId?: string }>).detail;
      if (!userId || !detail?.matchId) return;
      setSearchEnabled(true);
      void listAllianceArenaMatches(userId).then((rows) => {
        const current = rows.find((row) => row.matchId === detail.matchId);
        if (!current) {
          setError('Bu döyüş artıq başa çatıb və canlı izləmə bağlıdır.');
          return;
        }
        setError(null);
        setTableOpen(false);
        setSpectatingMatch(current);
      }).catch((reason) => {
        setError(reason instanceof Error ? reason.message : 'Canlı döyüş açıla bilmədi.');
      });
    };
    window.addEventListener('gesbx:watch-arena', onWatchArena);
    return () => window.removeEventListener('gesbx:watch-arena', onWatchArena);
  }, [userId]);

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
            <button
              type="button"
              className={styles.soloArenaButton}
              onClick={() => setLocalPracticeOpen(true)}
            >
              AI ilə döyüş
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
              icon={<span aria-hidden="true">✦</span>}
              label="XP Oyunları"
              disabled={!userId || busy || Boolean(offlineBusyId)}
              onClick={() => setGamePickerOpen(true)}
              title="Gesbix XP oyunlarını aç"
            />
          </div>
        )}
        {error ? <p className={styles.soloArenaError}>{error}</p> : null}
        {arenaModePickerOpen && queue.state === 'idle' ? (
          <div className={styles.xpGamesBackdrop} role="dialog" aria-modal="true" aria-label="Oyun rejimini seç">
            <div className={styles.xpGamesPanel} style={{ maxWidth: 390, width: 'calc(100% - 28px)', padding: 22, gap: 14 }}>
              <div className={styles.xpGamesHeader}>
                <div><span className={styles.xpGamesEyebrow}>GESBIX KART ARENASI</span><h2>Necə oynamaq istəyirsən?</h2><p>Özün AI rəqibə qarşı məşq et, ya da canlı rəqib axtar.</p></div>
                <button type="button" className={styles.xpGamesClose} onClick={() => setArenaModePickerOpen(false)} aria-label="Bağla">×</button>
              </div>
              <button type="button" className={styles.xpGameTile + ' ' + styles.xpGameCardTile} style={{ minHeight: 88, width: '100%' }} onClick={() => { setArenaModePickerOpen(false); setLocalPracticeOpen(true); }}>
                <span className={styles.xpGameArtwork} aria-hidden="true"><span className={styles.xpGameCardBack}>♜</span><span className={styles.xpGameCardFront}>⚔</span></span>
                <span className={styles.xpGameTileText}><strong>Özün oyna · AI məşqi</strong><small>Kartlarını seç və süni rəqiblə oyna</small><em>MƏŞQƏ BAŞLA →</em></span>
              </button>
              <button type="button" className={styles.xpGameTile + ' ' + styles.xpGameCardTile} style={{ minHeight: 88, width: '100%' }} disabled={!userId || busy || Boolean(offlineBusyId)} onClick={() => { setArenaModePickerOpen(false); void startSearch(); }}>
                <span className={styles.xpGameArtwork} aria-hidden="true"><span className={styles.xpGameCardBack}>⚔</span><span className={styles.xpGameCardFront}>✦</span></span>
                <span className={styles.xpGameTileText}><strong>Rəqib axtar · 1v1</strong><small>Əvvəl online, sonra offline rəqib</small><em>RƏQİB AXTAR →</em></span>
              </button>
            </div>
          </div>
        ) : null}
        {gamePickerOpen && queue.state === 'idle' ? (
          <div className={styles.xpGamesBackdrop} role="dialog" aria-modal="true" aria-label="Gesbix XP oyunları">
            <div className={styles.xpGamesPanel}>
              <div className={styles.xpGamesHeader}>
                <div>
                  <h2>İki fərqli oyun dünyası</h2>
                </div>
                <button type="button" className={styles.xpGamesClose} onClick={() => setGamePickerOpen(false)} aria-label="Bağla">×</button>
              </div>
              <div className={styles.xpGamesGrid}>
                <button
                  type="button"
                  className={styles.xpGameTile + ' ' + styles.xpGameCardTile}
                  disabled={!userId || busy || Boolean(offlineBusyId)}
                  onClick={() => {
                    setGamePickerOpen(false);
                    setArenaModePickerOpen(true);
                  }}
                >
                  <span className={styles.xpGameArtwork} aria-hidden="true">
                    <span className={styles.xpGameCardBack}>♜</span>
                    <span className={styles.xpGameCardFront}>⚔</span>
                    <span className={styles.xpGameSpark}>✦</span>
                  </span>
                  <span className={styles.xpGameTileText}>
                    <strong>Gesbix kart oyunu</strong>
                    <small>Kartlar · Qalalar · AI rəqib</small>
                    <em>OYUNA DAXİL OL <span>→</span></em>
                  </span>
                </button>
                <button
                  type="button"
                  className={styles.xpGameTile + ' ' + styles.xpGameGemTile}
                  onClick={() => { setGamePickerOpen(false); setGemMatchOpen(true); }}
                  aria-label="Gespix Match-3 oyununu aç"
                >
                  <span className={styles.xpGameArtwork} aria-hidden="true">
                    <span className={styles.xpGem + ' ' + styles.gemOne}>◆</span>
                    <span className={styles.xpGem + ' ' + styles.gemTwo}>◆</span>
                    <span className={styles.xpGem + ' ' + styles.gemThree}>◆</span>
                    <span className={styles.xpGem + ' ' + styles.gemFour}>◆</span>
                    <span className={styles.xpGem + ' ' + styles.gemFive}>◆</span>
                  </span>
                  <span className={styles.xpGameTileText}>
                    <strong>Gespix Match-3</strong>
                    <small>Daşları uyğunlaşdır və birləşdir</small>
                    <em>1V1 OYNA <span>→</span></em>
                  </span>
                </button>
              </div>
            </div>
          </div>
        ) : null}
        {userId ? (
          <>

            {queue.state === 'waiting' ? <div style={{ marginTop: 14, padding: 12, borderRadius: 12, background: 'rgba(15,23,42,.48)', border: '1px solid rgba(148,163,184,.2)' }}>
              <strong>Offline rəqiblər</strong>
              <p style={{ fontSize: 12, opacity: .75, margin: '5px 0 10px' }}>
                Aktiv online rəqib tapılmadıqda burada offline oyunçunu seçib onun saxladığı müdafiə ardıcıllığına qarşı oynaya bilərsən. Döyüş zamanı zərər hesablanır və XP serverdə hər iki oyunçu üzrə yenilənir.
              </p>
              {offlineLoading && offlineOpponents.length === 0 ? <p style={{ fontSize: 12 }}>Rəqiblər yüklənir…</p> : null}
              {!offlineLoading && offlineOpponents.length === 0 ? <p style={{ fontSize: 12, opacity: .7 }}>Hazırda uyğun offline rəqib yoxdur.</p> : null}
              <div style={{ display: 'grid', gap: 8 }}>
                {offlineOpponents.map((opponent) => (
                  <div key={opponent.playerId} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: 8, borderRadius: 9, background: 'rgba(30,41,59,.7)' }}>
                    {opponent.avatar ? <NextImage unoptimized src={opponent.avatar} alt="" width={34} height={34} style={{ borderRadius: '50%', objectFit: 'cover' }} /> : <span aria-hidden="true">👤</span>}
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





      <GemMatchPractice open={gemMatchOpen} onClose={() => setGemMatchOpen(false)} />

      <GameTable
        open={localPracticeOpen || tableOpen || Boolean(spectatingMatch)}
        onClose={() => {
          if (localPracticeOpen) setLocalPracticeOpen(false);
          else if (spectatingMatch) setSpectatingMatch(null);
          else closeTable();
        }}
        matchId={localPracticeOpen ? null : spectatingMatch?.matchId ?? queue.matchId}
        playerId={userId}
        allianceId={activeAlliance?.id ?? null}
        voiceOwnerPlayerId={spectatingMatch?.voiceOwnerPlayerId ?? null}
        viewerName={myProfile?.displayName ?? `Oyunçu ${userId}`}
      />
    </>
  );
}

