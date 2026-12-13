export type { DiscoverBoostOption } from './discoverBoostConfig';

export {
  DISCOVER_BOOST_COLLECTION,
  DISCOVER_BOOST_OPTIONS,
  DISCOVER_BOOST_MS,
  DISCOVER_BOOST_MAX_MS,
  formatDiscoverBoostDuration,
} from './discoverBoostConfig';

export {
  activateDiscoverBoost,
  isDiscoverBoostActive,
  listenDiscoverBoostMap,
  listenUserDiscoverBoost,
  remainingDiscoverBoostMs,
} from './discoverBoostService';
