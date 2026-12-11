'use client';

import { useEffect } from 'react';
import { useUser } from '@/context/UserContext';
import { getAppUserId } from '@/app/lib/userId';
import { registerNativePushDevice } from '@/app/lib/pushNotifications';

export default function PushNotificationsBootstrap() {
  const { userId, user } = useUser();
  const profileId = getAppUserId(userId);

  useEffect(() => {
    if (!user || user.isAnonymous || !/^[0-9]{1,20}$/.test(String(profileId || ''))) return;
    let active = true;
    let retryTimer: number | undefined;
    let attempt = 0;
    let registered = false;
    let registering = false;
    let idleHandle: number | undefined;
    const idleWindow = window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };

    const register = async () => {
      if (!active || registered || registering) return;
      registering = true;
      try {
        const success = await registerNativePushDevice(profileId);
        if (!active) return;
        if (success) { registered = true; return; }
        // A denied permission is a user choice; do not keep prompting.
        console.warn('[GESBX Push] Cihaz qeydiyyatı tamamlanmadı; tətbiq yenidən aktivləşəndə təkrar yoxlanacaq.');
      } catch (error) {
        if (!active) return;
        console.warn('[GESBX Push] Cihaz qeydiyyatı alınmadı:', error);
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
        void register();
      }
    };
    document.addEventListener('visibilitychange', retryOnResume);
    window.addEventListener('focus', retryOnResume);
    // Register the device after the first screen has had time to render.
    if (typeof idleWindow.requestIdleCallback === 'function') {
      idleHandle = idleWindow.requestIdleCallback(() => void register(), { timeout: 3500 });
    } else {
      retryTimer = window.setTimeout(() => void register(), 1800);
    }
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', retryOnResume);
      window.removeEventListener('focus', retryOnResume);
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
      if (idleHandle !== undefined) idleWindow.cancelIdleCallback?.(idleHandle);
    };
  }, [profileId, user?.uid, user?.isAnonymous]);

  return null;
}
