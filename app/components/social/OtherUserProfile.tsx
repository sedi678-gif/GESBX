"use client";

import NextImage from 'next/image';
import { MembershipAction } from '@/app/components/alliance/MembershipActions';
import { useVideoViewReward } from "@/app/lib/useVideoViewReward";
import React, { useEffect, useState } from 'react';
import { privateMessagesRequest } from '@/app/lib/messageService';
import { useAppConfirm } from '@/context/AppConfirmContext';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db } from '@/firebase';
import Link from 'next/link';
import AppBottomNav from '@/app/components/AppBottomNav';
import {
  listenUserPosts,
  listenPostCommentCount,
  listenUserLikesReceived,
  listenUserViewsReceived,
  readCachedLikesReceived,
  readCachedViewsReceived,
  writeCachedLikesReceived,
  writeCachedViewsReceived,
  recordPostView,
  deletePost,
} from '@/app/lib/postsService';
import {
  getUserProfile,
  followUser,
  unfollowUser,
  listenIsFollowing,
  listenFollowCounts,
  reportContent,
} from '@/app/lib/socialService';
import { getPlayerCosmetics } from '@/app/components/shop/cosmeticsService';
import { PlayerCosmetics } from '@/app/components/alliance/types';
import ProfileHeroDisplay from '@/app/components/profile/ProfileHeroDisplay';
import VideoPostPreview from '@/app/components/profile/VideoPostPreview';
import { DEFAULT_BANNER } from '@/app/components/shop/cosmeticsConfig';
import FollowListSheet from '@/app/components/social/FollowListSheet';
import PostCommentsSheet from '@/app/components/social/PostCommentsSheet';
import { SocialPost } from '@/app/lib/socialTypes';
import { useCall } from '@/context/CallContext';
import { buildChatId } from '@/app/lib/messageService';
import styles from './social.module.css';
import profileStyles from '@/app/components/profile/profile.module.css';
import { isSuperAdmin } from '@/app/lib/adminConfig';
import { getFortressMarkerUrl, normalizeFortressLevel } from '@/app/lib/allianceFortressConfig';

const DEFAULT_AVATAR = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='50' fill='%23334155'/%3E%3Ccircle cx='50' cy='37' r='18' fill='%2394a3b8'/%3E%3Cpath d='M18 91c3-20 15-30 32-30s29 10 32 30' fill='%2394a3b8'/%3E%3C/svg%3E";

interface OtherUserProfileProps {
  targetUserId: string;
  myId: string;
  linkedPostId?: string | null;
  openComments?: boolean;
}

export default function OtherUserProfile(props: OtherUserProfileProps) {
  return <ViewedProfile key={JSON.stringify([props.myId, props.targetUserId, props.linkedPostId, props.openComments])} {...props} />;
}

function ViewedProfile({ targetUserId, myId, linkedPostId, openComments }: OtherUserProfileProps) {
  const confirmAction = useAppConfirm();
  const { activeCall, startCall, inviteUser } = useCall();
  const [profilePrivate, setProfilePrivate] = useState(false);
  const [showActivity, setShowActivity] = useState(true);
  const [profile, setProfile] = useState<{
    name: string;
    surname: string;
    handle: string;
    gender: string;
    avatar: string;
    bannerGradient: string;
    bannerImage: string;
    bio: string;
    frozen?: boolean;
    banned?: boolean;
  } | null>(null);
  const [cosmetics, setCosmetics] = useState<PlayerCosmetics | null>(null);
  const [publicPlayer, setPublicPlayer] = useState<{ allianceId?: string | null; allianceName?: string | null; score?: number } | null>(null);
  const [allianceFortress, setAllianceFortress] = useState<{ name: string; level: number } | null>(null);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [followers, setFollowers] = useState(0);
  const [following, setFollowing] = useState(0);
  const [storedLikes, setLikesReceived] = useState(() => readCachedLikesReceived(targetUserId));
  const likesReceived = Math.max(storedLikes, posts.reduce((sum, post) => sum + (Number(post.likes) || 0), 0));
  const [viewsReceived, setViewsReceived] = useState(() => readCachedViewsReceived(targetUserId));
  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [followListMode, setFollowListMode] = useState<'followers' | 'following' | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(linkedPostId || null);
  const selectedPost = posts.find(post => post.id === selectedId) ?? null;
  const setSelectedPost = (post: SocialPost | null) => setSelectedId(post?.id ?? null);
  const [commentCount, setCommentCount] = useState<{id:string; count:number} | null>(null);
  const selectedPostCommentCount = commentCount && commentCount.id === selectedPost?.id ? commentCount.count : Math.max(0, Number(selectedPost?.commentsCount) || 0);
  const [showPostComments, setShowPostComments] = useState(Boolean(openComments && linkedPostId));
  const [postMenuOpen, setPostMenuOpen] = useState(false);
  const [deletingPost, setDeletingPost] = useState(false);
  const [viewerProfile, setViewerProfile] = useState<{ name: string; surname?: string; avatar?: string } | null>(null);


  useEffect(() => {
    void (async () => {
      try {
        if (myId && myId !== targetUserId && /^\d+$/.test(myId)) {
          const privacy = await privateMessagesRequest<{ profilePublic: boolean; showActivity: boolean }>('profile-privacy', myId, 'GET', { targetId: targetUserId });
          setShowActivity(privacy.showActivity);
          if (!privacy.profilePublic) { setProfilePrivate(true); return; }
        }
        const u = await getUserProfile(targetUserId);
        if (!u) return;
        setProfile({
          name: u.name,
          surname: u.surname || '',
          handle: u.handle,
          gender: u.gender || '',
          avatar: u.avatar || DEFAULT_AVATAR,
          bannerGradient: u.bannerGradient || DEFAULT_BANNER,
          bannerImage: u.bannerImage || '',
          bio: u.bio || '',
          frozen: u.frozen,
          banned: u.banned,
        });
        try {
          const publicPlayerSnap = await getDoc(doc(db, 'public_players', targetUserId));
          if (publicPlayerSnap.exists()) {
            const publicData = publicPlayerSnap.data();
            setPublicPlayer({ allianceId: typeof publicData.allianceId === 'string' ? publicData.allianceId : null, allianceName: typeof publicData.allianceName === 'string' ? publicData.allianceName : null, score: Number(publicData.score) || 0 });
          }
        } catch (publicPlayerError) {
          console.warn('[OtherUserProfile] public player data unavailable:', publicPlayerError);
        }

        const totalLikes = Math.max(Number(u.likesReceived) || 0, readCachedLikesReceived(targetUserId));
        writeCachedLikesReceived(targetUserId, totalLikes);
        setLikesReceived(totalLikes);
        setViewsReceived(Math.max(Number(u.viewsReceived) || 0, readCachedViewsReceived(targetUserId)));
        try {
          setCosmetics(await getPlayerCosmetics(targetUserId));
        } catch (cosmeticsError) {
          console.warn('[OtherUserProfile] cosmetics unavailable:', cosmeticsError);
          setCosmetics(null);
        }
      } catch (error) {
        console.error('[OtherUserProfile] profile load failed:', error);
        setProfile(null);
      } finally {
        setLoading(false);
      }
    })();
  }, [targetUserId, myId]);

  useEffect(() => {
    if (loading || !profile || profile.frozen || profile.banned || profilePrivate || !showActivity) return;
    return listenUserPosts(targetUserId, setPosts);
  }, [targetUserId, loading, profile, profilePrivate, showActivity]);

  // Qala səviyyəsi istifadəçiyə deyil, onun ittifaqına məxsusdur.
  // Bütün üzvlərin profilləri eyni ittifaq sənədini canlı izləyir.
  useEffect(() => {
    const allianceId = publicPlayer?.allianceId;
    if (!allianceId) {
      setAllianceFortress(null);
      return;
    }
    return onSnapshot(doc(db, 'alliances', allianceId), (snapshot) => {
      if (!snapshot.exists()) {
        setAllianceFortress(null);
        return;
      }
      const data = snapshot.data();
      setAllianceFortress({
        name: String(data.name || publicPlayer?.allianceName || 'İttifaq'),
        level: normalizeFortressLevel(data.fortressLevel),
      });
    }, (error) => {
      console.warn('[OtherUserProfile] alliance fortress unavailable:', error);
      setAllianceFortress(null);
    });
  }, [publicPlayer?.allianceId, publicPlayer?.allianceName]);

  useEffect(() => {
    let active = true;
    if (!myId || myId === 'anonim_user_id' || myId === 'guest') return;
    void getUserProfile(myId).then((user) => {
      if (active && user) setViewerProfile({ name: user.name || 'İstifadəçi', surname: user.surname || '', avatar: user.avatar || '' });
    }).catch((error) => console.warn('[OtherUserProfile] viewer profile unavailable:', error));
    return () => { active = false; };
  }, [myId]);

  useEffect(() => {
    return listenUserLikesReceived(targetUserId, (likes) => {
      writeCachedLikesReceived(targetUserId, likes);
      setLikesReceived(likes);
    });
  }, [targetUserId]);

  useEffect(() => {
    return listenUserViewsReceived(targetUserId, (views) => {
      writeCachedViewsReceived(targetUserId, views);
      setViewsReceived(views);
    });
  }, [targetUserId]);

  const visiblePostId = selectedPost?.id;
  const visiblePostType = selectedPost?.mediaType;
  const trackVideo = useVideoViewReward(myId, !profilePrivate && showActivity && visiblePostType === 'video' ? visiblePostId : undefined, targetUserId);
  useEffect(() => {
    if (!visiblePostId || !/^\d+$/.test(myId) || myId === targetUserId || profilePrivate || !showActivity) return;
    void recordPostView(visiblePostId, myId, targetUserId, visiblePostType === "image").catch(error =>
      console.warn('[Profile] view event failed:', error));
  }, [visiblePostId, visiblePostType, myId, targetUserId, profilePrivate, showActivity]);

  useEffect(() => {
    const live = posts.reduce((sum, post) => sum + (Number(post.likes) || 0), 0);
    if (live <= 0) return;
    if (live > readCachedLikesReceived(targetUserId)) {
      writeCachedLikesReceived(targetUserId, live);
    }
  }, [posts, targetUserId]);

  useEffect(() => {
    return listenFollowCounts(targetUserId, (f1, f2) => {
      setFollowers(f1);
      setFollowing(f2);
    });
  }, [targetUserId]);

  useEffect(() => {
    if (!myId || myId === targetUserId) return;
    return listenIsFollowing(myId, targetUserId, setIsFollowing);
  }, [myId, targetUserId]);

  useEffect(() => {
    if (!visiblePostId) return;
    return listenPostCommentCount(visiblePostId, count => setCommentCount({id:visiblePostId, count}));
  }, [visiblePostId]);

  const handleFollow = async () => {
    if (!myId || myId === 'anonim_user_id' || myId === 'guest' || followBusy) {
      alert('Takib etmək üçün hesabınıza daxil olun.');
      return;
    }
    if (isFollowing && !(await confirmAction('Bu istifadəçini izləmədən çıxarmaq istəyirsiniz?', { title: 'İzləmədən çıx', confirmLabel: 'Bəli' }))) return;
    setFollowBusy(true);
    try {
      if (isFollowing) await unfollowUser(myId, targetUserId);
      else await followUser(myId, targetUserId);
    } catch (error) {
      console.error('[OtherUserProfile] follow action failed:', error);
      alert('Takib əməliyyatı alınmadı. Bir daha cəhd edin.');
    } finally {
      setFollowBusy(false);
    }
  };

  const handleDeleteSelectedPost = async () => {
    if (!selectedPost || !(myId === targetUserId || isSuperAdmin(myId)) || deletingPost) return;
    if (!(await confirmAction('Bu paylaşımı silmək istəyirsiniz?', { danger: true, confirmLabel: 'Sil' }))) return;
    setDeletingPost(true);
    try {
      await deletePost(selectedPost.id, myId);
      setPosts((previous) => previous.filter((post) => post.id !== selectedPost.id));
      setSelectedPost(null);
      setShowPostComments(false);
      setPostMenuOpen(false);
      alert('Paylaşım silindi.');
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Paylaşım silinmədi.');
    } finally {
      setDeletingPost(false);
    }
  };

  const handleProfileCall = async (callType: 'voice' | 'video') => {
    if (!myId || myId === 'anonim_user_id' || myId === 'guest' || myId === targetUserId) {
      alert('Zəng etmək üçün hesabınıza daxil olun.');
      return;
    }
    const displayName = [profile?.name, profile?.surname].filter(Boolean).join(' ') || profile?.handle || 'İstifadəçi';
    if (activeCall) {
      await inviteUser(targetUserId, displayName, profile?.avatar);
      return;
    }
    await startCall({
      calleeId: targetUserId,
      calleeName: displayName,
      calleeAvatar: profile?.avatar || '',
      chatId: buildChatId(String(myId), targetUserId),
      callType,
    });
  };

  const handleReport = async () => {
    if (!reportReason.trim()) return;
    try {
      await reportContent({
        reporterId: myId,
        targetUserId,
        reason: reportReason.trim(),
        type: 'user',
      });
      alert('Şikayət admin panelə göndərildi.');
      setReportReason('');
      setShowReport(false);
    } catch (err) {
      console.error(err);
      alert('Şikayət göndərilmədi.');
    }
  };

  if (loading) {
    return (
      <div className={profileStyles.profileWorld} style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div className={profileStyles.profileGlow} aria-hidden />
        <span style={{ position: 'relative', zIndex: 1, color: '#94a3b8' }}>Yüklənir...</span>
      </div>
    );
  }

  if (!profile || profile.frozen || profile.banned) {
    return (
      <div className={profileStyles.profileWorld} style={{ minHeight: '100vh', padding: 40, textAlign: 'center' }}>
        <div className={profileStyles.profileGlow} aria-hidden />
        <p style={{ color: '#94a3b8' }}>
          {profilePrivate ? 'Bu profil sahibinin seçimi ilə gizlidir.' : !profile
            ? 'Profil tapılmadı.'
            : profile.banned
              ? 'Bu hesab bağlanıb.'
              : 'Bu hesab dondurulub.'}
        </p>
        <Link href="/explore" className={styles.primaryBtn} style={{ display: 'inline-block', marginTop: 16, textDecoration: 'none', width: 'auto', padding: '12px 24px' }}>
          Kəşf et-ə qayıt
        </Link>
        <AppBottomNav activeTab="profile" />
      </div>
    );
  }

  return (
    <div className={profileStyles.profileWorld}>
      <div className={profileStyles.profileGlow} aria-hidden />
      <header className={profileStyles.profileTopBar}>
        <div className={profileStyles.profileTopLeft}>
          <Link href="/explore" className={profileStyles.settingsBtn} aria-label="Kəşf et-ə qayıt" style={{ color: '#fff', display: 'grid', placeItems: 'center', width: 40, height: 40, padding: 0, border: '1px solid rgba(167,139,250,.72)', borderRadius: 12, background: 'linear-gradient(145deg, rgba(91,33,182,.96), rgba(49,46,129,.97))', boxShadow: '0 4px 16px rgba(76,29,149,.38), inset 0 1px 0 rgba(255,255,255,.16)' }}><svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5" /><path d="m12 5-7 7 7 7" /></svg></Link>
          <div>
            <p className={profileStyles.profileEyebrow}>GESBX İSTİFADƏÇİ PROFİLİ</p>
            <h1 className={profileStyles.profileTopTitle}>👤 Profil</h1>
          </div>
        </div>
      </header>

      <ProfileHeroDisplay
        name={profile.name}
        surname={profile.surname}
        avatar={profile.avatar}
        handle={profile.handle}
        metaExtra={`${profile.gender} · ID ${targetUserId}`}
        cosmetics={cosmetics}
        bannerFallback={profile.bannerGradient}
        bannerImage={profile.bannerImage || undefined}
      >
        <div className={profileStyles.statPills}>
          <button type="button" className={`${profileStyles.statPill} ${profileStyles.statPillBtn}`} onClick={() => setFollowListMode('followers')}>
            <span className={profileStyles.statPillValue}>{followers}</span><span className={profileStyles.statPillLabel}>İzləyici</span>
          </button>
          <button type="button" className={`${profileStyles.statPill} ${profileStyles.statPillBtn}`} onClick={() => setFollowListMode('following')}>
            <span className={profileStyles.statPillValue}>{following}</span><span className={profileStyles.statPillLabel}>İzlənən</span>
          </button>
          <div className={profileStyles.statPill}><span className={profileStyles.statPillValue}>{likesReceived}</span><span className={profileStyles.statPillLabel}>Bəyənmə</span></div>
          <div className={profileStyles.statPill}><span className={profileStyles.statPillValue}>{viewsReceived}</span><span className={profileStyles.statPillLabel}>İzlənmə</span></div>
        </div>

        <div className={styles.profileActionRow} style={{ position: 'relative', zIndex: 1, margin: '14px 16px 18px' }}>
          <MembershipAction target={targetUserId} />
          <Link href={`/messages?user=${targetUserId}`} className={styles.profileActionBtn}>
            💬 Mesaj yaz
          </Link>
          {activeCall ? (
            <button type="button" className={styles.profileActionBtn} onClick={() => void handleProfileCall('voice')} disabled={!myId || myId === 'anonim_user_id' || myId === 'guest'}>
              ➕ Zəngə əlavə et
            </button>
          ) : (
            <>
              <button type="button" className={styles.profileActionBtn} onClick={() => void handleProfileCall('voice')} disabled={!myId || myId === 'anonim_user_id' || myId === 'guest'}>
                📞 Səsli zəng
              </button>
              <button type="button" className={styles.profileActionBtn} onClick={() => void handleProfileCall('video')} disabled={!myId || myId === 'anonim_user_id' || myId === 'guest'}>
                📹 Video zəng
              </button>
            </>
          )}
          <button type="button" className={styles.profileActionBtn} onClick={handleFollow} disabled={followBusy || !myId || myId === "anonim_user_id" || myId === "guest"}>
            {followBusy ? 'Gözləyin…' : isFollowing ? '✓ Takib edilir' : '➕ Takip et'}
          </button>
          <button type="button" className={`${styles.profileActionBtn} ${styles.profileActionDanger}`} onClick={() => setShowReport(true)}>
            ⚠️ Şikayət
          </button>
        </div>
      </ProfileHeroDisplay>

      <div style={{ position: 'relative', zIndex: 1, padding: '0 20px 100px' }}>
        {profile.bio && <div style={{ margin: '0 0 18px', padding: '14px 16px', borderRadius: 18, background: 'rgba(8,12,28,.78)', border: '1px solid rgba(34,211,238,.18)', color: '#cbd5e1', fontSize: 13, lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{profile.bio}</div>}
        <section aria-label="İttifaq və reytinq" style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginBottom: 18 }}>
          <div style={{ minWidth: 0, padding: '14px 12px', borderRadius: 16, background: 'rgba(8,12,28,.82)', border: '1px solid rgba(99,102,241,.28)' }}>
            <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 800, marginBottom: 6 }}>🛡️ İTTİFAQ</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {allianceFortress && <NextImage unoptimized width={48} height={52} src={getFortressMarkerUrl(allianceFortress.level)} alt={`${allianceFortress.name} qalası`} style={{ width: 48, height: 52, objectFit: 'contain', flex: '0 0 auto' }} />}
              <div style={{ minWidth: 0 }}>
                <div style={{ color: '#f8fafc', fontSize: 14, fontWeight: 800, overflowWrap: 'anywhere' }}>{allianceFortress?.name || publicPlayer?.allianceName || 'İttifaqa qoşulmayıb'}</div>
                {allianceFortress && <div style={{ color: '#c4b5fd', fontSize: 12, fontWeight: 800, marginTop: 4 }}>🏰 Qala səviyyəsi: Lv.{allianceFortress.level}</div>}
              </div>
            </div>
          </div>
          <div style={{ minWidth: 0, padding: '14px 12px', borderRadius: 16, background: 'rgba(8,12,28,.82)', border: '1px solid rgba(236,72,153,.28)' }}>
            <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 800, marginBottom: 6 }}>🏆 REYTİNQ</div>
            <div style={{ color: '#f8fafc', fontSize: 14, fontWeight: 800 }}>{Math.max(0, Math.floor(publicPlayer?.score || 0))} xal</div>
          </div>
        </section>
        <div style={{ fontSize: 13, fontWeight: 800, color: '#e2e8f0', marginBottom: 8 }}>
          Paylaşımlar · {posts.length}
        </div>
        {posts.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 24, color: '#64748b', fontSize: 13 }}>Paylaşım yoxdur</div>
        ) : (
          <div className={styles.postGrid} style={{ padding: 0 }}>
            {posts.map((post, index) => (
              <button key={post.id} type="button" className={styles.postThumb} onClick={() => { setSelectedPost(post); setShowPostComments(false); }} aria-label="Paylaşımı aç">
                {post.mediaType === 'video' ? (
                  <VideoPostPreview src={post.mediaUrl} thumbnailUrl={post.thumbnailUrl} priority={index < 3} />
                ) : (
                  <NextImage unoptimized width={640} height={640} src={post.mediaUrl} alt={post.title} />
                )}
              </button>
            ))}
          </div>
        )}
      </div>


      {selectedPost && (
        <div className={styles.modalOverlay} onClick={() => { setSelectedPost(null); setShowPostComments(false); }}>
          <section className={styles.modalSheet} role="dialog" aria-modal="true" aria-label="Video paylaşımı" onClick={(event) => event.stopPropagation()} style={{ maxHeight: '92dvh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <strong style={{ color: '#f8fafc', fontSize: 15 }}>{selectedPost.title || 'Paylaşım'}</strong>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {(myId === targetUserId || isSuperAdmin(myId)) && <div style={{ position: 'relative' }}><button type="button" aria-label="Paylaşım menyusu" aria-expanded={postMenuOpen} onClick={() => setPostMenuOpen((open) => !open)} style={{ border: 0, background: 'transparent', color: '#fff', fontSize: 25 }}>⋮</button>{postMenuOpen && <div role="menu" style={{ position: 'absolute', right: 0, top: 32, zIndex: 5, minWidth: 130, padding: 6, borderRadius: 10, background: '#111827', border: '1px solid rgba(255,255,255,.18)' }}><button type="button" role="menuitem" disabled={deletingPost} onClick={() => void handleDeleteSelectedPost()} style={{ width: '100%', padding: 10, border: 0, background: 'transparent', color: '#ff5b64', textAlign: 'left', fontWeight: 700 }}>{deletingPost ? 'Silinir…' : 'Sil'}</button></div>}</div>}
              <button type="button" onClick={() => { setSelectedPost(null); setShowPostComments(false); }} aria-label="Bağla" style={{ border: 0, background: 'transparent', color: '#fff', fontSize: 22 }}>✕</button>
              </div>
            </div>
            <div style={{ width: '100%', maxHeight: '58dvh', marginTop: 10, background: '#000', borderRadius: 12, overflow: 'hidden', display: 'grid', placeItems: 'center' }}>
              {selectedPost.mediaType === 'video'
                ? <video key={selectedPost.id} onTimeUpdate={event => trackVideo(event.currentTarget)} src={selectedPost.mediaUrl} poster={selectedPost.thumbnailUrl} controls autoPlay playsInline style={{ width: '100%', maxHeight: '58dvh', objectFit: 'contain' }} />
                : <NextImage unoptimized width={640} height={640} src={selectedPost.mediaUrl} alt={selectedPost.title} style={{ height: 'auto', width: '100%', maxHeight: '58dvh', objectFit: 'contain' }} />}
            </div>
            <button type="button" className={styles.primaryBtn} onClick={() => setShowPostComments(true)} style={{ marginTop: 12 }}>
              💬 Şərhlər ({selectedPostCommentCount}) · Şərh yaz / Cavab ver
            </button>
          </section>
        </div>
      )}

      <PostCommentsSheet
        open={showPostComments && Boolean(selectedPost)}
        postId={selectedPost?.id || null}
        postTitle={selectedPost?.title}
        postOwnerId={selectedPost?.userId}
        onClose={() => setShowPostComments(false)}
        currentUserId={myId}
        currentUserName={`${viewerProfile?.name || 'İstifadəçi'} ${viewerProfile?.surname || ''}`.trim()}
        currentUserAvatar={viewerProfile?.avatar}
      />

      {showReport && (
        <div className={styles.modalOverlay} onClick={() => setShowReport(false)}>
          <div className={styles.modalSheet} onClick={(e) => e.stopPropagation()}>
            <h2 className={styles.modalTitle}>⚠️ Şikayət et</h2>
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

      <FollowListSheet
        open={followListMode !== null}
        onClose={() => setFollowListMode(null)}
        userId={targetUserId}
        mode={followListMode ?? 'followers'}
        title={followListMode === 'following' ? 'İzlənənlər' : 'İzləyicilər'}
        emptyText={followListMode === 'following' ? 'Heç kimi izləmir.' : 'Hələ izləyici yoxdur.'}
      />

      <AppBottomNav activeTab="profile" />
    </div>
  );
}
