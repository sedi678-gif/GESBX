import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ARENA_1V1_TURN_DURATION_MS } from './config';
import {
  assertArenaActionAllowed,
  assertArenaTimeoutAllowed,
  assertEnergyUntouched,
  assertStartEnergy,
  assertTurnClock,
  rejectClientEnergyWrite,
} from './policy';
import { matchToArenaView } from './matchView';
import { officialArenaFinishReason } from './completion';
import {
  advanceMatchTurn,
  createMatchSnapshot,
  filledTurnQueue,
  nextFilledSeat,
  remainingTurnSeconds,
} from './turnOrder';

function ids(...values: Array<string | null>): Array<string | null> {
  const next = [...values];
  while (next.length < 5) next.push(null);
  return next;
}

function matchWith(home: Array<string | null>, away: Array<string | null> = ids()) {
  const match = createMatchSnapshot({
    matchId: 'm1',
    createdBy: home.find(Boolean) || 'p1',
    homePlayerIds: ids(...home),
    awayPlayerIds: ids(...away),
    displayNames: {},
    serverNow: 1_000_000,
  });
  const loadouts = Object.fromEntries(Object.keys(match.players).map((playerId) => [playerId, {
    playerId,
    matchId: 'm1',
    cards: [{ cardId: 'ogru', maxUses: 3, used: 0, remaining: 3 }],
  }]));
  return { ...match, loadouts };
}

function turnIds(home: Array<string | null>, steps: number): string[] {
  const seats = filledTurnQueue(ids(...home), ids());
  let seat = seats[0];
  const out = [seat.playerId];
  for (let i = 0; i < steps; i += 1) {
    seat = nextFilledSeat(seats, seat);
    out.push(seat.playerId);
  }
  return out;
}

describe('arena match energy + turn + timer', () => {
  it('TEST 1: 5 oyunçu → sıra Lider → Köməkçi → Kliker → Üzv → Üzv → Lider', () => {
    const order = turnIds(['L', 'H', 'C', 'M1', 'M2'], 5);
    assert.deepEqual(order, ['L', 'H', 'C', 'M1', 'M2', 'L']);
  });

  it('TEST 2: 4 oyunçu → boş slot keçilir', () => {
    const order = turnIds(['L', 'H', 'C', 'M1', null], 4);
    assert.deepEqual(order, ['L', 'H', 'C', 'M1', 'L']);
  });

  it('TEST 3: 3 oyunçu → boş slotlar keçilir', () => {
    const order = turnIds(['L', 'H', 'C', null, null], 3);
    assert.deepEqual(order, ['L', 'H', 'C', 'L']);
  });

  it('TEST 4: 2 oyunçu → yalnız 2 aktiv oyunçu növbələşir', () => {
    const order = turnIds(['L', 'H', null, null, null], 4);
    assert.deepEqual(order, ['L', 'H', 'L', 'H', 'L']);
  });

  it('TEST 5: 1 oyunçu → bütün mövcud rollar həmin oyunçudadır', () => {
    const order = turnIds(['solo', null, null, null, null], 3);
    assert.deepEqual(order, ['solo', 'solo', 'solo', 'solo']);
    const match = matchWith(['solo']);
    assert.equal(Object.keys(match.players).length, 1);
    assert.equal(match.players.solo.role, 'LIDER');
  });

  it('TEST 6: 10 saniyə bitir → server timeout edir və növbəti oyunçuya keçir', () => {
    const match = matchWith(['A', 'B']);
    assert.equal(match.currentTurn, 'A');
    assert.equal(match.turnExpiresAt, match.turnStartedAt + ARENA_1V1_TURN_DURATION_MS);
    assertTurnClock(match);
    assert.throws(() => assertArenaTimeoutAllowed(match, match.turnExpiresAt - 1));
    assert.doesNotThrow(() => assertArenaTimeoutAllowed(match, match.turnExpiresAt));
    const next = advanceMatchTurn(match, match.turnExpiresAt);
    assert.equal(next.currentTurn, 'B');
    assert.equal(next.turnIndex, match.turnIndex + 1);
    assert.equal(next.turnExpiresAt, match.turnExpiresAt + ARENA_1V1_TURN_DURATION_MS);
  });

  it('TEST 7: Player A növbəsində Player B action göndərir → reject', () => {
    const match = matchWith(['A', 'B']);
    assert.throws(
      () =>
        assertArenaActionAllowed({
          match,
          playerId: 'B',
          actionId: 'act-1',
          serverNow: match.turnStartedAt + 100,
        }),
      /REJECT/
    );
  });

  it('TEST 8: Player A eyni action-u iki dəfə göndərir → yalnız biri qəbul', () => {
    const match = matchWith(['A', 'B']);
    const first = assertArenaActionAllowed({
      match,
      playerId: 'A',
      actionId: 'act-1',
      serverNow: match.turnStartedAt + 100,
    });
    assert.equal(first, 'ok');
    const afterFirst = { ...match, lastActionId: 'act-1', lastActionTurnSeq: match.turnSeq };
    const dup = assertArenaActionAllowed({
      match: afterFirst,
      playerId: 'A',
      actionId: 'act-1',
      serverNow: match.turnStartedAt + 200,
    });
    assert.equal(dup, 'duplicate');
    assert.throws(
      () =>
        assertArenaActionAllowed({
          match: afterFirst,
          playerId: 'A',
          actionId: 'act-2',
          serverNow: match.turnStartedAt + 200,
        }),
      /REJECT/
    );
  });

  it('TEST 9: Client saatını dəyişmək timer həqiqətini poza bilməz', () => {
    const match = matchWith(['A']);
    const fakeDeviceNow = match.turnExpiresAt + 60_000;
    const serverNow = match.turnStartedAt + 3_000;
    assert.equal(remainingTurnSeconds(match.turnExpiresAt, serverNow), 7);
    assert.notEqual(remainingTurnSeconds(match.turnExpiresAt, serverNow), remainingTurnSeconds(match.turnExpiresAt, fakeDeviceNow));
    assert.equal(remainingTurnSeconds(match.turnExpiresAt, fakeDeviceNow), 0);
  });

  it('TEST 10: iki client eyni match-də eyni turn və timer görür', () => {
    const match = matchWith(['A', 'B']);
    const serverNow = match.turnStartedAt + 4_000;
    const viewA = matchToArenaView({ match, viewerPlayerId: 'A', serverNow, presence: {} });
    const viewB = matchToArenaView({ match, viewerPlayerId: 'B', serverNow, presence: {} });
    assert.equal(viewA.currentTurn?.playerId, viewB.currentTurn?.playerId);
    assert.equal(viewA.timer.label, viewB.timer.label);
    assert.equal(viewA.timer.label, '6');
  });

  it('TEST 11: 1v1 enerji 35/35, 5v5 enerji 30/30 başlayır', () => {
    const match = matchWith(['A', 'B', 'C']);
    assertStartEnergy(match.players, match.gameMode);
    for (const player of Object.values(match.players)) {
      assert.equal(player.energy, 35);
      assert.equal(player.maxEnergy, 35);
    }
    const allianceMatch = createMatchSnapshot({
      matchId: 'm5', createdBy: 'A', homePlayerIds: ids('A'), awayPlayerIds: ids('B'),
      displayNames: {}, serverNow: 1_000_000, gameMode: '5v5',
    });
    assertStartEnergy(allianceMatch.players, '5v5');
    for (const player of Object.values(allianceMatch.players)) {
      assert.equal(player.energy, 30);
      assert.equal(player.maxEnergy, 30);
    }
  });

  it('TEST 13: 1v1 oyunçulardan biri kart oynaya bilirsə döyüş bitmir', () => {
    const match = matchWith(['A'], ['B']);
    const state = {
      ...match,
      players: {
        ...match.players,
        A: { ...match.players.A, energy: 2 },
        B: { ...match.players.B, energy: 3 },
      },
    };
    assert.equal(officialArenaFinishReason(state), null);
    const finished = {
      ...state,
      players: {
        ...state.players,
        B: { ...state.players.B, energy: 2 },
      },
    };
    assert.equal(officialArenaFinishReason(finished), 'energy_exhausted');
  });

  it('TEST 14: 1v1 növbəsi oynana bilən rəqibə keçir, yoxdursa öz oyunçusu davam edir', () => {
    const match = matchWith(['A'], ['B']);
    const opponentCannotPlay = {
      ...match,
      players: {
        ...match.players,
        B: { ...match.players.B, energy: 2 },
      },
    };
    assert.equal(advanceMatchTurn(opponentCannotPlay, 1_000_100).currentTurn, 'A');
    const currentCannotPlay = {
      ...match,
      players: {
        ...match.players,
        A: { ...match.players.A, energy: 2 },
      },
    };
    assert.equal(advanceMatchTurn(currentCannotPlay, 1_000_100).currentTurn, 'B');
  });

  it('TEST 12: Client energy-ni dəyişməyə cəhd edir → qəbul olunmur', () => {
    const match = matchWith(['A']);
    const tampered = {
      ...match.players,
      A: { ...match.players.A, energy: 29 },
    };
    assert.throws(() => assertEnergyUntouched(match.players, tampered));
    assert.throws(() => rejectClientEnergyWrite());
  });
});
