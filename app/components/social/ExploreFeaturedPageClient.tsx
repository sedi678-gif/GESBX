"use client";

import React, { useEffect, useMemo, useState } from 'react';
import AppLink from '@/app/components/AppLink';
import AppBottomNav from '@/app/components/AppBottomNav';
import { listenExploreFeed } from '@/app/lib/postsService';
import { listenBlockedUsers } from '@/app/lib/socialService';
import { UserFeedItem } from '@/app/lib/socialTypes';
import { useUser } from '@/context/UserContext';
import styles from '@/app/components/social/social.module.css';

export default function ExploreFeaturedPageClient() {
  const { userId } = useUser();
  const [feed, setFeed] = useState<UserFeedItem[]>([]);
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!userId || userId === 'anonim_user_id') {
      setBlockedIds([]);
      return;
    }
    return listenBlockedUsers(userId, setBlockedIds);
  }, [userId]);

  useEffect(() => {
    setLoading(true);
    return listenExploreFeed(
      (items) => {
        setFeed(items);
        setLoading(false);
        setError('');
      },
      blockedIds,
      (message) => {
        setError(message);
        setLoading(false);
      }
    );
  }, [blockedIds]);

  const tiles = useMemo(() => feed.flatMap((creator) =>
    creator.mediaList.map((media) => ({
      ...media,
      userId: creator.userId,
      userName: creator.userName,
      userHandle: creator.userHandle,
    }))
  ), [feed]);

  return (
    <main className={`${styles.socialPage} ${styles.featuredExplorePage}`}>
      <header className={styles.featuredExploreHeader}>
        <AppLink href="/explore" className={styles.featuredBackBtn} aria-label="Kəşf et səhifəsinə qayıt">‹</AppLink>
        <div>
          <h1>Önə çıxanlar</h1>
          <p>İstifadəçilərin seçilən paylaşım və videoları</p>
        </div>
      </header>

      {loading ? (
        <div className={styles.featuredGrid} aria-label="Önə çıxanlar yüklənir">
          {Array.from({ length: 12 }, (_, index) => <div key={index} className={styles.featuredSkeleton} />)}
        </div>
      ) : error ? (
        <div className={styles.featuredEmpty}>{error}</div>
      ) : tiles.length === 0 ? (
        <div className={styles.featuredEmpty}>Hazırda göstəriləcək paylaşım yoxdur.</div>
      ) : (
        <div className={styles.featuredGrid}>
          {tiles.map((item) => (
            <AppLink
              key={item.id}
              href={`/profile?user=${encodeURIComponent(item.userId)}`}
              className={styles.featuredTile}
              title={`${item.userName} — ${item.title || 'Paylaşım'}`}
            >
              {item.mediaType === 'image' ? (
                <img src={item.thumbnailUrl || item.mediaUrl} alt={item.title || item.userName} loading="lazy" decoding="async" />
              ) : item.thumbnailUrl ? (
                <img src={item.thumbnailUrl} alt={item.title || item.userName} loading="lazy" decoding="async" />
              ) : (
                <div className={styles.featuredVideoPlaceholder}><span>▶</span></div>
              )}
              {item.mediaType === 'video' && <span className={styles.featuredVideoMark}>▶</span>}
              <span className={styles.featuredTileCaption}>{item.userName}</span>
            </AppLink>
          ))}
        </div>
      )}
      <AppBottomNav activeTab="explore" />
    </main>
  );
}
