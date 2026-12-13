import { ARENA_1V1_CARD_IDS } from '@/app/game/arena/match/catalog';

export const ARENA_DEFENSE_LOADOUT_SIZE = 5;
export const ARENA_DEFENSE_DEFAULT = ['ogru', 'felaket', 'qutb', 'guzgu', 'duman'] as const;

export function readArenaDefenseLoadout(raw: Record<string, unknown> | null | undefined): string[] {
  if (!raw || !Array.isArray(raw.arenaDefenseLoadout)) return [];
  const ids = raw.arenaDefenseLoadout.filter((value): value is string =>
    typeof value === 'string' && ARENA_1V1_CARD_IDS.includes(value as never)
  );
  return [...new Set(ids)].slice(0, ARENA_DEFENSE_LOADOUT_SIZE);
}

export function validateArenaDefenseLoadout(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length !== ARENA_DEFENSE_LOADOUT_SIZE) {
    throw new Error('Müdafiə üçün dəqiq 5 kart seçilməlidir.');
  }
  const ids = raw.map((value) => {
    if (typeof value !== 'string' || !ARENA_1V1_CARD_IDS.includes(value as never)) {
      throw new Error('1v1 müdafiəsi üçün uyğun olmayan kart seçilib.');
    }
    return value;
  });
  if (new Set(ids).size !== ARENA_DEFENSE_LOADOUT_SIZE) {
    throw new Error('Müdafiə kartları təkrarlana bilməz.');
  }
  return ids;
}
