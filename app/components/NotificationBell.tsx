'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useUser } from '@/context/UserContext';
import { getAppUserId } from '@/app/lib/userId';
import { fetchNotificationInbox } from '@/app/lib/pushNotifications';

export default function NotificationBell() {
  const { userId } = useUser();
  const profileId = getAppUserId(userId);
  if (!profileId || !/^\d{1,20}$/.test(profileId)) return null;
  return <AccountNotificationBell key={profileId} profileId={profileId} />;
}

function AccountNotificationBell({ profileId }: { profileId: string }) {
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!profileId || !/^\d{1,20}$/.test(profileId)) {
      return;
    }
    let active = true;
    let refreshing = false;
    let retryAfter = 0;
    const refresh = async () => {
      if (refreshing || document.visibilityState === 'hidden' || Date.now() < retryAfter) return;
      refreshing = true;
      try {
        const notifications = await fetchNotificationInbox(profileId);
        if (active) setUnread(notifications.filter((item) => item.read !== true).length);
      } catch (error) {
        if (String(error).includes('FIRESTORE_QUOTA_EXCEEDED')) retryAfter = Date.now() + 5 * 60_000;
        if (active) console.warn('[Notifications] unread badge unavailable:', error);
      } finally {
        refreshing = false;
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 60_000);
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [profileId]);

  if (!profileId || !/^\d{1,20}$/.test(profileId)) return null;

  return (
    <Link
      href="/notifications"
      aria-label={unread ? `Bildirişlər, ${unread} oxunmamış` : 'Bildirişlər'}
      style={{
        position: 'relative', flex: '0 0 38px', width: 38, height: 38, borderRadius: 12,
        display: 'grid', placeItems: 'center', color: '#ffffff',
        background: 'linear-gradient(115deg, rgba(8,145,178,.96) 0%, #4f46e5 55%, #7c3aed 100%)', border: '1px solid rgba(103,232,249,.52)',
        boxShadow: '0 4px 15px rgba(34,211,238,.18), 0 0 14px rgba(124,58,237,.2)', textDecoration: 'none',
        backdropFilter: 'blur(14px)',
      }}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
        <path d="M10 21h4" />
      </svg>
      {unread > 0 && <span style={{ position: 'absolute', top: -4, right: -4, minWidth: 18, height: 18, padding: '0 4px', borderRadius: 99, background: '#ef4444', color: '#fff', fontSize: 10, fontWeight: 800, display: 'grid', placeItems: 'center' }}>{unread > 99 ? '99+' : unread}</span>}
    </Link>
  );
}
