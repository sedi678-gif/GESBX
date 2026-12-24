"use client";

import NextImage from 'next/image';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAppConfirm } from '@/context/AppConfirmContext';
import PostCommentsSheet from '@/app/components/social/PostCommentsSheet';
import { listenUserLikedPostIds, recordPostView, toggleLikePost } from '@/app/lib/postsService';
import { getReelsForYou, trackReelSignal, type ForYouFeedItem } from '@/app/lib/reelsForYou';
import { getLocalProfileDisplayName } from '@/app/lib/userId';
import { getSuggestedProfiles } from '@/app/lib/suggestedProfiles';
import { followUser } from '@/app/lib/socialService';
import { deletePost } from '@/app/lib/postsService';
import { isSuperAdmin } from '@/app/lib/adminConfig';
import type { AppUserProfile } from '@/app/lib/socialTypes';
import { useUser } from '@/context/UserContext';
import { callSecureApi } from '@/app/lib/secureFunctions';
import ReelsSlide, { type ReelsWatchFlush } from './ReelsSlide';

const VISIBLE_RATIO = 0.7;
const NEIGHBOR_COUNT = 2;

type ReelsVerticalFeedProps = {
  userId: string;
};

export default function ReelsVerticalFeed(props: ReelsVerticalFeedProps) { return <FeedSession key={props.userId} {...props} />; }

function FeedSession({ userId }: ReelsVerticalFeedProps) {
  const confirmAction = useAppConfirm();
  const { user } = useUser();
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const slotRefs = useRef<Map<number, HTMLElement>>(new Map());
  const [items, setItems] = useState<ForYouFeedItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const canTrack = Boolean(userId && userId !== 'anonim_user_id' && userId !== 'guest');
  const [loading, setLoading] = useState(canTrack);
  const [error, setError] = useState(canTrack ? '' : 'Reels üçün profil qeydiyyatı lazımdır.');
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [suggestions, setSuggestions] = useState<AppUserProfile[]>([]);
  const [followedSuggestionIds, setFollowedSuggestionIds] = useState<Set<string>>(new Set());
  const [suggestionError, setSuggestionError] = useState('');
  const pendingLikesRef = useRef<Set<string>>(new Set());
  const [commentItem, setCommentItem] = useState<ForYouFeedItem | null>(null);
  const loadingMore = useRef(false);
  const rewardSessions = useRef<Map<string, Promise<string | null>>>(new Map());
  const rewardHeartbeats = useRef<Map<string, Promise<number>>>(new Map());


  useEffect(() => {
    if (!items.length) return;
    const next = Math.min(...items.map(item => item.createdAt + 86400000));
    const timer = window.setTimeout(() => {
      const cutoff = Date.now() - 86400000;
      setItems(prev => prev.filter(item => item.createdAt > cutoff));
      setCommentItem(prev => prev && prev.createdAt <= cutoff ? null : prev);
    }, Math.max(0, next - Date.now()));
    return () => window.clearTimeout(timer);
  }, [items]);
  const activeVideoId = items[activeIndex]?.videoId;
  const activeAuthorId = items[activeIndex]?.authorId;

  const loadPage = useCallback(
    (nextCursor: string | null, replace: boolean) => {
      if (!canTrack || loadingMore.current) return;
      loadingMore.current = true;
      return getReelsForYou(userId, { cursor: nextCursor, limit: 8 }).then(page => {
        setItems(prev => {
          if (replace) return page.items;
          const shown = new Set(prev.map(item => item.videoId));
          return [...prev, ...page.items.filter(item => !shown.has(item.videoId))];
        });
        setCursor(page.nextCursor);
        setError('');
      }).catch(err => {
        setError(err instanceof Error ? err.message : 'Reels yüklənmədi.');
      }).finally(() => {
        loadingMore.current = false;
        setLoading(false);
      });
    },
    [canTrack, userId]
  );

  useEffect(() => {
    let alive = true;
    if (canTrack) void getSuggestedProfiles(userId).then((rows) => { if (alive) setSuggestions(rows); }).catch((err) => { console.warn('[Reels] recommendations unavailable:', err); if (alive) setSuggestionError('Tövsiyələr hazırda yüklənmədi.'); });
    return () => { alive = false; };
  }, [canTrack, userId]);

  useEffect(() => {
    void loadPage(null, true);
  }, [loadPage]);

  useEffect(() => {
    if (!canTrack) return;
    return listenUserLikedPostIds(userId, (serverIds) => {
      setLikedIds(new Set([...serverIds, ...pendingLikesRef.current]));
    });
  }, [canTrack, userId]);

  useEffect(() => {
    if (!activeVideoId || !activeAuthorId || !canTrack) return;
    void recordPostView(activeVideoId, userId, activeAuthorId, false).catch((err) => console.warn('[Reels] view event failed:', err));
  }, [activeAuthorId, activeVideoId, canTrack, userId]);

  useEffect(() => {
    if (!activeVideoId || !canTrack) return;
    const sessionPromise = callSecureApi<
      { userId: string; videoId: string },
      { sessionId: string }
    >('/api/referrals?action=startReelRewardView', 'startReelRewardView', { userId, videoId: activeVideoId })
      .then((result) => result.sessionId)
      .catch((err) => {
        console.warn('[Reels] reward session could not start:', err);
        return null;
      });
    rewardHeartbeats.current.delete(activeVideoId);
    rewardSessions.current.set(activeVideoId, sessionPromise);

    const heartbeat = window.setInterval(() => {
      if (document.hidden) return;
      const heartbeatPromise = sessionPromise.then(async (sessionId) => {
        if (!sessionId) return 0;
        const result = await callSecureApi<
          { userId: string; sessionId: string },
          { accepted: boolean; heartbeatCount: number }
        >('/api/referrals?action=heartbeatReelRewardView', 'heartbeatReelRewardView', { userId, sessionId });
        return result.heartbeatCount;
      }).catch(() => 0);
      rewardHeartbeats.current.set(activeVideoId, heartbeatPromise);
    }, 4_000);

    return () => window.clearInterval(heartbeat);
  }, [activeVideoId, canTrack, userId]);

  useEffect(() => {
    const root = scrollerRef.current;
    if (!root || items.length === 0) return;
    const visible = new Map<number, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        let best: { index: number; ratio: number } | null = null;
        for (const entry of entries) {
          const index = Number((entry.target as HTMLElement).dataset.index);
          if (!Number.isFinite(index)) continue;
          if (entry.intersectionRatio < VISIBLE_RATIO) visible.delete(index);
          else visible.set(index, entry.intersectionRatio);
        }
        for (const [index, ratio] of visible) {
          if (!best || ratio > best.ratio) best = { index, ratio };
        }
        setActiveIndex(best ? best.index : -1);
      },
      { root, threshold: [0, VISIBLE_RATIO, 1] }
    );
    slotRefs.current.forEach((node) => observer.observe(node));
    return () => observer.disconnect();
  }, [items.length]);

  useEffect(() => {
    if (cursor && activeIndex >= items.length - 3) {
      void loadPage(cursor, false);
    }
  }, [activeIndex, cursor, items.length, loadPage]);

  const sendWatch = useCallback(
    (payload: ReelsWatchFlush) => {
      if (!canTrack) return;
      void trackReelSignal(userId, {
        videoId: payload.videoId,
        eventType: 'watch',
        watchDurationSeconds: payload.watchDurationSeconds,
        categoryId: payload.categoryId,
        hashtags: payload.hashtags,
      }).catch((err) => console.warn('[Reels] metadata update failed:', err));
      const sessionPromise = rewardSessions.current.get(payload.videoId);
      if (sessionPromise) {
        const lastHeartbeat = rewardHeartbeats.current.get(payload.videoId);
        void sessionPromise.then(async (sessionId) => {
          if (!sessionId) return null;
          let heartbeatCount = await (lastHeartbeat || Promise.resolve(0));
          if (heartbeatCount < 1) {
            const heartbeat = await callSecureApi<
              { userId: string; sessionId: string },
              { accepted: boolean; heartbeatCount: number }
            >('/api/referrals?action=heartbeatReelRewardView', 'heartbeatReelRewardView', { userId, sessionId });
            heartbeatCount = heartbeat.heartbeatCount;
          }
          // Early exits are recorded for creator analytics, never as rewarded views.
          return callSecureApi<
            { userId: string; sessionId: string; playedSeconds: number },
            { xp: number; dailyXp: number }
          >('/api/referrals?action=completeReelRewardView', 'completeReelRewardView', {
            userId,
            sessionId,
            playedSeconds: payload.watchDurationSeconds,
          });
        }).catch((err) => console.warn('[Reels] reward heartbeat/complete failed:', err)).finally(() => {
          if (rewardSessions.current.get(payload.videoId) !== sessionPromise) return;
          rewardSessions.current.delete(payload.videoId);
          rewardHeartbeats.current.delete(payload.videoId);
        });
      }
    },
    [canTrack, userId]
  );

  const handleLike = async (item: ForYouFeedItem) => {
    if (!canTrack || pendingLikesRef.current.has(item.videoId) || likedIds.has(item.videoId)) return;
    const likedVideoId = item.videoId;
    pendingLikesRef.current.add(likedVideoId);
    const previousLikes = item.likes;
    // Ürək və sayğac dərhal yenilənir.
    setLikedIds((prev) => new Set(prev).add(likedVideoId));
    setItems((prev) => prev.map((row) =>
      row.videoId === likedVideoId ? { ...row, likes: previousLikes + 1 } : row
    ));
    try {
      const result = await toggleLikePost(likedVideoId, userId);
      setItems((prev) => prev.map((row) =>
        row.videoId === likedVideoId ? { ...row, likes: result.likes } : row
      ));
      void trackReelSignal(userId, {
        videoId: likedVideoId,
        eventType: 'like',
        watchDurationSeconds: 0,
        categoryId: item.categoryId,
        hashtags: item.hashtags,
      }).catch((err) => console.warn('[Reels] like failed:', err));
    } catch (err) {
      setLikedIds((prev) => {
        const next = new Set(prev);
        next.delete(likedVideoId);
        return next;
      });
      setItems((prev) => prev.map((row) =>
        row.videoId === likedVideoId ? { ...row, likes: previousLikes } : row
      ));
      alert(err instanceof Error ? err.message : 'Bəyənmə alınmadı.');
    } finally {
      pendingLikesRef.current.delete(likedVideoId);
    }
  };

  const handleDelete = async (item: ForYouFeedItem) => {
    if (!canTrack || !(item.authorId === userId || isSuperAdmin(userId))) return;
    if (!(await confirmAction('Bu paylaşımı silmək istəyirsiniz?', { danger: true, confirmLabel: 'Sil' }))) return;
    try {
      await deletePost(item.videoId, userId);
      setItems((previous) => previous.filter((row) => row.videoId !== item.videoId));
      setCommentItem((previous) => previous?.videoId === item.videoId ? null : previous);
      alert('Paylaşım silindi.');
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Paylaşım silinmədi.');
    }
  };

  const handleShare = async (item: ForYouFeedItem) => {
    const text = item.title || 'GESBX Reels';
    try {
      if (navigator.share) {
        await navigator.share({ title: 'GESBX', text, url: item.mediaUrl });
      } else {
        await navigator.clipboard?.writeText(item.mediaUrl);
      }
    } catch {
      /* ləğv */
    }
    if (!canTrack) return;
    void trackReelSignal(userId, {
      videoId: item.videoId,
      eventType: 'share',
      watchDurationSeconds: 0,
      categoryId: item.categoryId,
      hashtags: item.hashtags,
    }).catch((err) => console.warn('[Reels] comment action failed:', err));
  };

  const handleComment = (item: ForYouFeedItem) => {
    setCommentItem(item);
    if (!canTrack) return;
    void trackReelSignal(userId, {
      videoId: item.videoId,
      eventType: 'comment',
      watchDurationSeconds: 0,
      categoryId: item.categoryId,
      hashtags: item.hashtags,
    }).catch((err) => console.warn('[Reels] share count update failed:', err));
  };

  const handleFollowSuggestion = async (profile: AppUserProfile) => {
    if (!canTrack || followedSuggestionIds.has(profile.id)) return;
    setFollowedSuggestionIds((prev) => new Set(prev).add(profile.id));
    try { await followUser(userId, profile.id); }
    catch (err) { setFollowedSuggestionIds((prev) => { const next = new Set(prev); next.delete(profile.id); return next; }); alert(err instanceof Error ? err.message : 'İzləmə sorğusu göndərilmədi.'); }
  };

  const setSlotRef = (index: number) => (node: HTMLDivElement | null) => {
    if (node) slotRefs.current.set(index, node);
    else slotRefs.current.delete(index);
  };

  if (loading && items.length === 0) {
    return (
      <div className="flex h-[calc(100dvh-var(--app-nav-total,68px))] items-center justify-center bg-black text-white">
        Yüklənir...
      </div>
    );
  }

  if (!items.length) {
    return (
      <div className="flex h-[calc(100dvh-var(--app-nav-total,68px))] flex-col items-center justify-center bg-black px-6 text-center text-white">
        <p className="text-lg font-extrabold">{error || 'Reels yoxdur'}</p>
        <p className="mt-2 text-sm text-white/70">Video paylaşın, For You lentini doldurun.</p>
      </div>
    );
  }

  return (
    <>
      <div
        ref={scrollerRef}
        className="h-[calc(100dvh-var(--app-nav-total,68px))] snap-y snap-mandatory overflow-y-scroll bg-black"
      >
        {items.map((item, index) => {
          const mounted = Math.abs(index - activeIndex) <= NEIGHBOR_COUNT;
          const showSuggestion = (index + 1) % 5 === 0;
          return (
            <React.Fragment key={item.videoId}>
              <div
                ref={setSlotRef(index)}
                data-index={index}
                className="h-[calc(100dvh-var(--app-nav-total,68px))] w-full snap-start snap-always"
              >
                {mounted ? (
                  <ReelsSlide
                    item={item}
                    active={index === activeIndex}
                    liked={likedIds.has(item.videoId)}
                    likeBusy={false}
                    onLike={() => void handleLike(item)}
                    onComment={() => handleComment(item)}
                    onShare={() => void handleShare(item)}
                    canDelete={item.authorId === userId || isSuperAdmin(userId)}
                    onDelete={() => void handleDelete(item)}
                    onWatchFlush={sendWatch}
                  />
                ) : null}
              </div>
              {showSuggestion ? (
                <section className="flex h-[calc(100dvh-var(--app-nav-total,68px))] w-full snap-start snap-always flex-col items-center justify-center overflow-y-auto bg-gradient-to-b from-slate-950 via-black to-indigo-950 px-6 py-8 text-white">
                  <p className="mb-2 text-xs font-bold uppercase tracking-[.22em] text-white/60">GESBX · Sənin üçün</p>
                  <h2 className="mb-2 text-center text-2xl font-black">İzləyə biləcəyin insanlar</h2>
                  <p className="mb-7 max-w-sm text-center text-sm text-white/65">Ortaq əlaqələrinə əsasən seçilmiş profillər.</p>
                  <div className="w-full max-w-sm space-y-3">
                    {suggestions.length === 0 ? (
                      <div className="rounded-2xl border border-white/10 bg-white/10 p-4 text-center text-sm text-white/70">
                        Hazırda tövsiyə ediləcək profil tapılmadı. Bir az sonra yenidən yoxla.
                      </div>
                    ) : null}
                    {suggestions.slice(0, 5).map((profile) => {
                      const followed = followedSuggestionIds.has(profile.id);
                      return (
                        <div key={profile.id} className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/10 p-3">
                          <a href={`/profile?user=${encodeURIComponent(profile.id)}`} className="flex min-w-0 flex-1 items-center gap-3 text-white no-underline">
                            <NextImage unoptimized width={48} height={48} src={profile.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100'} alt="" className="h-12 w-12 rounded-full object-cover" />
                            <span className="min-w-0"><strong className="block truncate text-sm">{profile.name} {profile.surname || ''}</strong><small className="block truncate text-white/60">{profile.handle ? '@' + profile.handle : 'GESBX istifadəçisi'}</small></span>
                          </a>
                          <button type="button" onClick={() => void handleFollowSuggestion(profile)} disabled={followed} className="rounded-full bg-white px-4 py-2 text-xs font-extrabold text-black disabled:bg-white/20 disabled:text-white">{followed ? 'İzlənilir' : 'İzlə'}</button>
                        </div>
                      );
                    })}
                  </div>
                  {suggestionError ? <p className="mt-4 text-xs text-white/50">{suggestionError}</p> : null}
                  <p className="mt-7 text-xs text-white/45">Davam etmək üçün yuxarı sürüşdür</p>
                </section>
              ) : null}
            </React.Fragment>
          );
        })}
      </div>
      <PostCommentsSheet
        open={Boolean(commentItem)}
        postId={commentItem?.videoId ?? null}
        postTitle={commentItem?.title}
        onClose={() => setCommentItem(null)}
        currentUserId={userId}
        currentUserName={getLocalProfileDisplayName()}
        currentUserAvatar={user?.photoURL || undefined}
      />
    </>
  );
}
