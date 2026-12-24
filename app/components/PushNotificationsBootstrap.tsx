'use client';

import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { useUser } from '@/context/UserContext';
import { getAppUserId } from '@/app/lib/userId';
import { registerNativePushDevice } from '@/app/lib/pushNotifications';

export default function PushNotificationsBootstrap() {
  const { userId, user, authReady } = useUser();
  const profileId = getAppUserId(userId);

  const signedIn = Boolean(user);
  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android' || !authReady || !signedIn || !/^[0-9]{1,20}$/.test(String(profileId || ''))) return;
    let active = true;
    let retryTimer: number | undefined;
    let attempt = 0;
    let firstAttempt = true;
    let retryAfter = 0;
    let registering = false;

    const register = async (requestPermission = false) => {
      if (!active || registering || Date.now() < retryAfter || (!requestPermission && document.visibilityState === 'hidden')) return;
      registering = true;
      const askPermission = firstAttempt || requestPermission;
      firstAttempt = false;
      try {
        const success = await registerNativePushDevice(profileId, { requestPermission: askPermission });
        if (!active) return;
        attempt = 0;
        retryAfter = Date.now() + 15_000;
        if (success) return;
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
        if (reason.includes('FIRESTORE_QUOTA_EXCEEDED')) {
          retryAfter = Date.now() + 5 * 60_000;
          return;
        }
        if (attempt < 3) {
          attempt += 1;
          if (retryTimer !== undefined) window.clearTimeout(retryTimer);
          retryTimer = window.setTimeout(() => void register(), attempt * 2500);
        }
      } finally {
        registering = false;
      }
    };

    const retryOnResume = () => {
      if (document.visibilityState === 'visible') {
        attempt = 0;
        void register(false);
      }
    };
    document.addEventListener('visibilitychange', retryOnResume);
    window.addEventListener('focus', retryOnResume);
    window.addEventListener('pageshow', retryOnResume);
    window.addEventListener('online', retryOnResume);
    // Let Firebase Auth restore the linked profile and the first screen render
    // before requesting the current FCM token and syncing it to the backend.
    void register();
    const periodic = window.setInterval(() => void register(), 60_000);
    return () => {
      active = false;
      window.clearInterval(periodic);
      document.removeEventListener('visibilitychange', retryOnResume);
      window.removeEventListener('focus', retryOnResume);
      window.removeEventListener('pageshow', retryOnResume);
      window.removeEventListener('online', retryOnResume);
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [profileId, authReady, signedIn, user?.uid, user?.isAnonymous]);

  return null;
}
