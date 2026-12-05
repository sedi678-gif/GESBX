"use client";

import { useCallback, useEffect, useState } from 'react';
import { useAllianceBrain } from './AllianceBrainContext';
import GameTable from '@/app/game/table/GameTable';
import { listenArenaMatch, type ArenaMatchState } from '@/app/game/arena/match';
import {
  cancelSoloArenaQueue,
  listenSoloArenaQueue,
  queueSoloArenaMatch,
  type SoloArenaQueueState,
} from '@/app/lib/soloArenaQueueService';
import { canStartAllianceBattle } from '@/app/lib/allianceBattleAccess';
import AllianceMapSheet from './AllianceMapSheet';
import AllianceMapRoundBtn from './AllianceMapRoundBtn';
import { IconMapAttack } from './AllianceMapIcons';
import styles from './alliance.module.css';

const IDLE_QUEUE: SoloArenaQueueState = { state: 'idle', matchId: null, opponentName: null, updatedAt: 0 };

export default function SoloArenaMatchmaking({
  onStartAllianceBattle,
}: {
  onStartAllianceBattle: () => void;
}) {
  const { userId, activeAlliance } = useAllianceBrain();
  const [queue, setQueue] = useState<SoloArenaQueueState>(IDLE_QUEUE);
  const [match, setMatch] = useState<ArenaMatchState | null>(null);
  const [tableOpen, setTableOpen] = useState(false);
  const [modeOpen, setModeOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canStartAlliance = Boolean(activeAlliance && canStartAllianceBattle(activeAlliance, userId));

  useEffect(() => {
    if (!userId) return undefined;
    return listenSoloArenaQueue(setQueue, (reason) => {
      setError(reason.message || 'Döyüş axtarışı açıla bilmədi.');
    });
  }, [userId]);

  useEffect(() => {
    if (queue.state !== 'waiting' || !userId) return undefined;
    let running = false;
    const timer = window.setInterval(() => {
      if (running) return;
      running = true;
      void queueSoloArenaMatch(userId)
        .then((next) => setQueue((current) => next.state === 'waiting' ? { ...current, ...next } : next))
        .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : 'Rəqib axtarışı davam edə bilmədi.'))
        .finally(() => { running = false; });
    }, 8_000);
    return () => window.clearInterval(timer);
  }, [queue.state, userId]);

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
    if (!userId || busy) return;
    setModeOpen(false);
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
  }, [busy, userId]);

  const cancelSearch = useCallback(async () => {
    if (!userId || busy) return;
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
  }, [busy, userId]);

  const closeTable = useCallback(() => {
    setTableOpen(false);
    if (match?.status !== 'closed' || !userId) return;
    void cancelSoloArenaQueue(userId).catch(() => undefined);
    setQueue(IDLE_QUEUE);
    setMatch(null);
  }, [match?.status, userId]);

  if (!userId) return null;

  return (
    <>
      <section className={styles.soloArenaDock} aria-label="Döyüş rejimləri">
        {queue.state === 'waiting' ? (
          <div className={styles.soloArenaPanel}>
            <strong>Rəqib axtarılır…</strong>
            <span>1v1 döyüşü · İttifaq üzvləri də qoşula bilər</span>
            <button type="button" className={styles.soloArenaCancel} disabled={busy} onClick={() => void cancelSearch()}>
              Axtarışı dayandır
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
              icon={<IconMapAttack />}
              label="Hücum"
              disabled={busy}
              onClick={() => setModeOpen(true)}
              title="Döyüş növünü seç"
            />
          </div>
        )}
        {error ? <p className={styles.soloArenaError}>{error}</p> : null}
      </section>

      <AllianceMapSheet open={modeOpen} onClose={() => setModeOpen(false)} title="Döyüş növünü seç">
        <div className={styles.battleModeGrid}>
          <button
            type="button"
            className={styles.battleModeOption}
            disabled={busy}
            onClick={() => void startSearch()}
          >
            <strong>Birəbir döyüş başlat</strong>
            <span>İttifaqda olmağından asılı olmayaraq rəqib axtar.</span>
            <small>HƏR KƏS ÜÇÜN AÇIQ</small>
          </button>
          <button
            type="button"
            className={[styles.battleModeOption, !canStartAlliance && styles.battleModeOptionLocked].filter(Boolean).join(' ')}
            disabled={!canStartAlliance || busy}
            onClick={() => {
              setModeOpen(false);
              onStartAllianceBattle();
            }}
            aria-disabled={!canStartAlliance}
          >
            <strong>İttifaq döyüşü başlat</strong>
            <span>{activeAlliance
              ? 'Rəqib ittifaqı xəritədən seç və döyüşü başlad.'
              : 'Bu funksiyadan istifadə etmək üçün əvvəlcə ittifaqa qoşul.'}</span>
            {!canStartAlliance ? <small>SƏLAHİYYƏT TƏLƏB OLUNUR</small> : <small>LİDER / TƏYİN OLUNMUŞ KÖMƏKÇİ</small>}
          </button>
        </div>
      </AllianceMapSheet>

      <GameTable open={tableOpen} onClose={closeTable} matchId={queue.matchId} playerId={userId} />
    </>
  );
}
