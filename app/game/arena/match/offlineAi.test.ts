import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createMatchSnapshot } from './turnOrder';
import { buildArenaLoadout } from './loadout';
import { chooseOfflineArenaMove } from './offlineAi';
import { arenaDefenseEnergyCost, validateArenaDefenseLoadout } from '../../../lib/arenaDefense/arenaDefenseConfig';
import type { ArenaMatchState } from './types';

function ids(id: string): Array<string | null> {
  return [id, null, null, null, null];
}

function offlineMatch(): ArenaMatchState {
  const base = createMatchSnapshot({
    matchId: 'offline-ai-test',
    createdBy: 'A',
    homePlayerIds: ids('A'),
    awayPlayerIds: ids('B'),
    serverNow: 1_000_000,
    gameMode: '1v1',
    matchType: 'solo_random',
  });
  return {
    ...base,
    offlineOpponentId: 'B',
    currentTurn: 'B',
    turnSeq: 4,
    players: {
      ...base.players,
      A: { ...base.players.A, energy: 35 },
      B: { ...base.players.B, energy: 35 },
    },
    loadouts: {
      A: buildArenaLoadout({ playerId: 'A', matchId: base.matchId, cardIds: ['ogru', 'guzgu', 'qaya', 'duman', 'felaket'] }),
      B: buildArenaLoadout({ playerId: 'B', matchId: base.matchId, cardIds: ['ogru', '2x', 'guzgu', 'duman', 'felaket'] }),
    },
  };
}

describe('offline Arena AI policy', () => {
  it('validates ordered defense sequences with three uses per card and the official energy cap', () => {
    assert.deepEqual(validateArenaDefenseLoadout(['guzgu', 'guzgu', 'guzgu', 'qaya', 'qaya', 'qaya']), ['guzgu', 'guzgu', 'guzgu', 'qaya', 'qaya', 'qaya']);
    assert.throws(() => validateArenaDefenseLoadout(['ogru', 'ogru', 'ogru', 'ogru']));
    assert.deepEqual(
      validateArenaDefenseLoadout(['ogru', 'felaket', 'qutb', 'guzgu', 'duman', 'joker']),
      ['ogru', 'felaket', 'qutb', 'guzgu', 'duman', 'joker'],
    );
    assert.deepEqual(
      validateArenaDefenseLoadout(['ogru', 'felaket', 'qutb', 'guzgu', 'duman', 'sehrbaz', '2x', 'casus']),
      ['ogru', 'felaket', 'qutb', 'guzgu', 'duman', 'sehrbaz', '2x', 'casus'],
    );
    const elevenPlays = ['ogru', 'ogru', 'ogru', 'felaket', 'felaket', 'felaket', 'qutb', 'qutb', 'qutb', 'duman', 'duman'];
    assert.deepEqual(validateArenaDefenseLoadout(elevenPlays), elevenPlays);
    assert.equal(arenaDefenseEnergyCost(elevenPlays), 35);
    assert.throws(() => validateArenaDefenseLoadout([...elevenPlays, 'ogru']));
    assert.throws(() => validateArenaDefenseLoadout(['ogru', 'felaket', 'qutb', 'guzgu', 'duman', 'sehrbaz', '2x', 'casus', 'qaya']));
    assert.throws(() => validateArenaDefenseLoadout(['ogru', 'ogru', 'ogru', 'qaya', 'qaya', 'qaya', 'sehrbaz', 'sehrbaz', 'sehrbaz']));
  });

  it('plays the next card in the saved offline defense order without substituting another card', () => {
    const match = offlineMatch();
    match.offlineDefenseSequence = ['guzgu', 'ogru', 'qaya'];
    const first = chooseOfflineArenaMove(match, 'B');
    assert.deepEqual(first, { cardId: 'guzgu' });
    match.loadouts.B.cards = match.loadouts.B.cards.map((card) =>
      card.cardId === 'guzgu' ? { ...card, used: 1, remaining: 2 } : card
    );
    const second = chooseOfflineArenaMove(match, 'B');
    assert.deepEqual(second, { cardId: 'ogru' });
  });

  it('chooses a legal move from the saved five-card defense deck', () => {
    const match = offlineMatch();
    const move = chooseOfflineArenaMove(match, 'B');
    assert.ok(move);
    assert.ok(match.loadouts.B.cards.some((card) => card.cardId === move.cardId));
  });

  it('obeys a forced replay card rather than choosing another card', () => {
    const match = offlineMatch();
    match.effects.forcedReplay = {
      playerId: 'B',
      cardId: 'duman',
      remaining: 1,
      ownerSide: 'home',
    };
    const move = chooseOfflineArenaMove(match, 'B');
    assert.deepEqual(move, { cardId: 'duman' });
  });

  it('selects only a valid official mode for mode-based cards', () => {
    const match = offlineMatch();
    match.loadouts.B = buildArenaLoadout({
      playerId: 'B',
      matchId: match.matchId,
      cardIds: ['felaket', 'ogru', 'guzgu', 'qaya', 'duman'],
    });
    const move = chooseOfflineArenaMove(match, 'B');
    if (move?.cardId === 'felaket') {
      assert.ok(move.mode === 'earthquake' || move.mode === 'tsunami');
    }
  });
});
