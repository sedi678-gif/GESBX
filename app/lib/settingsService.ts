import { doc, onSnapshot, setDoc, Unsubscribe, addDoc, collection } from 'firebase/firestore';
import { db } from '@/firebase';
import { AppLanguage, DEFAULT_SETTINGS, UserSettings, SettingsPatch, mergeSettings, applySettingsPatch } from './settingsTypes';

const CACHE_KEY = 'gesbx_user_settings_v1';

export function getCachedSettings(userId: string): UserSettings | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${CACHE_KEY}_${userId}`);
    return raw ? mergeSettings(userId, JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function cacheSettings(settings: UserSettings) {
  if (typeof window === 'undefined') return;
  try { localStorage.setItem(`${CACHE_KEY}_${settings.userId}`, JSON.stringify(settings)); } catch { /* device storage may be unavailable */ }
}

export function listenUserSettings(
  userId: string,
  callback: (settings: UserSettings) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const cached = getCachedSettings(userId);
  if (cached) callback(cached);

  const ref = doc(db, 'user_settings', userId);
  return onSnapshot(ref, { includeMetadataChanges: true }, (snap) => {
    if (snap.metadata.hasPendingWrites) return;
    if (snap.exists()) {
      const data = mergeSettings(userId, snap.data());
      cacheSettings(data);
      callback(data);
    } else {
      const defaults = DEFAULT_SETTINGS(userId);
      cacheSettings(defaults);
      callback(defaults);
    }
  }, onError);
}

export async function saveUserSettings(
  userId: string,
  patch: SettingsPatch
): Promise<void> {
  const ref = doc(db, 'user_settings', userId);
  const next = { ...patch, userId, updatedAt: Date.now() };
  await setDoc(ref, next, { merge: true });
  const cached = getCachedSettings(userId) || DEFAULT_SETTINGS(userId);
  cacheSettings(applySettingsPatch(cached, patch));
}

export async function setUserLanguage(userId: string, language: AppLanguage): Promise<void> {
  await saveUserSettings(userId, { language });
}

export async function submitFeedback(payload: {
  userId: string;
  text: string;
  category?: string;
}): Promise<void> {
  await addDoc(collection(db, 'feedback'), {
    ...payload,
    createdAt: Date.now(),
  });
}

export async function submitSupportRequest(payload: {
  userId: string;
  subject: string;
  message: string;
}): Promise<void> {
  await addDoc(collection(db, 'support_requests'), {
    ...payload,
    status: 'open',
    createdAt: Date.now(),
  });
}
