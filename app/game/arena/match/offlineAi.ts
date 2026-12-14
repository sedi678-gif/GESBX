import type { ArenaMatchState } from './types';
import { officialArenaCardCost } from './catalog';
import { officialArenaDamage, type ArenaCardMode } from './effects/damage';
import { canReflectAttack, qayaCounterOutcome, tikanliReplayAllowed } from './effects/interaction';

export type OfflineArenaMove = { cardId: string; mode?: ArenaCardMode };

const MODE_OPTIONS: Record<string, ArenaCardMode[]> = {
  felaket: ['earthquake', 'tsunami'],
  qutb: ['fire', 'ice'],
};

function stableTieBreak(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 0xffffffff;
}

/**
 * A moderate 1v1 policy: weighs damage-per-energy, counters and energy denial.
 * It deliberately uses the official one-player damage baseline, not hidden
 * profile XP or client-provided opponent statistics.
 */
export function chooseOfflineArenaMove(match: ArenaMatchState, playerId: string): OfflineArenaMove | null {
  const player = match.players[playerId];
  const loadout = match.loadouts[playerId];
  if (!player || !loadout) return null;

  const opponentId = match.homePlayerIds.includes(playerId)
    ? match.awayPlayerIds.find((id): id is string => Boolean(id))
    : match.homePlayerIds.find((id): id is string => Boolean(id));
  if (!opponentId) return null;
  const opponent = match.players[opponentId];
  const opponentLoadout = match.loadouts[opponentId];
  if (!opponent || !opponentLoadout) return null;

  const forced = match.effects.forcedReplay;
  const last = match.effects.lastPlay;
  const previousOwn = match.effects.lastPlayByPlayer[playerId];
  const canCounter = Boolean(last && last.playerId !== playerId && qayaCounterOutcome(last, playerId).cancels);
  const canReflect = Boolean(last && canReflectAttack(last, playerId));
  const canReplay = Boolean(
    last && last.playerId !== playerId
    && tikanliReplayAllowed({
      lastCounterOk: match.effects.lastCounterOk,
      countered: match.effects.countered,
      forcedReplay: match.effects.forcedReplay,
      lastPlay: last,
    })
    && opponentLoadout.cards.some((card) =>
      card.cardId === last.cardId
      && card.remaining > 0
      && opponent.energy >= officialArenaCardCost(card.cardId)
    )
  );

  const behind = match.sideScores[player.side] < match.sideScores[player.side === 'home' ? 'away' : 'home'];
  const candidates: Array<{ move: OfflineArenaMove; value: number; tie: number }> = [];
  const defenseSequence = Array.isArray(match.offlineDefenseSequence)
    ? match.offlineDefenseSequence
    : [];
  const defenseStep = loadout.cards.reduce((sum, card) => sum + card.used, 0);
  const requiredDefenseCard = defenseSequence.length ? defenseSequence[defenseStep] : undefined;

  // Offline defense follows the owner's saved order exactly. The AI may still
  // choose a legal mode for a mode-based card, but it cannot substitute a card.
  if (defenseSequence.length && !requiredDefenseCard) return null;

  for (const card of loadout.cards) {
    if (requiredDefenseCard && card.cardId !== requiredDefenseCard) continue;
    const cost = officialArenaCardCost(card.cardId);
    if (card.remaining <= 0 || player.energy < cost) continue;
    if (forced && forced.playerId === playerId && forced.cardId !== card.cardId) continue;
    const modes = MODE_OPTIONS[card.cardId] ?? [undefined];
    for (const mode of modes) {
      const damage = officialArenaDamage({
        cardId: card.cardId,
        mode: mode ?? null,
        activeUsers: 1,
      });
      const efficiency = damage > 0 ? (damage / Math.max(1, cost)) : 0;
      let utility = damage * (behind ? 1.08 : 0.94) + efficiency * 1.8;

      if (card.cardId === 'ogru') utility += damage * 0.16;
      if (card.cardId === '2x' && previousOwn && previousOwn.damage > 0 && !previousOwn.cancelled) {
        utility += previousOwn.damage * 0.9;
      }
      if (card.cardId === 'qaya' && canCounter && last) utility += last.damage * 0.92 + 7;
      if (card.cardId === 'guzgu' && canReflect && last) utility += last.damage * 0.88 + 6;
      if (card.cardId === 'tikanli' && canReplay && last) utility += Math.max(8, last.damage * 0.58);
      if (card.cardId === 'felaket' && mode === 'tsunami') {
        utility += opponent.energy >= 8 ? 12 : opponent.energy > 0 ? 7 : 0;
      }
      if (card.cardId === 'qutb' && mode === 'ice') {
        utility += opponent.energy >= 6 ? 10 : opponent.energy > 0 ? 5 : 0;
      }
      if (card.cardId === 'duman' && !match.effects.pendingHideNext) utility += 4;
      if (card.cardId === 'sehrbaz') utility += 3;
      if (card.cardId === 'casus') utility += 2.5;
      if (card.cardId === 'joker') {
        const copyValues = opponentLoadout.cards
          .filter((other) => other.cardId !== 'joker' && other.remaining > 0)
          .map((other) => officialArenaDamage({ cardId: other.cardId, activeUsers: 1 }));
        utility += copyValues.length ? copyValues.reduce((sum, value) => sum + value, 0) / copyValues.length * 0.45 : 0;
      }

      // Keep some energy in reserve instead of spending every high-cost card
      // immediately; this gives the offline opponent a human-like average pace.
      utility -= cost * 0.45;
      const move = mode ? { cardId: card.cardId, mode } : { cardId: card.cardId };
      candidates.push({
        move,
        value: utility,
        tie: stableTieBreak(`${match.matchId}:${match.turnSeq}:${card.cardId}:${mode || 'base'}`),
      });
    }
  }

  candidates.sort((a, b) => b.value - a.value || b.tie - a.tie);
  if (!candidates.length) return null;

  // A moderate AI sometimes takes the runner-up when its value is close,
  // avoiding a perfectly deterministic "always strongest card" pattern.
  const best = candidates[0];
  const second = candidates[1];
  const variation = stableTieBreak(`${match.matchId}:${match.turnSeq}:average-ai`);
  if (second && best.value > 0 && second.value >= best.value * 0.88 && variation < 0.28) {
    return second.move;
  }
  return best.move;
}
