"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { listenServerClock } from '@/app/lib/battlePlay/battleServerClock';
import { callSecureApi } from '@/app/lib/secureFunctions';
import ArenaHeader from './ArenaHeader';
import HandCards from './HandCards';
import PlayerRow from './PlayerRow';
import ArenaClickerPanel from './ArenaClickerPanel';
import ArenaReactionPanel from './ArenaReactionPanel';
import ArenaLoadoutPicker from './ArenaLoadoutPicker';
import ArenaResultPanel from './ArenaResultPanel';
import ArenaTableVoice from './ArenaTableVoice';
import {
  completeArenaMatch,
  expireArenaReaction,
  heartbeatArenaPresence,
  listenArenaMatch,
  listenArenaPresence,
  makeArenaActionId,
  playArenaCard,
  remainingTurnSeconds,
  submitArenaReactionClick,
  timeoutArenaTurn,
  lockArenaLoadout,
  type ArenaMatchState,
  type ArenaPresenceState,
} from './match';
import { ARENA_PRESENCE_HEARTBEAT_MS, canArenaPlayerControl, isArenaPlayerOffline } from './match/presencePolicy';
import { matchToArenaView } from './match/matchView';
import { officialArenaFinishReason } from './match/completion';
import { arenaCardMeta, isArenaCardId, officialArenaCardCost } from './match/catalog';
import { EMPTY_ARENA_VIEW, type ArenaViewModel } from './types';
import styles from '../table/gameTable.module.css';

interface ArenaScreenProps {
  onClose: () => void;
  view?: ArenaViewModel;
  matchId?: string | null;
  playerId?: string | null;
}

export default function ArenaScreen({ onClose, view, matchId, playerId }: ArenaScreenProps) {
  const [match, setMatch] = useState<ArenaMatchState | null>(null);
  const [presence, setPresence] = useState<Record<string, ArenaPresenceState>>({});
  const [serverNow, setServerNow] = useState(0);
  const [pendingModeCard, setPendingModeCard] = useState<string | null>(null);
  const timeoutLock = useRef(false);
  const reactionLock = useRef(false);
  const offlineLoadoutLocks = useRef(new Set<string>());
  const offlineAiTurnLocks = useRef(new Set<string>());
  const xpSettleRequestLocks = useRef(new Set<string>());
  const latestScoreTick = match?.scoreHistory?.[match.scoreHistory.length - 1] || null;

  const proxyTargetId = useMemo(() => {
    if (!match || !playerId || serverNow <= 0) return null;
    const currentTurn = match.currentTurn;
    if (
      currentTurn !== playerId &&
      canArenaPlayerControl(match, playerId, currentTurn, presence, serverNow)
    ) return currentTurn;
    return null;
  }, [match, playerId, presence, serverNow]);

  useEffect(() => {
    if (view || !matchId) return undefined;
    return listenArenaMatch(matchId, setMatch);
  }, [matchId, view]);

  useEffect(() => {
    if (view || !matchId) return undefined;
    return listenArenaPresence(matchId, setPresence);
  }, [matchId, view]);

  useEffect(() => {
    if (view || !matchId) return undefined;
    return listenServerClock((now) => setServerNow(now));
  }, [matchId, view]);

  useEffect(() => {
    if (
      view || !match || !matchId || !playerId || !latestScoreTick
      || match.matchType !== 'solo_random' || match.gameMode !== '1v1' || match.offlineOpponentId
    ) return;
    const tickAt = Number(latestScoreTick.at) || 0;
    const tickSide = latestScoreTick.side;
    const tickScore = Number(latestScoreTick.score) || 0;
    const requestKey = [matchId, latestScoreTick.id || '', tickAt, tickSide, tickScore].join(':');
    if (xpSettleRequestLocks.current.has(requestKey)) return;
    xpSettleRequestLocks.current.add(requestKey);
    let retryTimer: number | undefined;
    let cancelled = false;
    const settle = (retriesLeft: number) => {
      void callSecureApi<
        { matchId: string },
        { matchId: string; settledTicks: number }
      >('/api/xp?action=settleArenaMatchXp', 'settleArenaMatchXp', { matchId })
        .catch((error) => {
          if (cancelled) return;
          if (retriesLeft > 0) {
            retryTimer = window.setTimeout(() => settle(retriesLeft - 1), 5_000);
            return;
          }
          xpSettleRequestLocks.current.delete(requestKey);
          console.warn('[Arena XP] Vercel settlement request failed:', error);
        });
    };
    settle(1);
    return () => {
      cancelled = true;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [
    latestScoreTick?.id, latestScoreTick?.at, latestScoreTick?.side, latestScoreTick?.score,
    match?.status, match?.matchType, match?.gameMode, matchId, playerId, view,
  ]);


  useEffect(() => {
    if (view || !matchId || !playerId) return undefined;
    void heartbeatArenaPresence({ matchId, playerId, online: true }).catch((error) => { console.warn('Background task failed', error); });
    const timer = window.setInterval(() => {
      void heartbeatArenaPresence({ matchId, playerId, online: true }).catch((error) => { console.warn('Background task failed', error); });
    }, ARENA_PRESENCE_HEARTBEAT_MS);
    return () => {
      window.clearInterval(timer);
      void heartbeatArenaPresence({ matchId, playerId, online: false }).catch((error) => { console.warn('Background task failed', error); });
    };
  }, [matchId, playerId, view]);

  useEffect(() => {
    if (view || !match || !matchId || !playerId || serverNow <= 0 || match.phase !== 'loadout') return;
    const actor = match.players[playerId];
    if (!actor) return;
    for (const targetId of match.participantIds) {
      if (match.loadouts[targetId] || targetId === playerId) continue;
      if (!isArenaPlayerOffline(presence[targetId], serverNow, match.createdAt)) continue;
      if (!canArenaPlayerControl(match, playerId, targetId, presence, serverNow)) continue;
      const key = `${matchId}:${targetId}`;
      if (offlineLoadoutLocks.current.has(key)) continue;
      offlineLoadoutLocks.current.add(key);
      void lockArenaLoadout({
        matchId,
        playerId: targetId,
        actorPlayerId: playerId,
        cardIds: ['ogru', 'felaket', 'qutb', 'guzgu', 'duman'],
      }).catch((error) => {
        console.warn('Offline teammate loadout could not be locked', error);
        offlineLoadoutLocks.current.delete(key);
      });
    }
  }, [match, matchId, playerId, presence, serverNow, view]);

  useEffect(() => {
    if (
      view || !match || !matchId || !playerId || serverNow <= 0
      || match.status !== 'active' || match.phase !== 'combat'
      || match.matchType !== 'solo_random'
      || !match.offlineOpponentId
      || match.currentTurn !== match.offlineOpponentId
      || !canArenaPlayerControl(match, playerId, match.offlineOpponentId, presence, serverNow)
    ) return;

    const targetId = match.offlineOpponentId;
    const target = match.players[targetId];
    const loadout = match.loadouts[targetId];
    if (!target || !loadout) return;
    const turnKey = `${matchId}:${match.turnSeq}:${targetId}`;
    if (offlineAiTurnLocks.current.has(turnKey)) return;
    offlineAiTurnLocks.current.add(turnKey);

    const forced = match.effects.forcedReplay;
    const cards = loadout.cards
      .filter((card) => card.remaining > 0 && target.energy >= officialArenaCardCost(card.cardId))
      .filter((card) => !forced || forced.playerId !== targetId || forced.cardId === card.cardId)
      .filter((card) => card.cardId !== 'usyan' || Boolean(
        match.effects.slave
        && match.effects.slave.attackerId !== targetId
        && ['failed', 'success'].includes(match.effects.slave.status)
      ));

    void (async () => {
      for (const card of cards) {
        const mode = card.cardId === 'felaket'
          ? 'earthquake'
          : card.cardId === 'qutb'
            ? 'fire'
            : undefined;
        try {
          await playArenaCard({
            matchId,
            playerId: targetId,
            actorPlayerId: playerId,
            cardId: card.cardId,
            actionId: makeArenaActionId(),
            mode,
          });
          return;
        } catch {
          // Try the next available defense card if this card's effect is not valid in the current state.
        }
      }
      // If no legal card can be played, the normal 15-second turn timeout passes the turn.
    })().catch((error) => {
      console.warn('Offline 1v1 defense AI failed', error);
    });
  }, [match, matchId, playerId, presence, serverNow, view]);

  useEffect(() => {
    if (view || !match || !matchId) return;
    if (match.status !== 'active') return;
    if (!officialArenaFinishReason(match)) return;
    void completeArenaMatch({ matchId }).catch((error) => { console.warn('Background task failed', error); });
  }, [match, matchId, view]);

  useEffect(() => {
    if (view || !match || !matchId || serverNow <= 0) return;
    if (match.status !== 'active') return;
    if (match.phase !== 'combat') return;
    if (remainingTurnSeconds(match.turnExpiresAt, serverNow) > 0) return;
    if (timeoutLock.current) return;
    timeoutLock.current = true;
    void timeoutArenaTurn({ matchId })
      .catch((error) => { console.warn('Background task failed', error); })
      .finally(() => {
        window.setTimeout(() => {
          timeoutLock.current = false;
        }, 750);
      });
  }, [match, matchId, serverNow, view]);

  useEffect(() => {
    if (view || !match || !matchId || serverNow <= 0) return;
    if (match.status !== 'active') return;
    const reaction = match.reaction;
    if (!reaction || reaction.status !== 'ACTIVE') return;
    if (remainingTurnSeconds(reaction.expiresAt, serverNow) > 0) return;
    if (reactionLock.current) return;
    reactionLock.current = true;
    void expireArenaReaction({ matchId })
      .catch((error) => { console.warn('Background task failed', error); })
      .finally(() => {
        window.setTimeout(() => {
          reactionLock.current = false;
        }, 750);
      });
  }, [match, matchId, serverNow, view]);

  const liveView = useMemo(() => {
    if (!match || !playerId) return null;
    return matchToArenaView({
      match,
      viewerPlayerId: playerId,
      actingPlayerId: proxyTargetId && proxyTargetId !== match.offlineOpponentId ? proxyTargetId : playerId,
      serverNow,
      presence,
    });
  }, [match, playerId, presence, proxyTargetId, serverNow]);

  const ui = view ?? liveView ?? EMPTY_ARENA_VIEW;
  const needsLoadout = Boolean(
    match && playerId && match.phase === 'loadout' && !match.loadouts[playerId] && match.players[playerId]?.role !== 'CLICKER'
  );
  const waitingLoadout = Boolean(match && playerId && match.phase === 'loadout' && (match.loadouts[playerId] || match.players[playerId]?.role === 'CLICKER'));
  const loading = Boolean(matchId && !match && !view);
  const reactionActive = Boolean(match?.reaction?.status === 'ACTIVE' && ui.clickEvent.visible);
  const isClicker = Boolean(playerId && match?.players[playerId]?.role === 'CLICKER');

  const last = match?.effects?.lastPlay;
  const hideLast = Boolean(last?.hidden && last.playerId !== playerId);
  const lastMeta = last && isArenaCardId(last.cardId) ? arenaCardMeta(last.cardId) : null;

  async function onPlayCard(cardId: string, mode?: 'earthquake' | 'tsunami' | 'fire' | 'ice') {
    if (!matchId || !playerId || match?.phase !== 'combat' || match.status !== 'active') return;
    if ((cardId === 'felaket' || cardId === 'qutb') && !mode) {
      setPendingModeCard(cardId);
      return;
    }
    setPendingModeCard(null);
    try {
      await playArenaCard({
        matchId,
        playerId: actingPlayerId ?? playerId,
        actorPlayerId: playerId,
        cardId,
        actionId: makeArenaActionId(),
        mode,
      });
    } catch {
      /* server REJECT */
    }
  }

  async function onReactionClick() {
    if (!matchId || !playerId || !ui.clickEvent.reactionId || match?.status !== 'active') return;
    try {
      await submitArenaReactionClick({
        matchId,
        playerId,
        reactionId: ui.clickEvent.reactionId,
        actionId: makeArenaActionId(),
      });
    } catch {
      /* server REJECT */
    }
  }

  const energyMax = ui.energy.max || (ui.gameMode === '1v1' ? 35 : 30);
  const energyCurrent = Math.max(0, Math.min(energyMax, ui.energy.current ?? 0));
  const energyPct = energyMax > 0 ? Math.round((energyCurrent / energyMax) * 100) : 0;
  const matchClosed = match?.status === 'closed' && Boolean(match.result);
  const canProxyTurn = Boolean(match && proxyTargetId === match.currentTurn);
  const actingPlayerId = proxyTargetId || playerId;
  const homeCount = match?.homePlayerIds.filter(Boolean).length ?? 0;
  const awayCount = match?.awayPlayerIds.filter(Boolean).length ?? 0;
  const viewerSide = playerId ? match?.players[playerId]?.side ?? 'home' : 'home';
  const homeEnergyLabel = viewerSide === 'home' ? 'Sənin enerjin' : 'Rəqibin enerjisi';
  const awayEnergyLabel = viewerSide === 'away' ? 'Sənin enerjin' : 'Rəqibin enerjisi';
  const homeDuelistId = match?.homePlayerIds.find((id): id is string => Boolean(id));
  const awayDuelistId = match?.awayPlayerIds.find((id): id is string => Boolean(id));
  const homeDuelist = homeDuelistId ? match?.players[homeDuelistId] : null;
  const awayDuelist = awayDuelistId ? match?.players[awayDuelistId] : null;
  const homeEnergyPct = homeDuelist ? Math.max(0, Math.min(100, Math.round(homeDuelist.energy / Math.max(1, homeDuelist.maxEnergy) * 100))) : 0;
  const awayEnergyPct = awayDuelist ? Math.max(0, Math.min(100, Math.round(awayDuelist.energy / Math.max(1, awayDuelist.maxEnergy) * 100))) : 0;
  const handPlay =
    !matchClosed &&
    match?.phase === 'combat' &&
    playerId &&
    (playerId === match.currentTurn || Boolean(proxyTargetId && proxyTargetId !== match.offlineOpponentId) || match.players[playerId]?.role === 'CLICKER')
      ? onPlayCard
      : undefined;

  return (
    <div className={styles.body}>
      <ArenaHeader view={ui} onClose={onClose} />
      {match ? (
        <p className={styles.waiting} aria-label="Döyüşdəki oyunçu sayı">
          {homeCount}v{awayCount} döyüş · {match.gameMode === '1v1' ? '1v1 əsas rejimi' : '5v5 masa'}
        </p>
      ) : null}
      {canProxyTurn && match ? (
        <p role="status" className={styles.waiting}>
          {match.currentTurn === match.offlineOpponentId
            ? 'Offline rəqibin müdafiə kartları avtomatik oynanılır.'
            : `${match.displayNames[match.currentTurn] || 'Komanda yoldaşı'} offline görünür — onun kartları ilə oynayırsan.`}
        </p>
      ) : null}
      {matchId && playerId && !view ? (
        <ArenaTableVoice
          matchId={matchId}
          playerId={playerId}
          playerName={match?.displayNames[playerId] || playerId}
        />
      ) : null}
      <div className={styles.board}>
        <PlayerRow
          label="Rəqib"
          players={ui.players.away}
          currentPlayerId={ui.currentTurn?.playerId}
          gameMode={ui.gameMode}
          viewerSide={viewerSide}
        />
        <div className={styles.table}>
          <div className={styles.tableInner}>
            {match?.gameMode === '1v1' ? (
              <>
                <div className={styles.duelScoreboard}>
                  <div className={styles.duelScoreSide}>
                    <small>{homeDuelistId ? match.displayNames[homeDuelistId] || 'SƏN' : 'SƏN'}</small>
                    <strong>{match.sideScores.home.toLocaleString('az-AZ')} XP</strong>
                  </div>
                  <span className={styles.duelScoreVs}>VS</span>
                  <div className={styles.duelScoreSide}>
                    <small>{awayDuelistId ? match.displayNames[awayDuelistId] || 'RƏQİB' : 'RƏQİB'}</small>
                    <strong>{match.sideScores.away.toLocaleString('az-AZ')} XP</strong>
                  </div>
                </div>
                <div className={styles.duelEnergyGrid}>
                  <div className={styles.duelEnergyItem}>
                    <div className={styles.duelEnergyHead}><span>{homeEnergyLabel}</span><span>{homeDuelist?.energy ?? 0}/35</span></div>
                    <div className={styles.duelEnergyTrack}><div className={styles.duelEnergyFill} style={{ width: `${homeEnergyPct}%` }} /></div>
                  </div>
                  <div className={styles.duelEnergyItem}>
                    <div className={styles.duelEnergyHead}><span>{awayEnergyLabel}</span><span>{awayDuelist?.energy ?? 0}/35</span></div>
                    <div className={styles.duelEnergyTrack}><div className={`${styles.duelEnergyFill} ${styles.duelEnergyFillAway}`} style={{ width: `${awayEnergyPct}%` }} /></div>
                  </div>
                </div>
              </>
            ) : null}
            {last ? (
              <div className={styles.played} aria-label="Oynanmış kart">
                {hideLast || !lastMeta?.image ? (
                  <div className="flex h-full w-full items-center justify-center text-[10px] font-black text-amber-100">
                    {hideLast ? 'Gizli' : lastMeta?.emoji ?? '🃏'}
                  </div>
                ) : (
                  <img src={lastMeta.image} alt="" />
                )}
              </div>
            ) : (
              <p className={styles.vs}>VS</p>
            )}
            {ui.currentTurn?.label ? <p className={styles.turn}>{ui.currentTurn.label}</p> : null}
            {ui.effectLabel && !hideLast ? <p className={styles.effect}>{ui.effectLabel}</p> : null}
            {ui.doubleActive ? <p className={styles.effect}>2X aktivdir</p> : null}
            {loading ? <p className={styles.waiting}>Masa yüklənir…</p> : null}
            {waitingLoadout ? <p className={styles.waiting}>Kartların lock olundu. Rəqib gözlənilir.</p> : null}
            {matchClosed && match?.result && playerId ? (
              <ArenaResultPanel
                result={match.result}
                viewerPlayerId={playerId}
                homeAllianceId={match.homeAllianceId}
                awayAllianceId={match.awayAllianceId}
                viewerSide={match.players[playerId]?.side ?? null}
                opponentLabel={ui.awayAllianceName || 'Rəqib'}
              />
            ) : null}
            <div className={styles.energyWrap}>
              <p className={styles.energyLabel}>{`⚡ ${energyCurrent}/${energyMax}`}</p>
              <div className={styles.energyTrack}>
                <div className={styles.energyFill} style={{ width: `${energyPct}%` }} />
              </div>
            </div>
          </div>
        </div>
        <PlayerRow
          label="Öz tərəf"
          players={ui.players.home}
          currentPlayerId={ui.currentTurn?.playerId}
          gameMode={ui.gameMode}
          viewerSide={viewerSide}
        />
      </div>
      <div className={styles.dock}>
        {needsLoadout && matchId && playerId ? <ArenaLoadoutPicker matchId={matchId} playerId={playerId} gameMode={match?.gameMode ?? '1v1'} /> : null}
        {reactionActive && matchId && playerId ? (
          <ArenaReactionPanel
            cardTitle={ui.clickEvent.cardTitle}
            modeLabel={ui.clickEvent.modeLabel ?? ''}
            remainingSeconds={ui.clickEvent.remainingSeconds ?? 0}
            currentClicks={ui.clickEvent.currentClicks ?? 0}
            requiredClicks={ui.clickEvent.requiredClicks ?? 0}
            canClick={Boolean(ui.clickEvent.canClick)}
            onClick={() => void onReactionClick()}
          />
        ) : null}
        {reactionActive && matchId && playerId && isClicker ? (
          <ArenaClickerPanel
            matchId={matchId}
            playerId={playerId}
            cardTitle={ui.clickEvent.cardTitle}
            shareable={Boolean(ui.clickEvent.shareable)}
            chatText={ui.clickEvent.chatText}
          />
        ) : null}
        {pendingModeCard === 'felaket' ? (
          <div className={styles.actions}>
            <button type="button" className={styles.actionBtn} onClick={() => void onPlayCard('felaket', 'earthquake')}>
              Zəlzələ
            </button>
            <button type="button" className={styles.actionBtn} onClick={() => void onPlayCard('felaket', 'tsunami')}>
              Tsunami
            </button>
          </div>
        ) : null}
        {pendingModeCard === 'qutb' ? (
          <div className={styles.actions}>
            <button type="button" className={styles.actionBtn} onClick={() => void onPlayCard('qutb', 'fire')}>
              Yanğın
            </button>
            <button type="button" className={styles.actionBtn} onClick={() => void onPlayCard('qutb', 'ice')}>
              Buz
            </button>
          </div>
        ) : null}
        <HandCards cards={ui.cards.hand} onPlay={handPlay} />
      </div>
    </div>
  );
}
