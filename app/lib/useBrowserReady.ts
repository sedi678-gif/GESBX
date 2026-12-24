'use client';

import { useSyncExternalStore } from 'react';

// The server and the hydration pass cannot access document. The browser
// snapshot becomes available after hydration, without scheduling an effect.
const subscribe = () => () => {};
const browserSnapshot = () => true;
const serverSnapshot = () => false;
export function useBrowserReady() {
  return useSyncExternalStore(subscribe, browserSnapshot, serverSnapshot);
}
