import { ARENA_1V1_CARD_IDS, ARENA_CARD_MAX_USES, ARENA_CARD_ENERGY_COSTS } from '@/app/game/arena/match/catalog';

export const ARENA_DEFENSE_LOADOUT_SIZE = 5;
export const ARENA_DEFENSE_MAX_SEQUENCE = ARENA_DEFENSE_LOADOUT_SIZE * ARENA_CARD_MAX_USES;
export const ARENA_DEFENSE_ENERGY_BUDGET = 35;
export const ARENA_DEFENSE_DEFAULT = ['ogru', 'felaket', 'qutb', 'guzgu', 'duman'] as const;

function isDefenseCard(value: unknown): value is string {
  return typeof value === 'string' && ARENA_1V1_CARD_IDS.includes(value as never);
}

export function arenaDefenseEnergyCost(ids: readonly string[]): number {
  return ids.reduce((sum, id) => sum + (ARENA_CARD_ENERGY_COSTS[id as keyof typeof ARENA_CARD_ENERGY_COSTS] || 0), 0);
}

export function readArenaDefenseLoadout(raw: Record<string, unknown> | null | undefined): string[] {
  if (!raw || !Array.isArray(raw.arenaDefenseLoadout)) return [];
  try {
    return validateArenaDefenseLoadout(raw.arenaDefenseLoadout);
  } catch {
    return [];
  }
}

/** Ordered offline defense script: at most five card types, three uses per type, total official energy <= 35. */
export function validateArenaDefenseLoadout(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > ARENA_DEFENSE_MAX_SEQUENCE) {
    throw new Error(`Müdafiə ardıcıllığı 1–${ARENA_DEFENSE_MAX_SEQUENCE} gediş olmalıdır.`);
  }
  const counts: Record<string, number> = {};
  const ids: string[] = [];
  for (const value of raw) {
    if (!isDefenseCard(value)) throw new Error('1v1 müdafiəsi üçün uyğun olmayan kart seçilib.');
    counts[value] = (counts[value] || 0) + 1;
    if (counts[value] > ARENA_CARD_MAX_USES) {
      throw new Error(`${value} kartı ən çox ${ARENA_CARD_MAX_USES} dəfə seçilə bilər.`);
    }
    if (Object.keys(counts).length > ARENA_DEFENSE_LOADOUT_SIZE) {
      throw new Error(`Ən çox ${ARENA_DEFENSE_LOADOUT_SIZE} fərqli kart növü seçilə bilər.`);
    }
    ids.push(value);
  }
  const energy = arenaDefenseEnergyCost(ids);
  if (energy > ARENA_DEFENSE_ENERGY_BUDGET) {
    throw new Error(`Müdafiə ardıcıllığının enerji xərci ${ARENA_DEFENSE_ENERGY_BUDGET}-dən çox ola bilməz (hazırda ${energy}).`);
  }
  return ids;
}
