import type { User } from 'firebase/auth';
import { apiBaseUrl, auth, db } from '@/firebase';
import { collection, getDocsFromCache, getDocsFromServer, limit, query, where } from 'firebase/firestore';
import { withTimeout } from './firebaseAuth';

type OwnedProfile = {id: string; firebaseUid: string; [field: string]: unknown};
type Recovery = {status: 'missing'} | {status: 'found'; profile: OwnedProfile};
const pending = new Map<string, Promise<Recovery>>();

let quotaUntil = 0;

function isOwned(profile: unknown, uid: string): profile is OwnedProfile {
  if (!profile || typeof profile !== 'object') return false;
  const data = profile as Record<string, unknown>;
  return data.firebaseUid === uid && typeof data.id === 'string' && /^\d{1,20}$/.test(data.id);
}

export function recoverOwnProfile(user: User): Promise<Recovery> {
  if (Date.now() < quotaUntil) return Promise.reject(new Error('FIRESTORE_QUOTA_EXCEEDED'));
  const existing = pending.get(user.uid);
  if (existing) return existing;
  const request = (async (): Promise<Recovery> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const token = await withTimeout(user.getIdToken(), 5000, 'PROFILE_AUTH_TIMEOUT');
      const response = await fetch(apiBaseUrl + '/api/complete-profile-registration?operation=restoreProfile', {
        method: 'POST', headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
        body: '{}', signal: controller.signal,
      });
      const data = await response.json();
      if (response.ok && data.status === 'found' && isOwned(data.profile, user.uid)) return data;
      if (response.ok && data.status === 'missing') return {status: 'missing'};
      if (data.error === 'FIRESTORE_QUOTA_EXCEEDED') {
        quotaUntil = Date.now() + 60000;
        throw Object.assign(new Error(data.error), { definitive: true });
      }
      if (response.status < 500) throw Object.assign(new Error('PROFILE_' + (data.error || 'UNAVAILABLE')), { definitive: true });
      throw new Error('PROFILE_SERVER_UNAVAILABLE');
    } catch (error) {
      if ((error as {definitive?: boolean})?.definitive) throw error;
      // If the backend is unreachable, Firestore may still return the existing
      // profile. An empty fallback query cannot authorize registration.
      const snapshot = await withTimeout(getDocsFromServer(query(collection(db, 'users'), where('firebaseUid','==',user.uid),limit(2))), 5000, 'PROFILE_TIMEOUT');
      if (snapshot.docs.length === 1) {
        const profile = {...snapshot.docs[0].data(), id:snapshot.docs[0].id};
        if (isOwned(profile, user.uid)) return {status:'found', profile};
      }
      throw new Error('PROFILE_UNAVAILABLE');
    } finally { clearTimeout(timeout); }
  })().then(result => {
    if (auth.currentUser?.uid !== user.uid) throw new Error('PROFILE_SESSION_CHANGED');
    return result;
  });
  pending.set(user.uid, request);
  void request.finally(() => { if (pending.get(user.uid) === request) pending.delete(user.uid); }).catch(() => {});
  return request;
}

export async function cachedOwnProfile(uid: string) {
  const result = await getDocsFromCache(query(collection(db, 'users'), where('firebaseUid', '==', uid), limit(2)));
  if (result.size !== 1 || auth.currentUser?.uid !== uid) return null;
  const record = result.docs[0];
  return {...record.data(), id: record.id};
}
