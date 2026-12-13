export const DISCOVER_BOOST_COLLECTION = 'discover_boosts';

export type DiscoverBoostOption = {
  durationMs: number;
  cost: number;
  label: string;
};

// Fallback display only; the active options and costs are fetched from Firebase.
export const DISCOVER_BOOST_OPTIONS: DiscoverBoostOption[] = [
  { durationMs: 10_000, cost: 100, label: '10 saniyə' },
  { durationMs: 20_000, cost: 200, label: '20 saniyə' },
  { durationMs: 30_000, cost: 300, label: '30 saniyə' },
  { durationMs: 60_000, cost: 600, label: '1 dəqiqə' },
  { durationMs: 120_000, cost: 1_200, label: '2 dəqiqə' },
  { durationMs: 180_000, cost: 1_800, label: '3 dəqiqə' },
  { durationMs: 240_000, cost: 2_400, label: '4 dəqiqə' },
  { durationMs: 300_000, cost: 3_000, label: '5 dəqiqə' },
];

export const DISCOVER_BOOST_MS = DISCOVER_BOOST_OPTIONS[0].durationMs;
export const DISCOVER_BOOST_MAX_MS = DISCOVER_BOOST_OPTIONS[DISCOVER_BOOST_OPTIONS.length - 1].durationMs;

export function formatDiscoverBoostDuration(durationMs: number): string {
  const option = DISCOVER_BOOST_OPTIONS.find((item) => item.durationMs === durationMs);
  return option?.label ?? 'Kəşf boostu';
}
