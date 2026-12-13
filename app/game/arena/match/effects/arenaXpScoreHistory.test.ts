import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolveArenaCardEffect } from './engine';
import { createMatchSnapshot } from '../turnOrder';

function ids(playerId: string): Array<string | null> {
  return [playerId, null, null, null, null];
}

describe('Arena XP score event history', () => {
  it('keeps alliance practice matches explicitly separate from competitive 1v1', () => {
    const practice = createMatchSnapshot({
      matchId: 'alliance-practice', createdBy: 'A', homePlayerIds: ids('A'),
      awayPlayerIds: ids('B'), serverNow: 1_000_000, gameMode: '1v1', matchType: 'alliance',
    });
    assert.equal(practice.matchType, 'alliance');
  });

  it('keeps all score events and assigns unique IDs beyond the former 120-event cap', () => {
    let match = createMatchSnapshot({
      matchId: 'xp-history-regression',
      createdBy: 'A',
      homePlayerIds: ids('A'),
      awayPlayerIds: ids('B'),
      serverNow: 1_000_000,
      gameMode: '1v1',
    });
    for (let index = 0; index < 125; index += 1) {
      match = resolveArenaCardEffect({
        match,
        playerId: 'A',
        cardId: 'duman',
        actionId: 'xp-event-' + index,
        serverNow: 1_000_100 + index,
        activeUsers: 5,
      }).match;
    }
    const eventIds = match.scoreHistory.map((tick) => tick.id);
    assert.equal(match.scoreHistory.length, 125);
    assert.ok(eventIds.every((id) => typeof id === 'string' && id.length > 0));
    assert.equal(new Set(eventIds).size, 125);
  });
});
