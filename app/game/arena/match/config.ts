export const ARENA_MATCH_COLLECTION = 'arena_matches';
export const ARENA_PRESENCE_COLLECTION = 'presence';

export const ARENA_ENERGY_START = 30;
export const ARENA_ENERGY_MAX = 30;
export const ARENA_1V1_ENERGY_START = 35;
export const ARENA_1V1_ENERGY_MAX = 35;

export function arenaEnergyStartForMode(mode: '1v1' | '5v5'): number {
  return mode === '1v1' ? ARENA_1V1_ENERGY_START : ARENA_ENERGY_START;
}

export function arenaEnergyMaxForMode(mode: '1v1' | '5v5'): number {
  return mode === '1v1' ? ARENA_1V1_ENERGY_MAX : ARENA_ENERGY_MAX;
}
export const ARENA_TURN_DURATION_MS = 15_000;
export const ARENA_1V1_TURN_DURATION_MS = 10_000;

export function arenaTurnDurationForMode(mode: '1v1' | '5v5'): number {
  return mode === '1v1' ? ARENA_1V1_TURN_DURATION_MS : ARENA_TURN_DURATION_MS;
}
export const ARENA_SLOT_COUNT = 5;

export const ARENA_TURN_ROLES = ['LIDER', 'HELP_LIDER', 'CLICKER', 'MEMBER', 'MEMBER'] as const;
export type ArenaTurnRole = (typeof ARENA_TURN_ROLES)[number];
