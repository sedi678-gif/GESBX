"use client";

import NextImage from 'next/image';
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
import { createLocalBotMatch, LOCAL_ARENA_HUMAN_ID, playLocalBotCard, playLocalBotTurn } from './localBotBattle';
import { ARENA_PRESENCE_HEARTBEAT_MS, canArenaPlayerControl, isArenaPlayerOffline } from './match/presencePolicy';
import { matchToArenaView } from './match/matchView';
import { officialArenaFinishReason } from './match/completion';
import { ARENA_1V1_CARD_CATALOG, arenaCardMeta, isArenaCardId } from './match/catalog';
import { EMPTY_ARENA_VIEW, type ArenaViewModel } from './types';
import styles from '../table/gameTable.module.css';

interface ArenaScreenProps {
  onClose: () => void;
  view?: ArenaViewModel;
  matchId?: string | null;
  playerId?: string | null;
  allianceId?: string | null;
  voiceOwnerPlayerId?: string | null;
  viewerName?: string | null;
}

export default function ArenaScreen(props: ArenaScreenProps) {
  return <ArenaSession key={props.matchId || (props.view ? 'preview' : 'local')} {...props} />;
}

function ArenaSession({ onClose, view, matchId, playerId: suppliedPlayerId, allianceId, voiceOwnerPlayerId: requestedVoiceOwnerId, viewerName }: ArenaScreenProps) {
  const localMode = !matchId && !view;
  const playerId = localMode ? LOCAL_ARENA_HUMAN_ID : suppliedPlayerId;
  const [localSelected, setLocalSelected] = useState<string[]>([]);
  const [localDraftStart] = useState(() => localMode ? Date.now() : 0);
  const [match, setMatch] = useState<ArenaMatchState | null>(null);
  const [presence, setPresence] = useState<Record<string, ArenaPresenceState>>({});
  const [serverNow, setServerNow] = useState(localDraftStart);
  const [pendingModeCard, setPendingModeCard] = useState<string | null>(null);
  const timeoutLock = useRef(false);
  const reactionLock = useRef(false);
  const offlineLoadoutLocks = useRef(new Set<string>());
  const xpSettleRequestLocks = useRef(new Set<string>());
  const latestScoreTick = match?.scoreHistory?.[match.scoreHistory.length - 1] || null;

  function startLocalMatch() {
    if (localSelected.length !== 5) return;
    const initial = createLocalBotMatch(viewerName || 'Sən');
    const now = Date.now();
    initial.loadouts[LOCAL_ARENA_HUMAN_ID] = {
      ...initial.loadouts[LOCAL_ARENA_HUMAN_ID],
      cards: localSelected.map(cardId => ({ cardId, maxUses: 3, used: 0, remaining: 3 })),
    };
    setMatch(initial);
    setServerNow(now);
    setPresence({
      [LOCAL_ARENA_HUMAN_ID]: { playerId: LOCAL_ARENA_HUMAN_ID, online: true, updatedAt: now },
      'local-bot': { playerId: 'local-bot', online: true, updatedAt: now },
    });
  }

  useEffect(() => {
    if (!localMode) return;
    const timer = window.setInterval(() => setServerNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [localMode]);

  useEffect(() => {
    if (!localMode || !match || match.status !== 'active' || match.currentTurn !== 'local-bot') return;
    const timer = window.setTimeout(() => {
      setMatch((current) => {
        if (!current || current.status !== 'active' || current.currentTurn !== 'local-bot') return current;
        return playLocalBotTurn(current);
      });
    }, 850);
    return () => window.clearTimeout(timer);
  }, [localMode, match]);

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
    if (!matchId) return undefined;
    return listenArenaMatch(matchId, setMatch);
  }, [matchId]);

  useEffect(() => {
    if (view || !matchId) return undefined;
    return listenArenaPresence(matchId, setPresence);
  }, [matchId, view]);

  useEffect(() => {
    if (view || !matchId) return undefined;
    return listenServerClock((now) => setServerNow(now));
  }, [matchId, view]);

  const canSettle = !view && !!playerId && !!match?.players[playerId] &&
    match.matchType === 'solo_random' && match.gameMode === '1v1';
  const requestKey = latestScoreTick && matchId ? [
    matchId, latestScoreTick.id || '', Number(latestScoreTick.at) || 0,
    latestScoreTick.side, Number(latestScoreTick.score) || 0,
  ].join(':') : '';

  useEffect(() => {
    if (!canSettle || !requestKey || !matchId) return;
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
  }, [canSettle, requestKey, matchId]);


  useEffect(() => {
    if (view || !match || !matchId || !playerId || !match.players[playerId]) return undefined;
    void heartbeatArenaPresence({ matchId, playerId, online: true }).catch((error) => { console.warn('Background task failed', error); });
    const timer = window.setInterval(() => {
      void heartbeatArenaPresence({ matchId, playerId, online: true }).catch((error) => { console.warn('Background task failed', error); });
    }, ARENA_PRESENCE_HEARTBEAT_MS);
    return () => {
      window.clearInterval(timer);
      void heartbeatArenaPresence({ matchId, playerId, online: false }).catch((error) => { console.warn('Background task failed', error); });
    };
  }, [match, matchId, playerId, view]);

  useEffect(() => {
    if (view || !match || !matchId || !playerId || !match.players[playerId] || serverNow <= 0 || match.phase !== 'loadout') return;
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
    if (view || !match || !matchId || !playerId || !match.players[playerId]) return;
    if (match.status !== 'active') return;
    if (!officialArenaFinishReason(match)) return;
    void completeArenaMatch({ matchId }).catch((error) => { console.warn('Background task failed', error); });
  }, [match, matchId, playerId, view]);

  useEffect(() => {
    if (view || !match || !matchId || !playerId || !match.players[playerId] || serverNow <= 0) return;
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
  }, [match, matchId, serverNow, view, playerId]);

  useEffect(() => {
    if (view || !match || !matchId || !playerId || !match.players[playerId] || serverNow <= 0) return;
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
  }, [match, matchId, serverNow, view, playerId]);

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
    if (!playerId || match?.phase !== 'combat' || match.status !== 'active') return;
    if ((cardId === 'felaket' || cardId === 'qutb') && !mode) {
      setPendingModeCard(cardId);
      return;
    }
    setPendingModeCard(null);
    if (localMode) {
      setMatch((current) => current ? playLocalBotCard(current, playerId, cardId, mode) : current);
      return;
    }
    if (!matchId) return;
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
    if (localMode || !matchId || !playerId || !ui.clickEvent.reactionId || match?.status !== 'active') return;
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
  const ownAllianceId = match && playerId
    ? (match.players[playerId]?.side === 'away' ? match.awayAllianceId : match.players[playerId]?.side === 'home' ? match.homeAllianceId : String(allianceId || ''))
    : String(allianceId || '');
  const homeDuelistId = match?.homePlayerIds.find((id): id is string => Boolean(id));
  const awayDuelistId = match?.awayPlayerIds.find((id): id is string => Boolean(id));
  const isSpectator = Boolean(match && playerId && !match.players[playerId]);
  const voiceOwnerPlayerId = match && playerId
    ? (!isSpectator
      ? playerId
      : requestedVoiceOwnerId && (
        (requestedVoiceOwnerId === homeDuelistId && match.homeAllianceId === ownAllianceId)
        || (requestedVoiceOwnerId === awayDuelistId && match.awayAllianceId === ownAllianceId)
      )
        ? requestedVoiceOwnerId
        : match.homeAllianceId === ownAllianceId
          ? (homeDuelistId || playerId)
          : match.awayAllianceId === ownAllianceId
            ? (awayDuelistId || playerId)
            : playerId)
    : playerId || '';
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

  const voice = (matchId && playerId && match && ownAllianceId ? (
        <ArenaTableVoice
          matchId={matchId}
          playerId={playerId}
          playerName={isSpectator ? (viewerName || `Oyunçu ${playerId}`) : (match.displayNames[playerId] || playerId)}
          allianceId={ownAllianceId}
          voiceOwnerPlayerId={voiceOwnerPlayerId}
          spectator={isSpectator}
        />
      ) : null);
  const outcome = (matchClosed && match?.result && playerId ? (
              <ArenaResultPanel
                result={match.result}
                viewerPlayerId={playerId}
                homeAllianceId={match.homeAllianceId}
                awayAllianceId={match.awayAllianceId}
                viewerSide={match.players[playerId]?.side ?? null}
                opponentLabel={match.offlineOpponentId ? (match.displayNames[match.offlineOpponentId] || 'Offline rəqib') : ((viewerSide === 'away' ? ui.homeAllianceName : ui.awayAllianceName) || 'Rəqib')}
                offlineOpponent={Boolean(match.offlineOpponentId)}
              />
            ) : null);
  const controls = (
    <>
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
        {match?.gameMode !== '1v1' || (!isSpectator && !matchClosed && match.phase === 'combat') ? (
          <HandCards cards={ui.cards.hand} onPlay={handPlay} />
        ) : null}

    </>
  );

  if (localMode && !match) {
    const draftSeconds = localDraftStart ? Math.max(0, 20 - Math.floor((serverNow - localDraftStart) / 1000)) : 20;
    return <div className={styles.duel}>
      <header className={styles.rail}><button type="button" onClick={onClose} aria-label="Bağla">×</button><div><strong>GESPIX 1v1</strong><small>Kart seçimi · AI məşqi</small></div></header>
      <div className={styles.draft} style={{overflowY:'auto',minHeight:0}}>
        <section className={styles.loadout} aria-label="5 kart seçimi">
          <p className={styles.loadoutTitle}>11 kartdan 5 seç ({localSelected.length}/5) · {draftSeconds} s</p>
          {draftSeconds === 0 && <p>Vaxt bitdi. Seçimini tamamla.</p>}
          <div className={styles.loadoutGrid}>
            {ARENA_1V1_CARD_CATALOG.map(card => {
              const on = localSelected.includes(card.id);
              return <button key={card.id} type="button" aria-pressed={on} className={styles.loadoutCard + (on ? ' ' + styles.loadoutCardOn : '')} onClick={() => setLocalSelected(prev => prev.includes(card.id) ? prev.filter(id => id !== card.id) : prev.length < 5 ? [...prev,card.id] : prev)}>
                <div className={styles.loadoutArt}>{card.image ? <NextImage unoptimized width={96} height={120} src={card.image} alt="" draggable={false}/> : <span>{card.emoji}</span>}</div>
                <span className={styles.loadoutName}>{card.title}</span><span className={styles.loadoutCost}>⚡ {card.cost}</span>
              </button>;
            })}
          </div>
          <button type="button" className={styles.primaryBtn} disabled={localSelected.length !== 5} onClick={startLocalMatch}>Döyüşə başla</button>
        </section>
      </div>
    </div>;
  }

  if (match?.gameMode === '1v1') {
    const rival = viewerSide === 'home' ? 'away' : 'home';
    const playing = match.phase === 'combat' && !matchClosed;
    const mine = match.currentTurn === playerId;
    const seconds = Number(ui.timer.label);
    const profile = (side: 'home' | 'away') => {
      const home = side === 'home';
      const id = home ? homeDuelistId : awayDuelistId;
      const person = ui.players[side].find(p => p && p.id === id);
      const name = person?.name || (id && match.displayNames[id]) || 'Döyüşçü';
      const active = playing && id === match.currentTurn;
      const stats = home ? homeDuelist : awayDuelist;
      return (
        <section className={styles.fighter} data-rival={side === rival} data-active={active}>
          <div className={styles.crest}>
            {person?.avatarUrl ? <NextImage unoptimized width={56} height={56} loading="eager" src={person.avatarUrl} alt="" /> : name.slice(0, 1).toLocaleUpperCase('az')}
          </div>
          <div className={styles.identity}>
            <small>{id === playerId ? 'SƏN' : isSpectator ? 'DÖYÜŞÇÜ' : localMode ? 'AI RƏQİB' : 'RƏQİB'}</small>
            <strong>{name}</strong>
            <div className={styles.power}>
              <div><i style={{ width: (home ? homeEnergyPct : awayEnergyPct) + '%' }} /></div>
              <span>⚡ {stats?.energy ?? 0}/{stats?.maxEnergy ?? 35}</span>
            </div>
          </div>
          <b className={styles.points} key={match.sideScores[side]}>{match.sideScores[side].toLocaleString('az-AZ')} <small>XP</small></b>
        </section>
      );
    };
    return (
      <div className={styles.duel}>
        <header className={styles.rail}>
          <button type="button" onClick={onClose} aria-label="Masanı bağla">×</button>
          <div><strong>GESPIX <span>1v1</span></strong>
            <small>{localMode ? 'AI məşqi · XP yazılmır' : isSpectator ? 'Tamaşaçı rejimi' : match.offlineOpponentId ? 'Oflayn müdafiə' : 'Canlı döyüş'}</small>
          </div>
          {voice}
        </header>
        {profile(rival)}
        {needsLoadout && matchId && playerId ? (
          <div className={styles.draft}>{controls}</div>
        ) : (
          <>
            <main className={styles.felt}>
              <svg aria-hidden="true" className={styles.dial} viewBox="-160 -160 320 320" fill="none" stroke="currentColor">
                <circle r="153" strokeDasharray="1 4" strokeWidth="5" />
                <circle r="146" /><circle r="132" /><circle r="96" strokeDasharray="2 6" />
                {Array.from({length: 12}, (_, n) => (
                  <g key={n} transform={'rotate(' + n * 30 + ')'}>
                    <path d="M-34 -128L0 -113L34 -128 M0 -146L6 -136L0 -126L-6 -136Z M0 -104V-82" />
                    <path d="M-6 -111L0 -118L6 -111L0 -104Z" fill="currentColor" />
                  </g>
                ))}
              </svg>
              {outcome || (playing ? (
                <>
                  <div className={styles.stage}>
                    {last ? (
                      <div key={match.lastActionId || match.turnSeq} className={styles.strike} data-above={last.side === rival}>
                        {hideLast ? <div aria-label="Dumanla gizlədilib" style={{display:'grid',placeItems:'center',width:94,height:126,borderRadius:12,border:'2px solid #a78bfa',background:'radial-gradient(ellipse at 30% 35%, #64748b99, transparent 65%), radial-gradient(ellipse at 75% 65%, #7c3aed88, #111827 75%)',boxShadow:'0 0 18px #8b5cf6, inset 0 0 16px #60a5fa66',color:'#fff'}}><strong style={{fontSize:54,lineHeight:1,textShadow:'0 0 14px #93c5fd'}}>?</strong><small style={{textAlign:'center',fontWeight:800}}>Dumanla gizlədilib</small></div> : (
                          <>
                            {lastMeta?.image && <NextImage unoptimized width={96} height={120} loading="eager" src={lastMeta.image} alt={lastMeta.title} />}
                            <b>{lastMeta?.title}{last.damage > 0 && !last.cancelled ? ' · ' + last.damage + ' XP' : ''}</b>
                          </>
                        )}
                      </div>
                    ) : (
                      <svg viewBox="0 0 100 110" width="94" aria-label="Döyüş başlayır" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M50 3L91 20L84 66L50 103L16 66L9 20Z M50 11L83 25L77 62L50 93L23 62L17 25Z"/>
                        {[1,-1].map(k => <path key={k} transform={'translate(50 50) scale('+k+' 1)'} fill="currentColor" d="M-23 -24L-15 -20L13 12L16 9L18 11L8 21L6 19L9 16L-20 -16Z M14 20L17 17L22 23L19 26Z"/>)}
                      </svg>
                    )}
                  </div>
                  <div className={styles.readout} aria-live="polite">
                    {hideLast ? 'Duman kartı gizlətdi' : ui.effectLabel}
                    {ui.doubleActive && ' · 2X aktivdir'}
                  </div>
                  {ui.spyReveal?.some(id => id !== 'duman' && isArenaCardId(id)) && (
                    <section aria-label="Casusun aşkar etdiyi kartlar" style={{position:'absolute',top:8,left:8,right:8,zIndex:5,padding:8,borderRadius:12,background:'#10152aee',border:'1px solid #a78bfa',boxShadow:'0 0 12px #8b5cf688',textAlign:'center'}}>
                      <b>Casus · Aşkar edilən kartlar</b>
                      <div style={{display:'flex',justifyContent:'center',gap:12}}>
                        {ui.spyReveal.filter(id => id !== 'duman').slice(0,2).map(id => {
                          if (!isArenaCardId(id)) return null;
                          const card = arenaCardMeta(id);
                          return <div key={id} style={{display:'grid',justifyItems:'center',fontSize:11}}>{card.image && <NextImage unoptimized width={48} height={62} loading="eager" src={card.image} alt={card.title} style={{width:48,height:62,objectFit:'cover',borderRadius:6}}/>}<span>{card.title}</span></div>;
                        })}
                      </div>
                    </section>
                  )}
                  <div className={styles.initiative} data-urgent={seconds <= 3} data-mine={mine}>
                    <b>{isSpectator ? match.displayNames[match.currentTurn] : mine ? 'Sənin növbəndir' : 'Rəqibin növbəsidir'}</b>
                    <strong>{ui.timer.label} s</strong>
                    <i style={{width: Math.min(100, Math.max(0, seconds || 0) * 100000 / (match.turnDuration || 10000)) + '%'}} />
                  </div>
                </>
              ) : <strong>{waitingLoadout ? 'Kartların hazırdır. Rəqib gözlənilir…' : ui.matchState.statusLabel}</strong>)}
            </main>
            {profile(viewerSide)}
            {!matchClosed && !isSpectator && playing && <div className={styles.palm}>{controls}</div>}
          </>
        )}
      </div>
    );
  }

  return (
    <div className={styles.body}>
      <ArenaHeader view={ui} onClose={onClose} />
      {localMode ? <p className={styles.waiting}>SINAQ REJİMİ · AI rəqib · Firebase sorğusu və XP/reytinq yazılışı yoxdur</p> : null}
      {isSpectator ? (
        <p role="status" className={styles.waiting}>Tamaşaçı rejimi · {match?.displayNames[voiceOwnerPlayerId] || 'İttifaq döyüşçüsü'} izlənilir. Kart oynamaq mümkün deyil.</p>
      ) : null}
      {match ? (
        <p className={styles.waiting} aria-label="Döyüşdəki oyunçu sayı">
          {homeCount}v{awayCount} döyüş · 5v5 masa
        </p>
      ) : null}
      {canProxyTurn && match ? (
        <p role="status" className={styles.waiting}>
          {match.currentTurn === match.offlineOpponentId
            ? 'Offline rəqibin müdafiə kartları avtomatik oynanılır.'
            : `${match.displayNames[match.currentTurn] || 'Komanda yoldaşı'} offline görünür — onun kartları ilə oynayırsan.`}
        </p>
      ) : null}
      {voice}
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
            {last ? (
              <div className={styles.played} aria-label="Oynanmış kart">
                {hideLast || !lastMeta?.image ? (
                  <div className="flex h-full w-full items-center justify-center text-[10px] font-black text-amber-100">
                    {hideLast ? 'Gizli' : lastMeta?.emoji ?? '🃏'}
                  </div>
                ) : (
                  <NextImage unoptimized width={96} height={120} loading="eager" src={lastMeta.image} alt="" />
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
            {outcome}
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
        {controls}
      </div>
    </div>
  );
}
