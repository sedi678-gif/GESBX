'use client';

import { useEffect } from 'react';
import { useUser } from '@/context/UserContext';
import { getAppUserId } from '@/app/lib/userId';
import { registerNativePushDevice } from '@/app/lib/pushNotifications';

export default function PushNotificationsBootstrap() {
  const { userId, user } = useUser();
  const profileId = getAppUserId(userId);

  useEffect(() => {
    if (!user || user.isAnonymous || !/^\\d{1,20}$/.test(String(profileId || ''))) return;
    let active = true;
    let retryTimer: ReturnType<typeof window.setTimeout> | undefined;
    let attempt = 0;

    const register = async () => {
      try {
        const registered = await registerNativePushDevice(profileId);
        if (!active || registered) return;
        // A denied permission is a user choice; do not keep prompting.
        console.info('[GESBX Push] Bildiriş icazəsi verilməyib və ya native push mövcud deyil.');
      } catch (error) {
        if (!active) return;
        console.warn('[GESBX Push] Cihaz qeydiyyatı alınmadı:', error);
        if (attempt < 3) {
          attempt += 1;
          retryTimer = window.setTimeout(() => void register(), attempt * 2500);
        }
      }
    };

    void register();
    return () => {
      active = false;
      if (retryTimer !== undefined) window.clearTimeout(retryTimer);
    };
  }, [profileId, user?.uid, user?.isAnonymous]);

  return null;
}
