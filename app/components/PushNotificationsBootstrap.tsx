'use client';

import { useEffect } from 'react';
import { useUser } from '@/context/UserContext';
import { getAppUserId } from '@/app/lib/userId';
import { registerNativePushDevice } from '@/app/lib/pushNotifications';

export default function PushNotificationsBootstrap() {
  const { userId, user } = useUser();
  const profileId = getAppUserId(userId);

  useEffect(() => {
    if (!user || user.isAnonymous || !/^\d{1,20}$/.test(String(profileId || ''))) return;
    let active = true;
    void registerNativePushDevice(profileId).then((registered) => {
      if (active && !registered) console.info('[GESBX Push] Bildiriş icazəsi verilməyib və ya native push mövcud deyil.');
    }).catch((error) => {
      if (active) console.warn('[GESBX Push] Cihaz qeydiyyatı alınmadı:', error);
    });
    return () => { active = false; };
  }, [profileId, user?.uid, user?.isAnonymous]);

  return null;
}
