'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useUser } from '@/context/UserContext';
import { getAppUserId } from '@/app/lib/userId';
import { AppNotification, fetchNotificationInbox, markNotificationsRead } from '@/app/lib/pushNotifications';

const iconFor = (type: string) => ({
  follow: '👤', like: '❤️', comment: '💬', message: '✉️', call: '📞',
}[type] || '🔔');

export default function NotificationsPage() {
  const router = useRouter();
  const { userId } = useUser();
  const profileId = getAppUserId(userId);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!profileId || !/^\d{1,20}$/.test(profileId)) {
      setItems([]);
      setLoading(false);
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        const notifications = await fetchNotificationInbox(profileId);
        if (active) setItems(notifications);
      } catch (error) {
        if (active) console.error('[Notifications] list failed:', error);
      } finally {
        if (active) setLoading(false);
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [profileId]);

  const markAllRead = async () => {
    if (!profileId) return;
    const unreadIds = items.filter((item) => !item.read).map((item) => item.id);
    await markNotificationsRead(profileId, unreadIds);
    setItems((current) => current.map((item) => ({ ...item, read: true })));
  };

  const openItem = async (item: AppNotification) => {
    if (profileId && !item.read) {
      await markNotificationsRead(profileId, [item.id]);
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, read: true } : entry));
    }
    const route = typeof item.route === 'string' && item.route.startsWith('/') ? item.route : '/notifications';
    router.push(route);
  };

  return (
    <main style={{ minHeight: '100dvh', padding: 'calc(env(safe-area-inset-top, 0px) + 18px) 14px 100px', color: 'var(--foreground, #f8fafc)', background: 'var(--background, #020617)' }}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 18 }}>
        <button type="button" aria-label="Profilə qayıt" onClick={() => router.push('/profile')} style={{ flex: '0 0 40px', width: 40, height: 40, borderRadius: 12, border: '1px solid rgba(148,163,184,.25)', background: 'rgba(148,163,184,.1)', color: 'inherit', fontSize: 22 }}>←</button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ fontSize: 24, fontWeight: 800, margin: 0 }}>Bildirişlər</h1>
          <p style={{ opacity: .65, fontSize: 13, margin: '5px 0 0' }}>İzləyicilər, bəyənmələr, rəylər, mesajlar və zənglər</p>
        </div>
        <button onClick={() => void markAllRead()} style={{ border: 0, borderRadius: 12, padding: '9px 12px', background: '#0e7490', color: 'white', fontWeight: 700 }}>Hamısını oxu</button>
      </header>
      {loading ? <p style={{ opacity: .7 }}>Yüklənir…</p> : items.length === 0 ? <div style={{ padding: 24, textAlign: 'center', borderRadius: 18, background: 'rgba(148,163,184,.08)' }}>Hələ bildiriş yoxdur.</div> : (
        <div style={{ display: 'grid', gap: 9 }}>
          {items.map((item) => (
            <button key={item.id} onClick={() => void openItem(item)} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, textAlign: 'left', width: '100%', padding: 14, borderRadius: 16, border: '1px solid rgba(148,163,184,.16)', background: item.read ? 'rgba(148,163,184,.06)' : 'rgba(8,145,178,.14)', color: 'inherit' }}>
              <span style={{ width: 42, height: 42, flex: '0 0 42px', borderRadius: 14, display: 'grid', placeItems: 'center', background: 'rgba(148,163,184,.14)', fontSize: 20 }}>{iconFor(item.type)}</span>
              <span style={{ minWidth: 0, flex: 1 }}>
                <strong style={{ display: 'block', fontSize: 14 }}>{item.title}</strong>
                <span style={{ display: 'block', opacity: .8, fontSize: 13, marginTop: 4 }}>{item.body}</span>
                <span style={{ display: 'block', opacity: .5, fontSize: 11, marginTop: 6 }}>{new Date(item.createdAt).toLocaleString('az-AZ')}</span>
              </span>
              {!item.read && <span style={{ width: 8, height: 8, borderRadius: 99, background: '#22d3ee', marginTop: 6 }} />}
            </button>
          ))}
        </div>
      )}
    </main>
  );
}
