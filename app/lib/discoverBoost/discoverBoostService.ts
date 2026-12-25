import { collection, onSnapshot, query, where, type Unsubscribe } from 'firebase/firestore';
import { db } from '@/firebase';
import { requireFirebaseAuth } from '@/app/lib/firebaseAuth';
import { callSecureApi } from '@/app/lib/secureFunctions';
import { DISCOVER_BOOST_COLLECTION, type DiscoverBoostOption } from './discoverBoostConfig';

export type DiscoverBoostOptionsResult = {
  isVip: boolean; xpModeEnabled: boolean; options: DiscoverBoostOption[];
};
export type DiscoverBoost = { userId: string; until: number; postId: string | null };
export type DiscoverBoostReceipt = { until: number; xpRemaining: number; durationMs: number; cost: number; postId: string };

export async function fetchDiscoverBoostOptions(userId: string): Promise<DiscoverBoostOptionsResult> {
  if (!/^\d{1,20}$/.test(userId)) throw new Error('Kəşf Boostu üçün profil tələb olunur.');
  await requireFirebaseAuth();
  const result = await callSecureApi<{ userId: string }, DiscoverBoostOptionsResult>(
    '/api/xp?action=getDiscoverBoostOptions', 'getDiscoverBoostOptions', { userId });
  if (!Array.isArray(result.options) || !result.options.length || result.options.some(option =>
    !Number.isSafeInteger(option.durationMs) || option.durationMs <= 0 ||
    !Number.isSafeInteger(option.cost) || option.cost <= 0 || typeof option.label !== 'string')) {
    throw new Error('Boost qiymətləri serverdən düzgün alınmadı.');
  }
  return result;
}
export function remainingDiscoverBoostMs(until: number, now = Date.now()): number {
  return Number.isFinite(until) && until > now ? until - now : 0;
}
export function isDiscoverBoostActive(until: number, now = Date.now()): boolean {
  return remainingDiscoverBoostMs(until, now) > 0;
}
export async function activateDiscoverBoost(userId: string, postId: string, durationMs: number, expectedCost: number, operationId: string): Promise<DiscoverBoostReceipt> {
  if (!/^\d{1,20}$/.test(userId) || !postId) throw new Error('Kəşf Boostu üçün video seçin.');
  await requireFirebaseAuth();
  return callSecureApi('/api/xp?action=purchaseDiscoverBoost', 'purchaseDiscoverBoost',
    { userId, postId, durationMs, expectedCost }, operationId);
}
function mapBoost(documentId: string, raw: Record<string, unknown> | undefined): DiscoverBoost | null {
  const until = Number(raw?.until);
  if (!Number.isFinite(until) || until <= 0) return null;
  const userId = typeof raw?.userId === 'string' ? raw.userId : documentId;
  if (!/^\d{1,20}$/.test(userId)) return null;
  if (typeof raw?.postId !== 'string' || !raw.postId.trim() || raw.postId.includes('/')) return null;
  return { userId, until, postId: raw.postId };
}
// One shared observer of active boosts, instead of scanning every historical
// record separately for the standard and featured feeds.
type Listener = { callback: (boosts: Map<string, DiscoverBoost>) => void; onError?: (error: Error) => void };
const listeners = new Set<Listener>();
let stop: Unsubscribe | null = null;
let latest: Map<string, DiscoverBoost> | null = null;
export function listenDiscoverBoostMap(callback: Listener['callback'], onError?: Listener['onError']): Unsubscribe {
  const listener = { callback, onError };
  listeners.add(listener);
  if (latest) callback(new Map(latest));
  if (!stop) {
    const activeQuery = query(collection(db, DISCOVER_BOOST_COLLECTION), where('until', '>', Date.now()));
    stop = onSnapshot(activeQuery, snapshot => {
      latest = new Map();
      snapshot.forEach(d => {
        const boost = mapBoost(d.id, d.data());
        if (boost && isDiscoverBoostActive(boost.until)) latest!.set(d.id, boost);
      });
      for (const subscriber of listeners) subscriber.callback(new Map(latest));
    }, error => {
      console.error('Kəşf Boost məlumatları oxunmadı:', error);
      for (const subscriber of listeners) subscriber.onError?.(error);
    });
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size) { stop?.(); stop = null; latest = null; }
  };
}
export function listenUserDiscoverBoosts(userId: string, callback: (boosts: DiscoverBoost[]) => void, onError?: (error: Error) => void): Unsubscribe {
  if (!/^\d{1,20}$/.test(userId)) { callback([]); return () => {}; }
  return onSnapshot(query(collection(db, DISCOVER_BOOST_COLLECTION), where('userId', '==', userId)), snapshot => {
    callback(snapshot.docs.flatMap(d => {
      const boost = mapBoost(d.id, d.data());
      return boost && boost.until > Date.now() ? [boost] : [];
    }));
  }, error => { console.error('Kəşf Boost məlumatları oxunmadı:', error); onError?.(error); });
}
