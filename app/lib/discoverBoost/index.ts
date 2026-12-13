export type { DiscoverBoostOption } from './discoverBoostConfig';
export type { DiscoverBoostOptionsResult } from './discoverBoostService';

export {
  DISCOVER_BOOST_COLLECTION,
  DISCOVER_BOOST_OPTIONS,
  DISCOVER_BOOST_MS,
  DISCOVER_BOOST_MAX_MS,
  formatDiscoverBoostDuration,
} from './discoverBoostConfig';

export {
  activateDiscoverBoost,
  fetchDiscoverBoostOptions,
  isDiscoverBoostActive,
  listenDiscoverBoostMap,
  listenUserDiscoverBoost,
  remainingDiscoverBoostMs,
} from './discoverBoostService';
