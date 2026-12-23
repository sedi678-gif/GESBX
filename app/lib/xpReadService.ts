import { callSecureApi, callSecureFunction } from './secureFunctions';

// Prefer Firebase Cloud Functions for read calculations. While a Cloud Function
// is unavailable (deployment/permissions), the authenticated API runs the exact
// same shared Firestore transaction. No local XP calculation or client writes.
const unavailableUntil = new Map<string, number>();
export async function readServerXp<TPayload extends Record<string, unknown>, TResult>(
  action: string, path: string, payload: TPayload,
): Promise<TResult> {
  if ((unavailableUntil.get(action) || 0) < Date.now()) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        callSecureFunction<TPayload, TResult>(action, payload),
        new Promise<TResult>((_, reject) => { timer = setTimeout(() => reject(new Error('Firebase callable unavailable')), 6500); }),
      ]);
    } catch (error) {
      unavailableUntil.set(action, Date.now() + 5 * 60_000);
      console.warn('[XP read] Firebase callable unavailable; using authenticated server compatibility endpoint:', action);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return callSecureApi<TPayload, TResult>(path, action, payload);
}
