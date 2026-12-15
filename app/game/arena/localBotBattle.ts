import { ARENA_1V1_CARD_IDS, officialArenaCardCost } from './match/catalog';
import { applyArenaCardPlay } from './match/loadout';
import { applyArenaMatchCompletion, officialArenaFinishReason } from './match/completion';
import { advanceMatchTurn, createMatchSnapshot } from './match/turnOrder';
import type { ArenaMatchState } from './match/types';

const HUMAN_ID = 'local-human';
const BOT_ID = 'local-bot';

function pickCards(): string[] {
  const pool = [...ARENA_1V1_CARD_IDS];
  const cards: string[] = [];
  while (cards.length < 5 && pool.length) {
    const index = Math.floor(Math.random() * pool.length);
    cards.push(pool.splice(index, 1)[0]);
  }
  return cards;
}

export function createLocalBotMatch(playerName: string): ArenaMatchState {
  const now = Date.now();
  const match = createMatchSnapshot({
    matchId: `local-preview-${now}`,
    createdBy: HUMAN_ID,
    homePlayerIds: [HUMAN_ID, null, null, null, null],
    awayPlayerIds: [BOT_ID, null, null, null, null],
    displayNames: {
      [HUMAN_ID]: playerName.trim().slice(0, 32) || 'Sən',
      [BOT_ID]: 'AI • Rəqib',
    },
    serverNow: now,
    gameMode: '1v1',
    homeAllianceId: '',
    awayAllianceId: '',
  });
  const makeLoadout = (playerId: string): ArenaMatchState['loadouts'][string] => ({
    playerId,
    matchId: match.matchId,
    cards: pickCards().map((cardId) => ({ cardId, maxUses: 3, used: 0, remaining: 3 })),
  });
  return {
    ...match,
    loadouts: {
      [HUMAN_ID]: makeLoadout(HUMAN_ID),
      [BOT_ID]: makeLoadout(BOT_ID),
    },
  };
}

export function playLocalBotCard(
  match: ArenaMatchState,
  playerId: string,
  cardId: string,
  mode?: 'earthquake' | 'tsunami' | 'fire' | 'ice',
): ArenaMatchState {
  const next = applyArenaCardPlay({
    match,
    playerId,
    cardId,
    actionId: `local-${playerId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    serverNow: Date.now(),
    mode,
    activeUsers: 1,
  });
  return officialArenaFinishReason(next)
    ? applyArenaMatchCompletion(next, Date.now())
    : next;
}

export function playLocalBotTurn(match: ArenaMatchState): ArenaMatchState {
  const playerId = BOT_ID;
  const player = match.players[playerId];
  const loadout = match.loadouts[playerId];
  if (!player || !loadout || match.currentTurn !== playerId || match.status !== 'active') return match;
  const forced = match.effects?.forcedReplay;
  const candidates = loadout.cards.filter((card) =>
    card.remaining > 0
    && player.energy >= officialArenaCardCost(card.cardId)
    && (!forced || forced.playerId !== playerId || forced.cardId === card.cardId)
    && (card.cardId !== '2x' || (match.effects.lastPlayByPlayer[playerId]?.damage ?? 0) > 0)
    && (card.cardId !== 'tikanli' || Boolean(match.effects.lastPlay && match.effects.lastPlay.playerId !== playerId))
  );
  // A deliberately modest opponent: random legal move, not an optimized strategy.
  const shuffled = candidates.sort(() => Math.random() - 0.5);
  for (const card of shuffled) {
    try {
      const mode = card.cardId === 'felaket'
        ? (Math.random() < 0.5 ? 'earthquake' : 'tsunami')
        : card.cardId === 'qutb'
          ? (Math.random() < 0.5 ? 'fire' : 'ice')
          : undefined;
      return playLocalBotCard(match, playerId, card.cardId, mode);
    } catch {
      // Try another legal card if this card's situational effect is unavailable.
    }
  }
  if (officialArenaFinishReason(match)) return applyArenaMatchCompletion(match, Date.now());
  return advanceMatchTurn(match, Date.now());
}

export const LOCAL_ARENA_HUMAN_ID = HUMAN_ID;
export const LOCAL_ARENA_BOT_ID = BOT_ID;
