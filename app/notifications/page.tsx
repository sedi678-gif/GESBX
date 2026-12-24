'use client';

import NextImage from 'next/image';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useUser } from '@/context/UserContext';
import { getAppUserId } from '@/app/lib/userId';
import { AppNotification, fetchNotificationInbox, markNotificationsRead } from '@/app/lib/pushNotifications';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/firebase';

function hasExpired(timestamp: number) { return Number.isFinite(timestamp) && timestamp > 0 && timestamp <= Date.now(); }

function NotificationIcon({ type }: { type: string }) {
  const id = `notif-${type.replace(/[^a-z0-9]/gi, '')}`;
  return (
    <svg data-neon-gradient="true" width="25" height="25" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="5" y1="6" x2="59" y2="58">
          <stop stopColor="#38BDF8" /><stop offset=".52" stopColor="#818CF8" /><stop offset="1" stopColor="#EC4899" />
          <animateTransform attributeName="gradientTransform" type="rotate" from="0 32 32" to="360 32 32" dur="3.2s" repeatCount="indefinite" />
        </linearGradient>
      </defs>
      <g stroke={`url(#${id})`} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
        {type === 'like' || type === 'comment_like' ? (
          <path d="M32 54 10.8 33.5C-1 21.8 15.2 5.2 27 16.8L32 21.8l5-5C48.8 5.2 65 21.8 53.2 33.5L32 54Z" fill={`url(#${id})`} fillOpacity=".62" />
        ) : type === 'comment' ? (
          <><path d="M54 29c0 13-10 23-23 23-4.2 0-8.1-1.1-11.5-3.1L8 53l3.5-11.2A22.8 22.8 0 0 1 8 29C8 16.3 18.3 6 31 6s23 10.3 23 23Z" fill={`url(#${id})`} fillOpacity=".4" /><path d="M21 29h.1M31 29h.1M41 29h.1" strokeWidth="6" /></>
        ) : type === 'follow' ? (
          <><circle cx="25" cy="21" r="11" fill={`url(#${id})`} fillOpacity=".42" /><path d="M5 55c1-11 9-17 20-17s19 6 20 17M49 19v18M40 28h18" /></>
        ) : (
          <><path d="M18 25a14 14 0 0 1 28 0c0 16 7 17 7 21H11c0-4 7-5 7-21Z" fill={`url(#${id})`} fillOpacity=".38" /><path d="M27 54h10" /></>
        )}
      </g>
    </svg>
  );
}

export default function NotificationsPage() {
  const { userId } = useUser();
  const profileId = getAppUserId(userId);
  return <NotificationInbox key={profileId} profileId={profileId} />;
}

function NotificationInbox({ profileId }: { profileId: string }) {
  const router = useRouter();
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(/^\d{1,20}$/.test(profileId));
  const [expiredItem, setExpiredItem] = useState<AppNotification | null>(null);

  useEffect(() => {
    if (!profileId || !/^\d{1,20}$/.test(profileId)) {
      return;
    }
    let active = true;
    let loadingRequest = false;
    const refresh = async () => {
      if (loadingRequest || document.visibilityState === 'hidden') return;
      loadingRequest = true;
      try {
        const notifications = await fetchNotificationInbox(profileId);
        if (active) setItems(notifications);
      } catch (error) {
        if (active) console.error('[Notifications] list failed:', error);
      } finally {
        loadingRequest = false;
        if (active) setLoading(false);
      }
    };
    void refresh();
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      active = false;
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [profileId]);

  const markAllRead = async () => {
    if (!profileId) return;
    const unreadIds = items.filter((item) => !item.read).map((item) => item.id);
    await markNotificationsRead(profileId, unreadIds);
    setItems((current) => current.map((item) => ({ ...item, read: true })));
  };

  const openItem = async (item: AppNotification) => {
    // Read status is best-effort; navigation must not depend on it.
    if (profileId && !item.read) {
      setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, read: true } : entry));
      void markNotificationsRead(profileId, [item.id]).catch((error) => {
        console.warn('[Notifications] mark-read failed; continuing navigation.', error);
      });
    }

    const isPostActivity = ['like', 'comment', 'comment_like'].includes(item.type);
    if (isPostActivity) {
      let postId = typeof item.postId === 'string' ? item.postId : '';

      // Legacy post likes stored the post ID in targetId.
      if (!postId && item.type === 'like' && typeof item.targetId === 'string') {
        postId = item.targetId;
      }

      // Legacy comment and comment-like notifications stored only commentId.
      // Resolve that comment to its parent post so the user still lands on the
      // exact video/photo instead of the profile's top.
      if (!postId && (item.type === 'comment' || item.type === 'comment_like')
        && typeof item.targetId === 'string' && item.targetId) {
        try {
          const commentSnap = await getDoc(doc(db, 'post_comments', item.targetId));
          if (commentSnap.exists()) postId = String(commentSnap.data()?.postId || '');
        } catch (error) {
          console.warn('[Notifications] legacy comment target lookup failed:', error);
        }
      }

      if (postId) {
        try {
          const postSnap = await getDoc(doc(db, 'posts', postId));
          const postData = postSnap.exists() ? postSnap.data() : null;
          const expiresAt = Number(postData?.expiresAt ?? item.postExpiresAt ?? 0);
          if (hasExpired(expiresAt)) {
            setExpiredItem(item);
            return;
          }
          if (!postSnap.exists()) {
            window.alert('Bu paylaşım artıq mövcud deyil.');
            return;
          }
          const params = new URLSearchParams({ post: postId });
          if (item.type === 'comment' || item.type === 'comment_like') params.set('comments', '1');
          router.push(`/profile?${params.toString()}`);
          return;
        } catch (error) {
          console.warn('[Notifications] post availability lookup failed:', error);
          window.alert('Paylaşımın vəziyyətini yoxlamaq mümkün olmadı. Yenidən cəhd edin.');
          return;
        }
      }

      window.alert('Bu paylaşım artıq mövcud deyil və ya bildirişdə paylaşım məlumatı tapılmadı.');
      return;
    }

    const route = typeof item.route === 'string' && item.route.startsWith('/') ? item.route : '/notifications';
    router.push(route);
  };

  return (
    <main style={{ minHeight: '100dvh', padding: 'calc(env(safe-area-inset-top, 0px) + 18px) 14px 100px', color: 'var(--foreground, #f8fafc)', background: 'var(--background, #020617)' }}>
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 18 }}>
        <button type="button" aria-label="Profilə qayıt" onClick={() => router.push('/profile')} style={{ flex: '0 0 40px', width: 40, height: 40, display: 'grid', placeItems: 'center', padding: 0, borderRadius: 12, border: '1px solid rgba(167,139,250,.72)', background: 'linear-gradient(145deg, rgba(91,33,182,.96), rgba(49,46,129,.97))', color: '#fff', cursor: 'pointer', boxShadow: '0 4px 16px rgba(76,29,149,.38), inset 0 1px 0 rgba(255,255,255,.16)' }}><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5" /><path d="m12 5-7 7 7 7" /></svg></button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ fontSize: 24, fontWeight: 800, margin: 0 }}>Bildirişlər</h1>
          <p style={{ opacity: .65, fontSize: 13, margin: '5px 0 0' }}>İzləyicilər, bəyənmələr, rəylər və rəy bəyənmələri</p>
        </div>
        <button onClick={() => void markAllRead()} style={{ border: 0, borderRadius: 12, padding: '9px 12px', background: '#0e7490', color: 'white', fontWeight: 700 }}>Hamısını oxu</button>
      </header>
      {loading ? <p style={{ opacity: .7 }}>Yüklənir…</p> : items.length === 0 ? <div style={{ padding: 24, textAlign: 'center', borderRadius: 18, background: 'rgba(148,163,184,.08)' }}>Hələ bildiriş yoxdur.</div> : (
        <div style={{ display: 'grid', gap: 9 }}>
          {items.map((item) => (
            <button key={item.id} onClick={() => void openItem(item)} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, textAlign: 'left', width: '100%', padding: 14, borderRadius: 16, border: '1px solid rgba(148,163,184,.16)', background: item.read ? 'rgba(148,163,184,.06)' : 'rgba(8,145,178,.14)', color: 'inherit' }}>
              <span style={{ width: 42, height: 42, flex: '0 0 42px', borderRadius: 14, display: 'grid', placeItems: 'center', background: 'rgba(15,23,42,.92)', border: '1px solid transparent', boxShadow: '0 0 12px rgba(56,189,248,.18), 0 0 18px rgba(236,72,153,.14)' }}><NotificationIcon type={item.type} /></span>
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
      {expiredItem && (
        <div role="presentation" onClick={() => setExpiredItem(null)} style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'grid', placeItems: 'center', padding: 20, background: 'rgba(2,6,23,.78)', backdropFilter: 'blur(10px)' }}>
          <section role="dialog" aria-modal="true" aria-labelledby="expired-story-title" onClick={(event) => event.stopPropagation()} style={{ width: 'min(100%, 390px)', overflow: 'hidden', borderRadius: 24, border: '1px solid rgba(148,163,184,.24)', background: 'var(--background, #0f172a)', color: 'var(--foreground, #f8fafc)', boxShadow: '0 24px 80px rgba(0,0,0,.5)' }}>
            <div style={{ padding: '18px 18px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <strong id="expired-story-title" style={{ fontSize: 17 }}>Paylaşımın müddəti bitib</strong>
              <button type="button" onClick={() => setExpiredItem(null)} aria-label="Bağla" style={{ width: 34, height: 34, borderRadius: 12, border: '1px solid rgba(148,163,184,.22)', background: 'rgba(148,163,184,.1)', color: 'inherit', fontSize: 20 }}>×</button>
            </div>
            {(expiredItem.mediaPreviewUrl || expiredItem.mediaPosterUrl) && (
              <div style={{ margin: '0 18px', overflow: 'hidden', borderRadius: 16, background: '#020617', maxHeight: 300 }}>
                {expiredItem.mediaType === 'video' && expiredItem.mediaPreviewUrl
                  ? <video src={expiredItem.mediaPreviewUrl} poster={expiredItem.mediaPosterUrl || undefined} controls playsInline style={{ display: 'block', width: '100%', maxHeight: 300, objectFit: 'contain' }} />
                  : <NextImage unoptimized width={640} height={640} src={expiredItem.mediaPreviewUrl || expiredItem.mediaPosterUrl || ''} alt={expiredItem.mediaType === 'video' ? 'Bəyənilmiş video' : 'Bəyənilmiş şəkil'} style={{ height: 'auto', display: 'block', width: '100%', maxHeight: 300, objectFit: 'contain' }} />}
              </div>
            )}
            <div style={{ padding: 18 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 10 }}>
                <span style={{ width: 34, height: 34, display: 'grid', placeItems: 'center', borderRadius: 12, background: 'rgba(236,72,153,.14)', color: '#f472b6', fontSize: 19 }}>♥</span>
                <strong>{expiredItem.mediaType === 'video' ? 'Video bəyənilib' : 'Şəkil bəyənilib'}</strong>
              </div>
              <p style={{ margin: 0, color: 'inherit', opacity: .78, fontSize: 14, lineHeight: 1.55 }}>
                Bu paylaşımın 24 saatlıq müddəti tamamlandığı üçün artıq görüntülənməsi mümkün deyil.
              </p>
              <button type="button" onClick={() => setExpiredItem(null)} style={{ width: '100%', marginTop: 18, padding: '12px 16px', border: 0, borderRadius: 14, background: 'linear-gradient(100deg, #0891b2, #6366f1, #db2777)', color: '#fff', fontWeight: 800 }}>Bağla</button>
            </div>
          </section>
        </div>
      )}
    </main>
  );
}
