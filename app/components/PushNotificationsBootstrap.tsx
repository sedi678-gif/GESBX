'use client';

import { useEffect } from 'react';
import { useUser } from '@/context/UserContext';
import { getAppUserId } from '@/app/lib/userId';
import { registerNativePushDevice } from '@/app/lib/pushNotifications';

export default function PushNotificationsBootstrap() {
  const { userId, user } = useUser();
  const profileId = getAppUserId(userId);

  useEffect(() => {
    if (!user || !/^[0-9]{1,20}$/.test(String(profileId || ''))) return;
    let active = true;
    let retryTimer: number | undefined;
    let attempt = 0;
    let registered = false;
    let registering = false;

    const register = async (requestPermission = false) => {
      if (!active || registered || registering) return;
      registering = true;
      try {
        const success = await registerNativePushDevice(profileId, { requestPermission });
        if (!active) return;
        if (success) { registered = true; return; }
        // Permission is checked without prompting on resume. If the user later
        // enables notifications in Android Settings, the next resume registers
        // the same FCM token as enabled.
        console.warn('[GESBX Push] Bildiriş icazəsi bağlıdır və ya cihaz qeydiyyatı tamamlanmayıb.');
      } catch (error) {
        if (!active) return;
        console.warn('[GESBX Push] Cihaz qeydiyyatı alınmadı:', error);
        const reason = error instanceof Error ? error.message : String(error);
        // A quota failure is a project-level block, not a transient device issue.
        // Retrying it here would multiply Firestore writes while the project is throttled.
        if (reason.includes('FIRESTORE_QUOTA_EXCEEDED')) return;
        if (attempt < 3) {
          attempt += 1;
          retryTimer = window.setTimeout(() => void register(), attempt * 2500);
        }
      } finally {
        registering = false;
      }
    };

    const retryOnResume = () => {
      if (document.visibilityState === 'visible') {
        attempt = 0;
        registered = false;
        void register(false);
      }
    };
    document.addEventListener('visibilitychange', retryOnResume);
    window.addEventListener('focus', retryOnResume);
    window.addEventListener('pageshow', retryOnResume);
    window.addEventListener('online', retryOnResume);
    // Let Firebase Auth restore the linked profile and the first screen render
    // before requesting the current FCM token and syncing it to the backend.
    retryTimer = window.setTimeout(() => void register(true), 1800);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', retryOnResume);
      window.removeEventListener('focus', retryOnResume);
      window.removeEventListener('pageshow', retryOnResume);
      window.removeEventListener('online', retryOnResume);
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [profileId, user?.uid, user?.isAnonymous]);

  return null;
}
