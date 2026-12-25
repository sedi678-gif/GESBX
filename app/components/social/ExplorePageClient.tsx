"use client";

import NextImage from 'next/image';
import { loadHistory, preservePosition, rankExplore, remember } from '@/app/lib/reelsForYou/explore';
import { buildUserInterests } from '@/app/lib/reelsForYou/forYou';
import { readExploreInterests } from '@/app/lib/reelsForYou/forYouService';
import { postShareUrl } from '@/app/lib/postShareUrl';
import { useClock } from '@/app/lib/useClock';
import { useVideoViewReward } from "@/app/lib/useVideoViewReward";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSettings } from '@/context/SettingsContext';
import { useAppConfirm } from '@/context/AppConfirmContext';
import dynamic from 'next/dynamic';
import { Capacitor, registerPlugin } from '@capacitor/core';
import AppLink from '@/app/components/AppLink';
import AppBottomNav from '@/app/components/AppBottomNav';
import {
  listenExploreFeed,
  listenPostCommentCount,
  toggleLikePost,
  listenUserLikedPostIds,
  recordPostView,
  deletePost,
} from '@/app/lib/postsService';
import { reportContent, searchUsers, listenBlockedUsers, getUserProfile, followUser, unfollowUser, listenIsFollowing } from '@/app/lib/socialService';
import { UserFeedItem, AppUserProfile } from '@/app/lib/socialTypes';
import { useUser } from '@/context/UserContext';
import { getLocalProfileDisplayName } from '@/app/lib/userId';
import { isSuperAdmin } from '@/app/lib/adminConfig';
import { useAppStrings } from '@/app/lib/useAppStrings';
import PostActionIcon from './PostActionIcon';
import styles from './social.module.css';

const PostCommentsSheet = dynamic(() => import('./PostCommentsSheet'), { ssr: false });

type NativeSharePlugin = { share(options: { title: string; text: string; url: string }): Promise<void> };
const NativeShare = registerPlugin<NativeSharePlugin>('NativeShare');

const AZ_REGIONS = [
  'Bakı',
  'Abşeron',
  'Ağcabədi',
  'Ağdam',
  'Ağdərə',
  'Ağdaş',
  'Ağstafa',
  'Ağsu',
  'Astara',
  'Babək',
  'Balakən',
  'Bərdə',
  'Beyləqan',
  'Biləsuvar',
  'Cəbrayıl',
  'Cəlilabad',
  'Culfa',
  'Daşkəsən',
  'Füzuli',
  'Gədəbəy',
  'Gəncə',
  'Goranboy',
  'Göyçay',
  'Göygöl',
  'Hacıqabul',
  'Xankəndi',
  'Xaçmaz',
  'Xızı',
  'Xocalı',
  'Xocavənd',
  'İmişli',
  'İsmayıllı',
  'Kəlbəcər',
  'Kəngərli',
  'Kürdəmir',
  'Laçın',
  'Lənkəran',
  'Lerik',
  'Masallı',
  'Mingəçevir',
  'Naftalan',
  'Naxçıvan',
  'Neftçala',
  'Oğuz',
  'Ordubad',
  'Qax',
  'Qazax',
  'Qəbələ',
  'Qobustan',
  'Quba',
  'Qubadlı',
  'Qusar',
  'Saatlı',
  'Sabirabad',
  'Salyan',
  'Samux',
  'Sədərək',
  'Siyəzən',
  'Sumqayıt',
  'Şabran',
  'Şahbuz',
  'Şamaxı',
  'Şəki',
  'Şəmkir',
  'Şərur',
  'Şirvan',
  'Şuşa',
  'Tərtər',
  'Tovuz',
  'Ucar',
  'Yardımlı',
  'Yevlax',
  'Zaqatala',
  'Zəngilan',
  'Zərdab',
];

export default function ExplorePageClient() {
  const confirmAction = useAppConfirm();
  const { settings } = useSettings();
  const autoPlay = settings?.account.autoPlayVideos !== false;
  const { userId, user } = useUser();
  const t = useAppStrings();
  const myId = userId;

  const [feed, setFeed] = useState<UserFeedItem[]>([]);
  const [filters, setFilters] = useState({ q: '', region: 'all', gender: 'all' });
  const [feedError, setFeedError] = useState('');
  const [feedLoading, setFeedLoading] = useState(true);
  const now = useClock();
  const featuredFeed = useMemo(() => feed.filter(item => (item.boostedUntil || 0) > now), [feed, now]);
  const featuredLoading = feedLoading;
  const featuredError = feedError;
  const [showFeatured, setShowFeatured] = useState(false);
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  const [userIndex, setUserIndex] = useState(0);
  const [mediaIndex, setMediaIndex] = useState(0);
  const [liveCommentCount, setLiveCommentCount] = useState(0);
  const [postMenuOpen, setPostMenuOpen] = useState(false);
  const [deletingPost, setDeletingPost] = useState(false);
  const [isFollowingAuthor, setIsFollowingAuthor] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);

  const [showSearch, setShowSearch] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<AppUserProfile[]>([]);
  const [region, setRegion] = useState('all');
  const [gender, setGender] = useState('all');
  const [reportReason, setReportReason] = useState('');
  const [likedPostIds, setLikedPostIds] = useState<Set<string>>(new Set());
  const pendingLikesRef = useRef<Set<string>>(new Set());
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [captionExpanded, setCaptionExpanded] = useState(false);
  const [commentPostId, setCommentPostId] = useState<string | null>(null);
  const [commentPostTitle, setCommentPostTitle] = useState('');
  const [showShareSheet, setShowShareSheet] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try { return typeof window !== 'undefined' && window.localStorage.getItem('gesbx_explore_sound_enabled') === '1'; }
    catch { return false; }
  });
  const [playbackFeedback, setPlaybackFeedback] = useState<'play' | 'pause' | null>(null);
  const playbackFeedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const singleVideoTapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [currentUserAvatar, setCurrentUserAvatar] = useState<string | undefined>(undefined);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [tapHeartNonce, setTapHeartNonce] = useState<number | null>(null);
  const tapHeartTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tapHeartCounter = useRef(0);
  const lastVideoTapAt = useRef(0);

  useEffect(() => () => {
    if (tapHeartTimer.current) clearTimeout(tapHeartTimer.current);
    if (playbackFeedbackTimer.current) clearTimeout(playbackFeedbackTimer.current);
    if (singleVideoTapTimer.current) clearTimeout(singleVideoTapTimer.current);
  }, []);

  const touchStart = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (!myId) return;
    return listenBlockedUsers(myId, setBlockedIds);
  }, [myId]);

  useEffect(() => {
    let active = true;
    if (!myId || myId === 'anonim_user_id') {
      return;
    }
    void getUserProfile(myId).then((profile) => {
      if (active) setCurrentUserAvatar(profile?.avatar || user?.photoURL || undefined);
    }).catch(() => {
      if (active) setCurrentUserAvatar(user?.photoURL || undefined);
    });
    return () => { active = false; };
  }, [myId, user?.photoURL]);


  useEffect(() => {
    if (!myId || myId === 'anonim_user_id') return;
    return listenUserLikedPostIds(myId, (serverIds) => {
      setLikedPostIds(new Set([...serverIds, ...pendingLikesRef.current]));
    });
  }, [myId]);

  const visibleId = useRef<string | undefined>(undefined);
  const enteredAt = useRef(0);
  const signal = useRef<((author: string, media: UserFeedItem['mediaList'][number],
    action: Parameters<typeof remember>[3]) => void) | null>(null);
  const uid = user?.uid;
  useEffect(() => {
    let active = true;
    const personal = Boolean(myId && myId !== 'guest' && myId !== 'anonim_user_id');
    let history = personal ? loadHistory(myId) : [];
    let interests = buildUserInterests(null, []);
    let candidates: UserFeedItem[] | undefined;
    const refresh = () => {
      if (!active || !candidates) return;
      const next = rankExplore(candidates, history, interests, Date.now(), myId);
      const anchor = visibleId.current;
      setFeed(previous => preservePosition(previous, next, anchor));
      setFeedError('');
      setFeedLoading(false);
    };
    signal.current = (author, item, action) => {
      if (!personal || author === myId) return;
      history = remember(history, author, item, action, Date.now());
      try { localStorage.setItem('explore-v1:' + myId, JSON.stringify(history)); } catch { /* session only */ }
      if (action !== 'opened') refresh();
    };
    if (personal && uid) {
      void readExploreInterests(uid).then(value => {
        if (active) { interests = value; refresh(); }
      }).catch(() => { /* Local preferences work offline too. */ });
    }
    const unsubscribe = listenExploreFeed(
      items => { candidates = items; refresh(); },
      blockedIds,
      message => {
        if (active) { setFeedLoading(false); setFeedError(message); }
      }
    );
    return () => { active = false; signal.current = null; unsubscribe(); };
  }, [blockedIds, myId, uid]);

  const filtered = useMemo(() => (showFeatured ? featuredFeed : feed).filter(item =>
    (!filters.q || item.userName.toLocaleLowerCase('az').includes(filters.q) ||
      item.userHandle.toLocaleLowerCase('az').includes(filters.q)) &&
    (filters.region === 'all' || item.userRegion === filters.region) &&
    (filters.gender === 'all' || item.userGender === filters.gender)
  ), [showFeatured, featuredFeed, feed, filters]);
  const current = filtered[userIndex];
  const media = current?.mediaList[mediaIndex];
  if (!current && userIndex > 0) setUserIndex(Math.max(0, filtered.length - 1));
  if (!media && mediaIndex !== 0) setMediaIndex(0);
  const [lastAuthor, setLastAuthor] = useState(current?.userId);
  if (lastAuthor !== current?.userId) {
    setLastAuthor(current?.userId);
    setIsFollowingAuthor(false);
  }
  const [lastMedia, setLastMedia] = useState(media?.id);
  if (lastMedia !== media?.id) {
    setLastMedia(media?.id);
    setPlaybackFeedback(null); setCaptionExpanded(false);
    setTapHeartNonce(null); setPostMenuOpen(false); setLiveCommentCount(0);
  }

  useEffect(() => {
    if (!myId || myId === 'anonim_user_id' || myId === 'guest' || !current?.userId || current.userId === myId) return;
    return listenIsFollowing(myId, current.userId, setIsFollowingAuthor);
  }, [myId, current?.userId]);

  const handleToggleAuthorFollow = async () => {
    if (!current || !myId || myId === 'anonim_user_id' || myId === 'guest' || current.userId === myId || followBusy) {
      if (!myId || myId === 'anonim_user_id' || myId === 'guest') alert('İzləmək üçün hesabınıza daxil olun.');
      return;
    }
    const wasFollowing = isFollowingAuthor;
    if (wasFollowing && !(await confirmAction(`${current.userName} istifadəçisini izləmədən çıxarmaq istəyirsiniz?`, { title: 'İzləmədən çıx', confirmLabel: 'Bəli' }))) return;
    setFollowBusy(true);
    setIsFollowingAuthor(!wasFollowing);
    try {
      if (wasFollowing) await unfollowUser(myId, current.userId);
      else await followUser(myId, current.userId);
    } catch (error) {
      setIsFollowingAuthor(wasFollowing);
      alert(error instanceof Error ? error.message : 'İzləmə əməliyyatı alınmadı.');
    } finally {
      setFollowBusy(false);
    }
  };

  useEffect(() => {
    // A playback icon belongs only to the video where the tap happened.
    // Clear it immediately when the user swipes to another video or post.
    if (playbackFeedbackTimer.current) {
      clearTimeout(playbackFeedbackTimer.current);
      playbackFeedbackTimer.current = null;
    }
  }, [media?.id]);

  useEffect(() => {
    lastVideoTapAt.current = 0;
    if (singleVideoTapTimer.current) clearTimeout(singleVideoTapTimer.current);
  }, [media?.id]);

  // Warm only the next two image thumbnails while the device is idle.
  // Videos are excluded so background requests never compete with playback.
  useEffect(() => {
    let cancelled = false;
    let idleId: number | undefined;
    let timeoutId: number | undefined;
    const queue = filtered
      .slice(userIndex + 1, userIndex + 3)
      .flatMap((item) => item.mediaList.slice(0, 1))
      .filter((item) => item.id !== media?.id && item.mediaType === 'image');
    const warmed: HTMLImageElement[] = [];
    let nextIndex = 0;

    const warmNext = () => {
      if (cancelled || nextIndex >= queue.length) return;
      const item = queue[nextIndex++];
      const image = new Image();
      image.decoding = 'async';
      image.setAttribute('fetchpriority', 'low');
      warmed.push(image);
      image.onload = warmNext;
      image.onerror = warmNext;
      image.src = item.thumbnailUrl || item.mediaUrl;
    };

    const begin = () => { if (!cancelled) warmNext(); };
    const idleWindow = window as Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout?: number }) => number;
      cancelIdleCallback?: (handle: number) => void;
    };
    if (idleWindow.requestIdleCallback) {
      idleId = idleWindow.requestIdleCallback(begin, { timeout: 1800 });
    } else {
      timeoutId = window.setTimeout(begin, 450);
    }

    return () => {
      cancelled = true;
      if (idleId !== undefined) idleWindow.cancelIdleCallback?.(idleId);
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      warmed.forEach((image) => {
        image.onload = null;
        image.onerror = null;
        image.src = '';
      });
    };
  }, [filtered, userIndex, media?.id]);

  useEffect(() => {
    // Keep the user's sound choice for every next video in this Explore session.
    const video = videoRef.current;
    if (!video) return;
    video.muted = !soundEnabled;
    video.defaultMuted = !soundEnabled;
    if (!autoPlay) { video.pause(); return; }
    if (video.paused) {
      void video.play().catch((error) => console.warn('[Explore] autoplay blocked:', error));
    }
  }, [media?.id, soundEnabled, autoPlay]);
  const currentUserId = current?.userId;
  const mediaId = media?.id;
  const activeMedia = useRef(media);
  useEffect(() => { activeMedia.current = media; }, [media]);
  useEffect(() => {
    visibleId.current = mediaId;
    enteredAt.current = performance.now();
    const item = activeMedia.current;
    if (!item || !currentUserId) return;
    signal.current?.(currentUserId, item, 'opened');
    if (item.mediaType !== 'image') return;
    const timer = setTimeout(() => {
      if (!document.hidden) signal.current?.(currentUserId, item, 'watched');
    }, 5000);
    return () => clearTimeout(timer);
  }, [mediaId, currentUserId, myId]);
  const watchedVideo = useRef<string | null>(null);
  const mediaType = media?.mediaType;
  const trackVideo = useVideoViewReward(myId, mediaType === 'video' ? mediaId : undefined, currentUserId);

  useEffect(() => {
    if (!mediaId) return;
    return listenPostCommentCount(mediaId, setLiveCommentCount);
  }, [mediaId]);

  useEffect(() => {
    if (
      !currentUserId || !mediaId || !myId ||
      myId === 'anonim_user_id' || myId === 'guest' ||
      currentUserId === myId
    ) return;

    void recordPostView(mediaId, myId, currentUserId, mediaType === "image").catch((err) => console.warn('[Explore] view event failed:', err));
  }, [currentUserId, mediaId, myId, mediaType]);

  const applyFilters = () => {
    setFilters({ q: searchQuery.trim().toLocaleLowerCase('az'), region, gender });
    setMediaIndex(0);
    setUserIndex(0);
    setShowSearch(false);
  };

  const runUserSearch = async () => {
    try {
      const results = await searchUsers(searchQuery, myId);
      setSearchResults(results.filter(profile => !blockedIds.includes(profile.id)));
    } catch {
      setSearchResults([]);
      alert('Axtarış alınmadı. Yenidən cəhd edin.');
    }
  };

  // Video taps toggle pause/play; vertical gestures still navigate the feed.
  // Buttons and links keep their own click behavior.
  const onFeedPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || (e.target as HTMLElement).closest('button, a, input, select, textarea')) {
      touchStart.current = { x: 0, y: 0 };
      return;
    }
    touchStart.current = { x: e.clientX, y: e.clientY };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
  };

  const onFeedPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = touchStart.current;
    if (start.x === 0 && start.y === 0) return;
    const dx = start.x - e.clientX;
    const dy = start.y - e.clientY;
    touchStart.current = { x: 0, y: 0 };

    // A single tap on a video shows the branded heart and toggles its like.
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 44) {
      if (videoRef.current && media?.mediaType === 'video') {
        const now = e.timeStamp;
        if (lastVideoTapAt.current > 0 && now - lastVideoTapAt.current <= 320) {
          lastVideoTapAt.current = 0;
          if (singleVideoTapTimer.current) clearTimeout(singleVideoTapTimer.current);
          setTapHeartNonce(++tapHeartCounter.current);
          if (tapHeartTimer.current) clearTimeout(tapHeartTimer.current);
          tapHeartTimer.current = setTimeout(() => setTapHeartNonce(null), 900);
          void handleLike();
        } else {
          lastVideoTapAt.current = now;
          if (singleVideoTapTimer.current) clearTimeout(singleVideoTapTimer.current);
          singleVideoTapTimer.current = setTimeout(() => {
            const video = videoRef.current;
            if (!video) return;
            if (video.paused) {
              void video.play().then(() => {
                if (playbackFeedbackTimer.current) clearTimeout(playbackFeedbackTimer.current);
                setPlaybackFeedback('play');
                playbackFeedbackTimer.current = setTimeout(() => setPlaybackFeedback(null), 900);
              }).catch((error) => console.warn('[Explore] playback could not start:', error));
            } else {
              video.pause();
              if (playbackFeedbackTimer.current) clearTimeout(playbackFeedbackTimer.current);
              setPlaybackFeedback('pause');
            }
          }, 320);
        }
      }
      return;
    }
    // Ignore diagonal movement; only deliberate vertical swipes change feed items.
    if (Math.abs(dx) >= Math.abs(dy)) return;
    if (dy > 0) {
      if (media && current && e.timeStamp - enteredAt.current < 3000 &&
        (mediaIndex + 1 < current.mediaList.length || userIndex + 1 < filtered.length)) {
        signal.current?.(current.userId, media, 'skipped');
      }
      // Swipe up: show the next post/video in this feed before moving to another user.
      if (current && mediaIndex < current.mediaList.length - 1) {
        setMediaIndex((i) => i + 1);
      } else if (userIndex < filtered.length - 1) {
        setMediaIndex(0);
        setUserIndex((i) => i + 1);
      }
    } else {
      // Swipe down: go back to the previous post, or the previous user.
      if (mediaIndex > 0) {
        setMediaIndex((i) => i - 1);
      } else if (userIndex > 0) {
        setMediaIndex(Math.max(0, filtered[userIndex - 1].mediaList.length - 1));
        setUserIndex((i) => i - 1);
      }
    }
  };

  const onFeedPointerCancel = () => {
    touchStart.current = { x: 0, y: 0 };
  };

  const handleLike = async () => {
    if (!media || pendingLikesRef.current.has(media.id)) return;
    if (myId === 'anonim_user_id' || !myId) {
      alert('Bəyənmək üçün profil qeydiyyatı tələb olunur.');
      return;
    }
    const likedMediaId = media.id;
    const wasLiked = likedPostIds.has(likedMediaId);
    pendingLikesRef.current.add(likedMediaId);
    // İlk bəyənmə dərhal görünür; ikinci toxunuş bəyənməni ləğv edir.
    setLikedPostIds((prev) => {
      const next = new Set(prev);
      if (wasLiked) next.delete(likedMediaId); else next.add(likedMediaId);
      return next;
    });
    try {
      const result = await toggleLikePost(likedMediaId, myId);
      if (current) signal.current?.(current.userId, media, result.liked ? 'liked' : 'unliked');
      setLikedPostIds((prev) => {
        const next = new Set(prev);
        if (result.liked) next.add(likedMediaId); else next.delete(likedMediaId);
        return next;
      });
    } catch (err) {
      console.error(err);
      setLikedPostIds((prev) => {
        const next = new Set(prev);
        if (wasLiked) next.add(likedMediaId); else next.delete(likedMediaId);
        return next;
      });
      alert('Bəyənmə qeydə alınmadı.');
    } finally {
      pendingLikesRef.current.delete(likedMediaId);
    }
  };

  const canDeleteCurrentPost = Boolean(media && current && myId && (current.userId === myId || isSuperAdmin(myId)));

  const handleDeleteCurrentPost = async () => {
    if (!media || !current || !canDeleteCurrentPost || deletingPost) return;
    if (!(await confirmAction('Bu paylaşımı silmək istəyirsiniz?', { danger: true, confirmLabel: 'Sil' }))) return;
    const postId = media.id;
    setDeletingPost(true);
    try {
      await deletePost(postId, myId);
      setPostMenuOpen(false);
      setCommentsOpen(false);
      setFeed((previous) => previous.map((entry) => ({ ...entry, mediaList: entry.mediaList.filter((item) => item.id !== postId) })).filter((entry) => entry.mediaList.length > 0));
      setMediaIndex(0);
      alert('Paylaşım silindi.');
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Paylaşım silinmədi.');
    } finally {
      setDeletingPost(false);
    }
  };

  const handleReport = async () => {
    if (!current || !reportReason.trim()) return;
    if (myId === 'anonim_user_id' || !myId) {
      alert('Şikayət üçün profil qeydiyyatı tələb olunur.');
      return;
    }
    try {
      await reportContent({
        reporterId: myId,
        targetUserId: current.userId,
        targetPostId: media?.id,
        reason: reportReason.trim(),
        type: 'post',
      });
      alert('Şikayətiniz admin panelə göndərildi.');
      setShowReport(false);
      setReportReason('');
    } catch (err) {
      console.error(err);
      alert('Şikayət göndərilmədi. Yenidən cəhd edin.');
    }
  };

  const openComments = () => {
    if (!media) return;
    setCommentPostId(media.id);
    setCommentPostTitle(media.title || current?.userName || '');
    setCommentsOpen(true);
  };

  const handleShare = () => {
    if (!current || !media) return;
    setShowShareSheet(true);
  };

  const getCurrentShareUrl = () => {
    if (!current || !media) return window.location.href;
    return postShareUrl(current.userId, media.id);
  };

  const shareOutsideGesbx = async () => {
    if (!current || !media) return;
    const url = getCurrentShareUrl();
    const title = media.title?.trim() || `${current.userName} — GESBX`;
    const shareData = { title: 'GESBX', text: `${title} · ${current.userName}`, url };
    try {
      // Web Share API works in supported Android WebViews and browsers.
      if (typeof navigator.share === 'function') {
        await navigator.share({ title: shareData.title, text: shareData.text, url: shareData.url });
        signal.current?.(current.userId, media, 'shared');
        return;
      }
    } catch (webShareError) {
      if (webShareError instanceof DOMException && webShareError.name === 'AbortError') return;
      console.warn('[Explore] Web Share API unavailable; trying native chooser:', webShareError);
    }
    try {
      if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
        await NativeShare.share(shareData);
        signal.current?.(current.userId, media, 'shared');
        return;
      }
      alert('Bu cihazda paylaşım pəncərəsi dəstəklənmir. Bağlantını ayrıca kopyalaya bilərsiniz.');
    } catch (nativeShareError) {
      console.error('[Explore] native share failed:', nativeShareError);
      alert('Android paylaşım pəncərəsi açıla bilmədi. GESBX tətbiqinin yeni APK versiyası quraşdırılmalıdır.');
    }
  };

  const copyShareLink = async () => {
    if (!current || !media) return;
    const url = getCurrentShareUrl();
    try {
      await navigator.clipboard.writeText(url);
      alert('Bağlantı kopyalandı.');
    } catch {
      window.prompt('Bağlantını kopyalayın:', url);
    }
  };

  const toggleVideoSound = () => {
    const video = videoRef.current;
    if (!video) return;
    // Read the actual element state; one tap updates every subsequent feed video.
    const nextSoundEnabled = video.muted;
    video.muted = !nextSoundEnabled;
    video.defaultMuted = !nextSoundEnabled;
    setSoundEnabled(nextSoundEnabled);
    try {
      window.localStorage.setItem('gesbx_explore_sound_enabled', nextSoundEnabled ? '1' : '0');
    } catch { /* storage may be unavailable in private mode */ }
    if (nextSoundEnabled) {
      // Keep play() in the same user gesture for Android WebView permission.
      void video.play().catch((error) => console.warn('[Explore] playback after sound enable failed:', error));
    }
  };

  const isMediaLiked = media ? likedPostIds.has(media.id) : false;

  const closeComments = () => {
    setCommentsOpen(false);
    setCommentPostId(null);
    setCommentPostTitle('');
  };

  const displayName = getLocalProfileDisplayName();

  return (
    <div className={`${styles.socialPage} ${styles.exploreWorld}`}>
      <div className={styles.exploreGlow} aria-hidden />
      <div className={styles.feedStagePremium} onPointerDown={onFeedPointerDown} onPointerUp={onFeedPointerUp} onPointerCancel={onFeedPointerCancel}>
        <div className={styles.exploreVideoTopActions}>
          <button
            type="button"
            className={styles.videoTopActionBtn}
            onClick={() => setShowSearch(true)}
            aria-label={t.explore.searchTitle}
            title={t.explore.searchTitle}
          >
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg>
          </button>
          {media?.mediaType === 'video' ? (
            <button
              type="button"
              className={styles.videoTopActionBtn}
              onClick={() => void toggleVideoSound()}
              aria-label={soundEnabled ? 'Səsi bağla' : 'Səsi aç'}
              title={soundEnabled ? 'Səsi bağla' : 'Səsi aç'}
            >
              <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11 5 6 9H3v6h3l5 4V5Z" />
                {soundEnabled ? <><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M19 5a10 10 0 0 1 0 14" /></> : <path d="m17 9 5 6m0-6-5 6" />}
              </svg>
            </button>
          ) : null}
          <button
            type="button"
            className={`${styles.videoTopActionBtn} ${showFeatured ? styles.videoTopActionBtnActive : ''}`}
            onClick={() => {
              setShowFeatured((value) => !value);
              setUserIndex(0);
              setMediaIndex(0);
              setPostMenuOpen(false);
            }}
            aria-label={showFeatured ? 'Adi Kəşf lentinə qayıt' : 'Önə çıxan videolar'}
            aria-pressed={showFeatured}
            title={showFeatured ? 'Adi Kəşf lentinə qayıt' : 'Önə çıxan videolar'}
          >
            <svg viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 2.5 5.1 5.6.8-4.1 4 1 5.7-5-2.7-5 2.7 1-5.7-4.1-4 5.6-.8L12 3Z" /></svg>
          </button>
          {current ? (
            <div className={styles.videoTopMenuWrap}>
              <button type="button" className={styles.videoTopActionBtn} onClick={() => setPostMenuOpen((open) => !open)} aria-label="Daha çox seçim" aria-expanded={postMenuOpen}>⋮</button>
              {postMenuOpen && <div role="menu" className={styles.videoTopMenu}>
                <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); setShowReport(true); }}>⚑ Şikayət et</button>
                {canDeleteCurrentPost && <button type="button" role="menuitem" className={styles.contextMenuDanger} disabled={deletingPost} onClick={() => { setPostMenuOpen(false); void handleDeleteCurrentPost(); }}>{deletingPost ? 'Silinir…' : 'Sil'}</button>}
              </div>}
            </div>
          ) : null}
        </div>
        {!current || !media ? (
          (showFeatured ? featuredLoading : feedLoading) ? (
            <div className={styles.emptyFeed} role="status" aria-label="Videolar yüklənir">
              <div style={{ width: 'min(76vw, 300px)', display: 'grid', gap: 12 }}>
                <div style={{ height: 18, width: '46%', borderRadius: 9, background: 'rgba(148,163,184,.22)' }} />
                <div style={{ height: 12, width: '72%', borderRadius: 9, background: 'rgba(148,163,184,.16)' }} />
                <div style={{ height: 12, width: '58%', borderRadius: 9, background: 'rgba(148,163,184,.16)' }} />
              </div>
            </div>
          ) : (
            <div className={styles.emptyFeed}>
              {!feedError && (filters.q || filters.region !== 'all' || filters.gender !== 'all') ? (
                <><p>Filtrlərə uyğun paylaşım tapılmadı.</p><button type="button" className={styles.secondaryBtn} onClick={() => {
                  setFilters({ q: '', region: 'all', gender: 'all' });
                  setSearchQuery(''); setRegion('all'); setGender('all'); setUserIndex(0); setMediaIndex(0);
                }}>Filtrləri sil</button></>
              ) : showFeatured ? (
                <><div className={styles.emptyFeedTitle}>{featuredError || 'Paylaşılan məzmun yoxdur'}</div><p>İstifadəçilər Kəşfet boostunu aktiv etdikdə onların videoları burada görünəcək.</p></>
              ) : feedError ? <><div className={styles.emptyFeedTitle}>{feedError}</div><p>İnternet bağlantısını yoxlayın və yenidən cəhd edin.</p></> : <p>Hələ paylaşım yoxdur.</p>}
            </div>
          )
        ) : (
          <div key={`${current.userId}:${media.id}`} className={styles.mediaFramePremium}>
            {current.mediaList.length > 1 && current.mediaList.every((entry) => entry.mediaType !== 'video') ? (
              <div className={styles.storyDotsPremium}>
                {current.mediaList.map((_, i) => (
                  <div key={i} className={`${styles.storyDotPremium} ${i === mediaIndex ? styles.storyDotPremiumActive : ''}`} />
                ))}
                <span style={{ color: '#fff', fontSize: 12, fontWeight: 700, textShadow: '0 1px 4px #000' }}>
                  {mediaIndex + 1}/{current.mediaList.length}
                </span>
              </div>
            ) : null}
            {media.mediaType === 'video' ? (
              <>
                <video
                  key={media.id}
                  ref={videoRef}
                  onTimeUpdate={event => {
                    const v = event.currentTarget;
                    const watchedSeconds = trackVideo(v) ?? 0;
                    if (!document.hidden && !v.seeking && v.duration > 0 && watchedSeconds >= v.duration * 0.7 &&
                        watchedVideo.current !== media.id) {
                      watchedVideo.current = media.id;
                      signal.current?.(current.userId, media, 'watched');
                    }
                  }}
                  src={media.mediaUrl}
                  poster={media.thumbnailUrl}
                  className={styles.mediaFullPremium}
                  autoPlay={autoPlay}
                  preload="metadata"
                  loop
                  muted={!soundEnabled}
playsInline
                  controls={false}
                  disablePictureInPicture
                  disableRemotePlayback
                  controlsList="nodownload noplaybackrate noremoteplayback"
                  onError={() => console.warn('[Explore] video source could not be decoded or loaded:', media.mediaUrl)}
                />
                {playbackFeedback && (
                  <div className={`${styles.videoPlaybackFeedback} ${playbackFeedback === 'pause' ? styles.videoPlaybackFeedbackPause : styles.videoPlaybackFeedbackPlay}`} key={playbackFeedback} aria-hidden="true">
                    {playbackFeedback === 'pause' ? (
                      <svg viewBox="0 0 32 32" width="34" height="34" aria-hidden="true">
                        <rect x="8" y="6" width="5.5" height="20" rx="2" fill="currentColor" />
                        <rect x="18.5" y="6" width="5.5" height="20" rx="2" fill="currentColor" />
                      </svg>
                    ) : (
                      <svg viewBox="0 0 32 32" width="36" height="36" aria-hidden="true">
                        <path d="M10 6.8c0-1.5 1.7-2.4 3-1.6l15 9.2a1.9 1.9 0 0 1 0 3.2l-15 9.2c-1.3.8-3-.1-3-1.6V6.8Z" fill="currentColor" stroke="rgba(255,255,255,.8)" strokeWidth="1" strokeLinejoin="round" />
                      </svg>
                    )}
                  </div>
                )}
              </>
            ) : (
              <NextImage unoptimized width={640} height={640} src={media.mediaUrl} alt={media.title} className={styles.mediaFullPremium} loading="eager" fetchPriority="high" decoding="async" />
            )}
            {current.mediaList.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Əvvəlki şəkil"
                  onClick={() => setMediaIndex((i) => Math.max(0, i - 1))}
                  disabled={mediaIndex === 0}
                  style={{ position: 'absolute', zIndex: 4, left: 12, top: '50%', transform: 'translateY(-50%)', display: 'grid', placeItems: 'center', width: 38, height: 38, padding: 0, border: '1px solid rgba(167,139,250,.72)', borderRadius: 12, color: '#fff', background: 'linear-gradient(145deg, rgba(91,33,182,.96), rgba(49,46,129,.97))', boxShadow: '0 4px 16px rgba(76,29,149,.38), inset 0 1px 0 rgba(255,255,255,.16)', opacity: mediaIndex === 0 ? .4 : 1 }}
                ><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5" /><path d="m12 5-7 7 7 7" /></svg></button>
                <button
                  type="button"
                  aria-label="Növbəti şəkil"
                  onClick={() => setMediaIndex((i) => Math.min(current.mediaList.length - 1, i + 1))}
                  disabled={mediaIndex === current.mediaList.length - 1}
                  style={{ position: 'absolute', zIndex: 4, right: 12, top: '40%', transform: 'translateY(-50%)', display: 'grid', placeItems: 'center', width: 38, height: 38, padding: 0, border: '1px solid rgba(167,139,250,.72)', borderRadius: 12, color: '#fff', background: 'linear-gradient(145deg, rgba(91,33,182,.96), rgba(49,46,129,.97))', boxShadow: '0 4px 16px rgba(76,29,149,.38), inset 0 1px 0 rgba(255,255,255,.16)', opacity: mediaIndex === current.mediaList.length - 1 ? .4 : 1 }}
                ><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h14" /><path d="m12 5 7 7-7 7" /></svg></button>
              </>
            )}
            <div className={styles.mediaOverlayPremium} />
            <div className={styles.userChipPremium}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 2, width: '100%', minWidth: 0 }}>
                {current.userId !== myId ? (
                  <button
                    type="button"
                    onClick={() => void handleToggleAuthorFollow()}
                    disabled={followBusy}
                    aria-label={isFollowingAuthor ? 'İzləmədən çıx' : 'İzlə'}
                    title={isFollowingAuthor ? 'İzlənilir' : 'İzlə'}
                    style={{
                      flex: '0 0 auto', width: 24, height: 24, borderRadius: 999,
                      display: 'grid', placeItems: 'center', padding: 0,
                      border: '1px solid rgba(190,170,255,.55)',
                      background: isFollowingAuthor ? 'rgba(99,102,241,.2)' : 'linear-gradient(135deg,#2563eb,#7c3aed 55%,#ec4899)',
                      color: '#fff', boxShadow: '0 0 10px rgba(124,58,237,.3)',
                      opacity: followBusy ? .65 : 1, cursor: followBusy ? 'wait' : 'pointer'
                    }}
                  >
                    {isFollowingAuthor ? (
                      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>
                    ) : (
                      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
                    )}
                  </button>
                ) : null}
                <AppLink href={`/profile?user=${current.userId}`} style={{ display: 'block', textDecoration: 'none', color: 'inherit', minWidth: 0, maxWidth: '100%' }}>
                  <p className={styles.userChipName}>
                    {current.boostedUntil ? '⚡ ' : ''}
                    {current.userName}
                  </p>
                  <p className={styles.userChipMeta}>
                    {current.userHandle}{current.userRegion ? ` · ${current.userRegion}` : ''}
                  </p>
                </AppLink>
              </div>
              {media.title?.trim() && !/^(video|şəkil) paylaşımı$/i.test(media.title.trim()) ? (
                <button
                  type="button"
                  className={`${styles.explorePostCaption} ${captionExpanded ? styles.explorePostCaptionExpanded : ''}`}
                  onClick={() => setCaptionExpanded((expanded) => !expanded)}
                  aria-expanded={captionExpanded}
                  aria-label={captionExpanded ? 'Video məlumatını yığ' : 'Video haqqında tam məlumatı aç'}
                >
                  {media.title}
                </button>
              ) : null}
            </div>
            <div className={styles.sideActionsPremium}>
              <button
                type="button"
                className={`${styles.actionBtnPremium} ${styles.actionBtnPremiumWithCount}`}
                onClick={handleLike}
                disabled={isMediaLiked}
                style={isMediaLiked ? { opacity: 0.7 } : undefined}
                aria-label="Bəyən"
              >
                <PostActionIcon kind={isMediaLiked ? 'like-active' : 'like'} alt="Bəyən" />
                {tapHeartNonce !== null && (
                  <span className={styles.videoTapHeart} key={tapHeartNonce} aria-hidden="true">
                    <svg viewBox="0 0 24 24" role="presentation">
                      <defs>
                        <linearGradient id="exploreTapHeartGradient" x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
                          <stop stopColor="#f9a8d4" />
                          <stop offset="0.42" stopColor="#c4b5fd" />
                          <stop offset="0.74" stopColor="#67e8f9" />
                          <stop offset="1" stopColor="#f9a8d4" />
                        </linearGradient>
                      </defs>
                      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78Z" fill="url(#exploreTapHeartGradient)" />
                    </svg>
                  </span>
                )}
                <span className={styles.actionCountPremium}>{media.likes}</span>
              </button>
              <button
                type="button"
                className={`${styles.actionBtnPremium} ${styles.actionBtnPremiumWithCount}`}
                onClick={openComments}
                aria-label="Şərh"
              >
                <PostActionIcon kind="comment" alt="Şərh" />
                <span className={styles.actionCountPremium}>{liveCommentCount}</span>
              </button>
              <button
                type="button"
                className={styles.actionBtnPremium}
                onClick={() => void handleShare()}
                aria-label="Paylaş"
              >
                <PostActionIcon kind="share" alt="Paylaş" />
              </button>
            </div>
          </div>
        )}
      </div>

      {showSearch && (
        <div className={styles.modalOverlay} onClick={() => setShowSearch(false)}>
          <div className={styles.modalSheet} onClick={(e) => e.stopPropagation()}>
            <h2 className={styles.modalTitle}>🔍 {t.explore.searchTitle}</h2>
            <div className={styles.searchControls}>
              <input
                className={styles.input}
                placeholder="Ad, nickname..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button type="button" className={styles.secondaryBtn} onClick={runUserSearch}>
                Saytda axtar
              </button>
              <select className={styles.input} value={region} onChange={(e) => setRegion(e.target.value)}>
                <option value="all">Bütün regionlar</option>
                <optgroup label="Azərbaycan bölgələri">
                  {AZ_REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                </optgroup>
                <option value="Beynəlxalq">Beynəlxalq</option>
              </select>
              <select className={styles.input} value={gender} onChange={(e) => setGender(e.target.value)}>
                <option value="all">Hamısı</option>
                <option value="Kişi">Kişi</option>
                <option value="Qadın">Qadın</option>
              </select>
              <button type="button" className={styles.primaryBtn} onClick={applyFilters}>{t.explore.filter}</button>
            </div>
            <div className={styles.searchResultsList}>
              {searchResults.map((u) => (
                <div key={u.id} className={styles.userResult}>
                  <NextImage unoptimized width={44} height={44} src={u.avatar || "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=100"} alt="" className={styles.avatar} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 800 }}>{u.name} {u.surname}</div>
                    <div style={{ fontSize: 12, color: "#94a3b8" }}>{u.handle}</div>
                  </div>
                  <AppLink
                    href={`/profile?user=${u.id}`}
                    className={styles.secondaryBtn}
                    style={{ textDecoration: "none", padding: "8px 12px", fontSize: 12, width: "auto", flexShrink: 0 }}
                    onClick={() => setShowSearch(false)}
                  >
                    {t.explore.viewProfile}
                  </AppLink>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showReport && (
        <div className={styles.modalOverlay} onClick={() => setShowReport(false)}>
          <div className={styles.modalSheet} onClick={(e) => e.stopPropagation()}>
            <h2 className={styles.modalTitle}>⚠️ {t.explore.report}</h2>
            <textarea
              className={styles.input}
              rows={4}
              placeholder="Səbəb..."
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
            />
            <button type="button" className={styles.dangerBtn} onClick={handleReport}>Göndər</button>
          </div>
        </div>
      )}

      {showShareSheet && (
        <div className={styles.modalOverlay} onClick={() => setShowShareSheet(false)}>
          <div className={`${styles.modalSheet} ${styles.shareSheet}`} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <h2 className={styles.modalTitle}>Paylaşımı göndər</h2>
              <button type="button" className={styles.shareCloseBtn} onClick={() => setShowShareSheet(false)} aria-label="Bağla">✕</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, margin: '12px 0 16px' }}>
              <button type="button" className={`${styles.secondaryBtn} ${styles.shareOutsideBtn}`} onClick={() => void shareOutsideGesbx()} style={{ minHeight: 58, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <svg aria-hidden="true" viewBox="0 0 24 24" width="23" height="23" fill="none" stroke="url(#shareArrowGradient)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <defs><linearGradient id="shareArrowGradient" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse"><stop stopColor="#60a5fa" /><stop offset="1" stopColor="#c084fc" /></linearGradient></defs>
                  <path d="M14 4h6v6" />
                  <path d="M20 4 10 14" />
                  <path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5" />
                </svg>
                <span>Digər tətbiqlərdə paylaş</span>
              </button>
              <button type="button" className={`${styles.secondaryBtn} ${styles.shareCopyBtn}`} onClick={() => void copyShareLink()} style={{ minHeight: 58, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <span className={styles.shareCopyIcon} aria-hidden="true">🔗︎</span><span>Bağlantını kopyala</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {commentsOpen && <PostCommentsSheet
        open={commentsOpen}
        postId={commentPostId}
        postTitle={commentPostTitle}
        postOwnerId={current?.userId}
        onClose={closeComments}
        currentUserId={myId}
        currentUserName={displayName}
        currentUserAvatar={currentUserAvatar || user?.photoURL || undefined}
      />}

      <AppBottomNav activeTab="explore" />
    </div>
  );
}
