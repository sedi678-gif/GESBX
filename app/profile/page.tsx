"use client";

import React, { useState, useEffect, Suspense, useRef, useCallback } from 'react';
import { useAppConfirm } from '@/context/AppConfirmContext';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import AllianceProfileCard from '@/app/components/alliance/AllianceProfileCard';
import { useUser } from '@/context/UserContext';
import { useSettings } from '@/context/SettingsContext';
import { ensurePlayerProfile } from '@/app/components/alliance/allianceService';
import { notifyUserIdChanged } from '@/app/lib/userId';
import {
  createPost,
  createPostAlbum,
  listenUserPosts,
  toggleLikePost,
  listenUserLikedPostIds,
  listenUserLikesReceived,
  reconcileUserLikesReceived,
  listenUserViewsReceived,
  readCachedViewsReceived,
  writeCachedViewsReceived,
  readCachedLikesReceived,
  writeCachedLikesReceived,
  deleteOwnPost,
  preparePostMediaFile,
} from '@/app/lib/postsService';
import {
  ensureFirebaseAuth,
  linkCurrentAccountToEmail,
  refreshEmailVerification,
} from '@/app/lib/firebaseAuth';
import { SocialPost } from '@/app/lib/socialTypes';
import { listenFollowCounts, reportContent } from '@/app/lib/socialService';
import AppBottomNav from '@/app/components/AppBottomNav';
import NotificationBell from '@/app/components/NotificationBell';
import AdminPanel from '@/app/components/admin/AdminPanel';
import { isSuperAdmin } from '@/app/lib/adminConfig';
import {
  listenUserProfileMedia,
  updateProfileAvatar,
  updateProfileBanner,
  removeProfileAvatar,
  removeProfileBanner,
} from '@/app/lib/profileMediaService';
import PostActionIcon from '@/app/components/social/PostActionIcon';
import OtherUserProfile from '@/app/components/social/OtherUserProfile';
import PostCommentsSheet from '@/app/components/social/PostCommentsSheet';
import FollowListSheet from '@/app/components/social/FollowListSheet';
import AppLink from '@/app/components/AppLink';
import ProfileHeroDisplay from '@/app/components/profile/ProfileHeroDisplay';
import VideoPostPreview from '@/app/components/profile/VideoPostPreview';
import ProfilePhotoEditorModal from '@/app/components/profile/ProfilePhotoEditorModal';
import { ProfileCropKind } from '@/app/lib/profileImageCrop';
import socialStyles from '@/app/components/social/social.module.css';
import profileStyles from '@/app/components/profile/profile.module.css';
import { collection, doc, getDoc, getDocs, onSnapshot, query, setDoc, where } from 'firebase/firestore';
import { auth, db } from '@/firebase';
import { setProPanelActive } from '@/app/lib/userPlan';
import { callSecureApi, getFirebaseInstallationId, createSecureOperationId } from '@/app/lib/secureFunctions';
import GoogleAdButton from '@/app/components/alliance/GoogleAdButton';
import {
  activateDiscoverBoost,
  type DiscoverBoost,
  type DiscoverBoostOption,
  fetchDiscoverBoostOptions,
  DISCOVER_BOOST_OPTIONS,
  isDiscoverBoostActive,
  listenUserDiscoverBoosts,
} from '@/app/lib/discoverBoost';

interface GiftItem {
  id: number;
  name: string;
  icon: string;
  price: number;
}

interface PostItem {
  id: string;
  userId: string;
  moderationStatus: 'approved' | 'pending' | 'rejected';
  title: string;
  mediaUrl: string;
  thumbnail: string;
  mediaType: 'video' | 'image';
  views: number;
  likes: number;
  isLiked: boolean;
  isSaved: boolean;
  receivedGifts: GiftItem[];
  createdAt: number;
  expiresAt: number;
}

interface Stats {
  followers: number;
  following: number;
  likes: number;
  viewsReceived: number;
  activeSeasonScore: number;
}

const availableGifts: GiftItem[] = [
  { id: 1, name: "Qızılgül 🌹", icon: "🌹", price: 10 },
  { id: 2, name: "Ulduz ⭐", icon: "⭐", price: 25 },
  { id: 3, name: "Super Avtomobil 🏎️", icon: "🏎️", price: 100 },
  { id: 4, name: "Tac 👑", icon: "👑", price: 250 },
  { id: 5, name: "Almaz 💎", icon: "💎", price: 500 }
];

const translations = {
  az: {
    registerTitle: "Profil Yarat & Qeydiyyat",
    registerSubtitle: "Məlumatlarını doldur, şərtləri qəbul et və unikal ID qazan.",
    name: "Ad",
    surname: "Soyad",
    handle: "Nickname (İstifadəçi adı)",
    gender: "Cins",
    male: "Kişi",
    female: "Qadın",
    birthDate: "Doğum Tarixi",
    termsAccept: "İstifadəçi razılaşmasını oxudum və bütün şərtləri qəbul edirəm.",
    submitBtn: "Qeydiyyatı Tamamla & Profil Yarat",
    wallet: "Cüzdan Balansı",
    newPost: "Yeni Paylaşım (24 saat)",
    hide: "🙈 Gizlə",
    show: "👁️ Göstər",
    followers: "İzləyici",
    following: "İzlənən",
    followersList: "İzləyicilər",
    followingList: "İzlənənlər",
    emptyFollowers: "Hələ izləyici yoxdur.",
    emptyFollowing: "Heç kimi izləmir.",
    gifts: "Hədiyyələr",
    likes: "Bəyənmə",
    views: "İzlənmə sayı",
    allianceTitle: "İTTİFAQ (ALLIANCE)",
    noAllianceTitle: "Aktiv İttifaq yoxdur",
    noAllianceDesc: "Hələ heç bir ittifaqa qoşulmamısan",
    status: "STATUS",
    free: "Sərbəst",
    rating: "REYTİNQ",
    joinAlliance: "🛡️ İttifaqa Qoşul",
    rankTitle: "REYTİNQ VƏ NİŞAN",
    activeSeason: "Aktiv Sezon",
    score: "Xal",
    giftGallery: "Hədiyyələr Sərgisi",
    noGifts: "Hələ heç bir hədiyyə almamısan.",
    postsTitle: "Paylaşımlar (24 Saatlıq)",
    postsSubtitle: "Paylaşılan məzmunlar 24 saat sonra Kəşfet-dən avtomatik silinir.",
    total: "Cəmi",
    noPosts: "Aktiv paylaşımlarınız yoxdur",
    noPostsHint: "İlk paylaşımı etmək üçün \"+\" düyməsinə toxun"
  },
  ru: {
    registerTitle: "Создать профиль & Регистрация",
    registerSubtitle: "Заполните данные, примите условия.",
    name: "Имя",
    surname: "Фамилия",
    handle: "Никнейм",
    gender: "Пол",
    male: "Мужской",
    female: "Женский",
    birthDate: "Дата рождения",
    termsAccept: "Я принимаю условия.",
    submitBtn: "Завершить регистрацию",
    wallet: "Баланс",
    newPost: "Новый пост",
    hide: "🙈 Скрыть",
    show: "👁️ Показать",
    followers: "Подписчики",
    following: "Подписки",
    followersList: "Подписчики",
    followingList: "Подписки",
    emptyFollowers: "Пока нет подписчиков.",
    emptyFollowing: "Никого не отслеживает.",
    gifts: "Подарки",
    likes: "Лайки",
    views: "Просмотры",
    allianceTitle: "АЛЬЯНС",
    noAllianceTitle: "Нет альянса",
    noAllianceDesc: "Вы не состоите в альянсе",
    status: "СТАТУС",
    free: "Свободный",
    rating: "РЕЙТИНГ",
    joinAlliance: "🛡️ Вступить",
    rankTitle: "РЕЙТИНГ",
    activeSeason: "Сезон",
    score: "Очки",
    giftGallery: "Галерея подарков",
    noGifts: "Нет подарков",
    postsTitle: "Публикации",
    postsSubtitle: "Удаляются через 24 часа",
    total: "Всего",
    noPosts: "Активных публикаций нет",
    noPostsHint: "Нажми «+», чтобы сделать первую публикацию!"
  },
  en: {
    registerTitle: "Create Profile & Register",
    registerSubtitle: "Fill in your details.",
    name: "First Name",
    surname: "Last Name",
    handle: "Username",
    gender: "Gender",
    male: "Male",
    female: "Female",
    birthDate: "Birth Date",
    termsAccept: "I accept the terms.",
    submitBtn: "Complete Registration",
    wallet: "Wallet Balance",
    newPost: "New Post",
    hide: "🙈 Hide",
    show: "👁️ Show",
    followers: "Followers",
    following: "Following",
    followersList: "Followers",
    followingList: "Following",
    emptyFollowers: "No followers yet.",
    emptyFollowing: "Not following anyone yet.",
    gifts: "Gifts",
    likes: "Likes",
    views: "Views",
    allianceTitle: "ALLIANCE",
    noAllianceTitle: "No Alliance",
    noAllianceDesc: "No active alliance",
    status: "STATUS",
    free: "Free",
    rating: "RATING",
    joinAlliance: "🛡️ Join Alliance",
    rankTitle: "RATING",
    activeSeason: "Season",
    score: "Score",
    giftGallery: "Gift Gallery",
    noGifts: "No gifts",
    postsTitle: "Posts",
    postsSubtitle: "Deleted after 24 hours",
    total: "Total",
    noPosts: "You have no active posts",
    noPostsHint: "Tap + to share your first post!"
  },
  tr: {
    registerTitle: "Profil Oluştur & Kayıt",
    registerSubtitle: "Bilgilerini doldur, şartları kabul et.",
    name: "Ad",
    surname: "Soyad",
    handle: "Kullanıcı adı",
    gender: "Cinsiyet",
    male: "Erkek",
    female: "Kadın",
    birthDate: "Doğum tarihi",
    termsAccept: "Şartları okudum ve kabul ediyorum.",
    submitBtn: "Kaydı tamamla ve profil oluştur",
    wallet: "Cüzdan bakiyesi",
    newPost: "Yeni paylaşım",
    hide: "🙈 Gizle",
    show: "👁️ Göster",
    followers: "Takipçi",
    following: "Takip",
    followersList: "Takipçiler",
    followingList: "Takip edilenler",
    emptyFollowers: "Henüz takipçi yok.",
    emptyFollowing: "Kimseyi takip etmiyor.",
    gifts: "Hediyeler",
    likes: "Beğeni",
    views: "Görüntülenme",
    allianceTitle: "İTTİFAK",
    noAllianceTitle: "Aktif ittifak yok",
    noAllianceDesc: "Henüz bir ittifaka katılmadın",
    status: "DURUM",
    free: "Serbest",
    rating: "SIRALAMA",
    joinAlliance: "🛡️ İttifaka katıl",
    rankTitle: "SIRALAMA VE ROZET",
    activeSeason: "Aktif sezon",
    score: "Puan",
    giftGallery: "Hediye galerisi",
    noGifts: "Henüz hediye yok.",
    postsTitle: "Paylaşımlar (24 saat)",
    postsSubtitle: "Paylaşımlar 24 saat sonra silinir.",
    total: "Toplam",
    noPosts: "Aktif paylaşımın yok",
    noPostsHint: "İlk paylaşım için + düğmesini kullan!"
  }
};

const DEFAULT_PROFILE_USER = {
  id: '',
  name: '',
  surname: '',
  handle: '',
  gender: 'Kişi',
  birthDate: '',
  avatar: 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=300&q=80',
  bannerImage: '',
  bannerGradient: 'linear-gradient(135deg, #ec4899 0%, #8b5cf6 45%, #06b6d4 100%)',
  bio: 'Yeni başlanğıc 🚀',
  allianceName: '',
};

function readStoredProfile(firebaseUid: string | null) {
  if (typeof window === 'undefined') return null;
  try {
    const savedUser = localStorage.getItem('app_current_user_v6');
    if (!savedUser) return null;
    const parsed = JSON.parse(savedUser);
    // Never reuse another Firebase account's cached profile (for example ID 98).
    if (!firebaseUid || parsed?.firebaseUid !== firebaseUid) return null;
    const savedAlliance = localStorage.getItem('app_user_alliance_name') || '';
    return { ...parsed, allianceName: savedAlliance || parsed.allianceName || '' };
  } catch {
    return null;
  }
}

function ProfileBootSkeleton() {
  return (
    <div className={profileStyles.bootSkeleton}>
      <div className={profileStyles.bootPulse} />
    </div>
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<ProfileBootSkeleton />}>
      <ProfilePageContent />
    </Suspense>
  );
}

function ProfilePageContent() {
  const confirmAction = useAppConfirm();
  const searchParams = useSearchParams();
  const viewUserId = searchParams.get('user');
  const viewPostId = searchParams.get('post');
  const openPostComments = searchParams.get('comments') === '1';

  const { manat, playerProfile, spendManat, userId, user: firebaseUser, authReady } = useUser();
  const { language: settingsLang, setLanguage: setSettingsLang } = useSettings();
  const language = settingsLang;
  const t = translations[language] ?? translations.az;
  const [stats, setStats] = useState<Stats>({ followers: 0, following: 0, likes: 0, viewsReceived: 0, activeSeasonScore: 0 });
  const [dailyXp, setDailyXp] = useState(0);
  const [followListMode, setFollowListMode] = useState<'followers' | 'following' | null>(null);

  const [currentUser, setCurrentUser] = useState(DEFAULT_PROFILE_USER);
  const [isRegistered, setIsRegistered] = useState(false);
  const [profileBooting, setProfileBooting] = useState(true);
  const [resolvedProfileRoute, setResolvedProfileRoute] = useState('');
  const [inputName, setInputName] = useState('');
  const [inputSurname, setInputSurname] = useState('');
  const [inputHandle, setInputHandle] = useState('');
  const [inputGender, setInputGender] = useState('Kişi');
  const [inputBirthDate, setInputBirthDate] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [photoEditor, setPhotoEditor] = useState<{ kind: ProfileCropKind; file: File } | null>(null);
  const [profileEditOpen, setProfileEditOpen] = useState(false);
  const [editProfileFirstName, setEditProfileFirstName] = useState('');
  const [editProfileLastName, setEditProfileLastName] = useState('');
  const [editProfileBio, setEditProfileBio] = useState('');
  const [savingProfileDetails, setSavingProfileDetails] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);
  const mediaSyncPausedRef = useRef(false);

  const restoreExistingProfile = async (expectedFirebaseUid?: string) => {
    try {
      const signedInUser = await ensureFirebaseAuth();
      if (
        !signedInUser ||
        signedInUser.isAnonymous ||
        (expectedFirebaseUid && signedInUser.uid !== expectedFirebaseUid)
      ) return;

      // Query users only: Firestore rules intentionally restrict listing the
      // private players collection to moderators. Public user docs are UID-filtered.
      const snap = await getDocs(
        query(collection(db, 'users'), where('firebaseUid', '==', signedInUser.uid))
      );

      if (!snap.empty) {
        const docSnap = snap.docs[0];
        const data = docSnap.data() as Record<string, unknown>;
        const playerId = docSnap.id;
        const privateProfile = await getDoc(doc(db, 'private_user_profiles', signedInUser.uid));
        const privateData = privateProfile.exists() ? privateProfile.data() : {};

        const savedAlliance = ''; // Account-specific alliance data comes from Firestore, never another account's local cache.

        const restoredUser = {
          id: playerId,
          firebaseUid: signedInUser.uid,
          name: (data.name || data.displayName || '') as string,
          surname: (data.surname || '') as string,
          handle: (data.handle || '') as string,
          gender: (data.gender || 'Kişi') as string,
          birthDate: (privateData.birthDate || data.birthDate || '') as string,
          avatar: (data.avatar || 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&w=300&q=80') as string,
          bannerImage: (data.bannerImage || '') as string,
          bannerGradient: (data.bannerGradient || 'linear-gradient(135deg, #ec4899 0%, #8b5cf6 45%, #06b6d4 100%)') as string,
          bio: (data.bio || 'Yeni başlayançı 🚀') as string,
          allianceName: (savedAlliance || (data.allianceName || '') as string) as string,
          role: (data.role || 'user') as string,
          createdAt: (data.createdAt || Date.now()) as number,
        };

        await ensurePlayerProfile(playerId, `${restoredUser.name} ${restoredUser.surname}`.trim(), signedInUser.uid);
        setCurrentUser(restoredUser);
        setIsRegistered(true);
        localStorage.setItem('app_current_user_v6', JSON.stringify(restoredUser));
        notifyUserIdChanged();
      }
    } catch (err) {
      console.error('Profil bərpası xətası:', err);
    }
  };

  useEffect(() => {
    if (viewUserId) {
      setProfileBooting(false);
      setResolvedProfileRoute(`user:${viewUserId}`);
      return;
    }
    if (!authReady) {
      setProfileBooting(true);
      return;
    }

    let cancelled = false;
    const loadAccountProfile = async () => {
      setProfileBooting(true);
      const stored = readStoredProfile(firebaseUser?.uid ?? null);
      if (stored) {
        setCurrentUser(stored);
        setIsRegistered(true);
        localStorage.setItem('app_current_user_v6', JSON.stringify(stored));
        notifyUserIdChanged();
      } else {
        // Do not leave the previous account's profile visible while this
        // Firebase UID is checked for its own profile.
        setCurrentUser(DEFAULT_PROFILE_USER);
        setIsRegistered(false);
        await restoreExistingProfile(firebaseUser?.uid);
      }
      if (!cancelled) {
        setProfileBooting(false);
        setResolvedProfileRoute('self');
      }
    };

    void loadAccountProfile();
    return () => {
      cancelled = true;
    };
  }, [viewUserId, authReady, firebaseUser?.uid]);

  useEffect(() => {
    if (isRegistered) void ensureFirebaseAuth();
  }, [isRegistered]);

  useEffect(() => {
    if (!currentUser.id || !isRegistered || viewUserId) {
      setDailyXp(0);
      return;
    }

    let unsubscribe: (() => void) | undefined;
    let midnightTimer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const subscribeToToday = () => {
      if (cancelled) return;
      const bakuNow = new Date(Date.now() + 4 * 60 * 60 * 1000);
      const dayKey = bakuNow.toISOString().slice(0, 10);
      const entryRef = doc(db, 'xp_leaderboard_daily', dayKey, 'entries', currentUser.id);

      setDailyXp(0);
      unsubscribe = onSnapshot(entryRef, (snapshot) => {
        const data = snapshot.exists() ? snapshot.data() || {} : {};
        // Same signed daily score as the XP panel and daily leaderboard.
        setDailyXp(Number(data.score ?? data.earnedXp) || 0);
      }, (error) => {
        // Keep the server-calculated fallback value if the live listener drops.
        console.warn('[Profile daily XP] Listener failed:', error);
      });

      const nextBakuMidnightUtc = Date.UTC(
        bakuNow.getUTCFullYear(),
        bakuNow.getUTCMonth(),
        bakuNow.getUTCDate() + 1
      ) - 4 * 60 * 60 * 1000;
      midnightTimer = setTimeout(() => {
        unsubscribe?.();
        subscribeToToday();
      }, Math.max(1000, nextBakuMidnightUtc - Date.now() + 250));
    };

    subscribeToToday();

    return () => {
      cancelled = true;
      unsubscribe?.();
      if (midnightTimer) clearTimeout(midnightTimer);
    };
  }, [currentUser.id, isRegistered, viewUserId]);

  useEffect(() => {
    if (!currentUser.id || !isRegistered) return;
    return listenFollowCounts(currentUser.id, (followers, following) => {
      setStats((prev) => ({ ...prev, followers, following }));
    });
  }, [currentUser.id, isRegistered]);

  useEffect(() => {
    if (!currentUser.id || !isRegistered) return;
    const cached = readCachedLikesReceived(currentUser.id);
    if (cached > 0) {
      setStats((prev) => ({ ...prev, likes: Math.max(prev.likes, cached) }));
    }
    const unsubscribe = listenUserLikesReceived(currentUser.id, (likes) => {
      writeCachedLikesReceived(currentUser.id, likes);
      setStats((prev) => ({ ...prev, likes }));
    });
    // Köhnə post_likes tarixçəsini profilin daimi sayğacına bərpa et.
    void reconcileUserLikesReceived(currentUser.id).then((likes) => {
      writeCachedLikesReceived(currentUser.id, likes);
      setStats((prev) => ({ ...prev, likes }));
    }).catch((error) => console.warn('Profil bəyənmələri bərpa edilmədi:', error));
    return unsubscribe;
  }, [currentUser.id, isRegistered]);

  useEffect(() => {
    if (!currentUser.id || !isRegistered) return;
    const cached = readCachedViewsReceived(currentUser.id);
    if (cached > 0) {
      setStats((prev) => ({ ...prev, viewsReceived: cached }));
    }
    return listenUserViewsReceived(currentUser.id, (viewsReceived) => {
      writeCachedViewsReceived(currentUser.id, viewsReceived);
      setStats((prev) => ({ ...prev, viewsReceived }));
    });
  }, [currentUser.id, isRegistered]);

  useEffect(() => {
    if (!currentUser.id || !isRegistered) return;
    return listenUserProfileMedia(
      currentUser.id,
      (media) => {
        setCurrentUser((prev) => {
          const next = {
            ...prev,
            ...(media.avatar !== undefined ? { avatar: media.avatar || DEFAULT_PROFILE_USER.avatar } : {}),
            ...(media.bannerImage !== undefined ? { bannerImage: media.bannerImage || '' } : {}),
            ...(media.bannerGradient ? { bannerGradient: media.bannerGradient } : {}),
          };
          localStorage.setItem('app_current_user_v6', JSON.stringify(next));
          return next;
        });
      },
      { paused: () => mediaSyncPausedRef.current }
    );
  }, [currentUser.id, isRegistered]);

  const persistProfile = (patch: Partial<typeof currentUser>) => {
    setCurrentUser((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem('app_current_user_v6', JSON.stringify(next));
      return next;
    });
  };

  const openPhotoEditor = (kind: ProfileCropKind, file: File) => {
    setPhotoEditor({ kind, file });
  };

  const closePhotoEditor = () => {
    setPhotoEditor(null);
  };

  const uploadProfilePhoto = async (kind: ProfileCropKind, file: File) => {
    if (!currentUser.id) return;

    const isAvatar = kind === 'avatar';
    const previous = isAvatar ? currentUser.avatar : currentUser.bannerImage;
    const preview = URL.createObjectURL(file);
    if (isAvatar) {
      persistProfile({ avatar: preview });
      setUploadingAvatar(true);
    } else {
      persistProfile({ bannerImage: preview });
      setUploadingBanner(true);
    }
    mediaSyncPausedRef.current = true;

    try {
      void ensureFirebaseAuth();
      const url = isAvatar
        ? await updateProfileAvatar(currentUser.id, file)
        : await updateProfileBanner(currentUser.id, file);
      if (isAvatar) {
        persistProfile({ avatar: url });
      } else {
        persistProfile({ bannerImage: url });
      }
      closePhotoEditor();
    } catch (err) {
      if (isAvatar) {
        persistProfile({ avatar: previous });
      } else {
        persistProfile({ bannerImage: previous });
      }
      console.error(err);
      alert(err instanceof Error ? err.message : isAvatar ? 'Profil şəkli saxlanmadı.' : 'Qapaq şəkli saxlanmadı.');
    } finally {
      URL.revokeObjectURL(preview);
      if (isAvatar) setUploadingAvatar(false);
      else setUploadingBanner(false);
      window.setTimeout(() => {
        mediaSyncPausedRef.current = false;
      }, 2000);
    }
  };

  const editProfileName = () => {
    setEditProfileFirstName(currentUser.name || '');
    setEditProfileLastName(currentUser.surname || '');
    setEditProfileBio(currentUser.bio || '');
    setProfileEditOpen(true);
  };

  const saveProfileDetails = async () => {
    if (!currentUser.id || savingProfileDetails) return;
    const nextName = editProfileFirstName.trim().slice(0, 60);
    const nextSurname = editProfileLastName.trim().slice(0, 60);
    const nextBio = editProfileBio.trim().slice(0, 240);
    if (!nextName) {
      alert('Ad boş ola bilməz.');
      return;
    }
    setSavingProfileDetails(true);
    try {
      await setDoc(doc(db, 'users', currentUser.id), {
        name: nextName, surname: nextSurname, bio: nextBio, updatedAt: Date.now(),
      }, { merge: true });
      persistProfile({ name: nextName, surname: nextSurname, bio: nextBio });
      void setDoc(doc(db, 'players', currentUser.id), {
        name: nextName, surname: nextSurname, bio: nextBio, updatedAt: Date.now(),
      }, { merge: true }).catch((error) => console.warn('[Profile] Player name mirror skipped:', error));
      setProfileEditOpen(false);
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Ad və soyad dəyişdirilmədi.');
    } finally {
      setSavingProfileDetails(false);
    }
  };

  const removeProfilePhoto = async (kind: 'avatar' | 'banner') => {
    if (!currentUser.id || !(await confirmAction(kind === 'avatar' ? 'Profil şəklini silmək istəyirsiniz?' : 'Qapaq şəklini silmək istəyirsiniz?', { danger: true, confirmLabel: 'Sil' }))) return;
    const previous = kind === 'avatar' ? currentUser.avatar : currentUser.bannerImage;
    if (kind === 'avatar') setUploadingAvatar(true); else setUploadingBanner(true);
    mediaSyncPausedRef.current = true;
    try {
      if (kind === 'avatar') {
        await removeProfileAvatar(currentUser.id);
        persistProfile({ avatar: DEFAULT_PROFILE_USER.avatar });
      } else {
        await removeProfileBanner(currentUser.id);
        persistProfile({ bannerImage: '' });
      }
    } catch (error) {
      if (kind === 'avatar') persistProfile({ avatar: previous });
      else persistProfile({ bannerImage: previous });
      alert(error instanceof Error ? error.message : 'Şəkil silinmədi.');
    } finally {
      if (kind === 'avatar') setUploadingAvatar(false); else setUploadingBanner(false);
      window.setTimeout(() => { mediaSyncPausedRef.current = false; }, 1200);
    }
  };

  const handleAvatarFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentUser.id) return;
    const imageLike = file.type.startsWith('image/')
      || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name);
    if (!imageLike) {
      alert('Şəkil faylı seçin (JPG, PNG və ya WebP).');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      alert('Şəkil 25 MB-dan böyükdür. Daha kiçik şəkil seçin.');
      return;
    }
    openPhotoEditor('avatar', file);
  };

  const handleBannerFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentUser.id) return;
    const imageLike = file.type.startsWith('image/')
      || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name);
    if (!imageLike) {
      alert('Şəkil faylı seçin (JPG, PNG və ya WebP).');
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      alert('Şəkil 25 MB-dan böyükdür. Daha kiçik şəkil seçin.');
      return;
    }
    openPhotoEditor('banner', file);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputName.trim() || !inputSurname.trim() || !inputBirthDate) return;

    if (!acceptedTerms) {
      alert("Zəhmət olmasa İstifadəçi Razılaşmasını qəbul edin.");
      return;
    }

    let accountUid: string | null = null;
    try {
      const firebaseUser = await ensureFirebaseAuth();
      if (!firebaseUser) throw new Error('Firebase hesabı yaradılmadı. İnternet bağlantısını yoxlayın.');
      accountUid = firebaseUser.uid;
      const installationId = await getFirebaseInstallationId();
      const response = await fetch('/api/complete-profile-registration', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${await firebaseUser.getIdToken()}`,
          'Content-Type': 'application/json',
          'X-Firebase-Installation-Id': installationId,
        },
        body: JSON.stringify({
          name: inputName.trim(),
          surname: inputSurname.trim(),
          handle: inputHandle.trim(),
          gender: inputGender,
          birthDate: inputBirthDate,
        }),
      });
      const result = await response.json().catch(() => ({})) as {
        userId?: string;
        profile?: Record<string, unknown>;
        birthDate?: string;
        error?: string;
      };
      if (!response.ok || !result.userId || !result.profile) {
        throw new Error(result.error || 'PROFILE_REGISTRATION_FAILED');
      }
      const generatedId = String(result.userId);
      const newUser = {
        ...result.profile,
        id: generatedId,
        firebaseUid: accountUid,
        birthDate: result.birthDate || inputBirthDate,
      };

      localStorage.setItem('app_current_user_v6', JSON.stringify(newUser));
      const idNum = parseInt(generatedId, 10);
      if (!Number.isNaN(idNum)) {
        const prev = parseInt(localStorage.getItem('app_last_id_num_v6') || '1', 10);
        localStorage.setItem('app_last_id_num_v6', String(Math.max(prev, idNum)));
      }
      setCurrentUser({ ...DEFAULT_PROFILE_USER, ...newUser });
      setIsRegistered(true);
      notifyUserIdChanged();
    } catch (error) {
      if (accountUid) {
        alert(error instanceof Error ? error.message : 'Hesab təhlükəsiz şəkildə qoşulmadı.');
        return;
      }
      console.error('Qeydiyyat üçün Firebase ID ayrılması alınmadı:', error);
      alert(error instanceof Error ? error.message : 'Qeydiyyat tamamlanmadı. İnternet bağlantısını yoxlayıb yenidən cəhd edin.');
    }
  };

  const [isBalanceVisible, setIsBalanceVisible] = useState<boolean>(true);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [selectedPostId, setSelectedPostId] = useState<string | null>(null);
  const [ownPostMenuOpen, setOwnPostMenuOpen] = useState(false);
  const [showAllianceModal, setShowAllianceModal] = useState(false);
  const [showRankModal, setShowRankModal] = useState(false);
  const [showGiftsModal, setShowGiftsModal] = useState(false);
  const [boostRecords, setBoostRecords] = useState<DiscoverBoost[]>([]);
  const discoverBoostUntil = Math.max(0, ...boostRecords.filter(boost => boost.userId === userId).map(boost => boost.until));
  const [showBoostOptions, setShowBoostOptions] = useState(false);
  const boostOptionsScrollRef = useRef<HTMLDivElement>(null);
  const [buyingDiscoverBoost, setBuyingDiscoverBoost] = useState(false);
  const boostPurchaseLock = useRef(false);
  const [pendingBoost, setPendingBoost] = useState<{ userId: string; postId: string; durationMs: number; cost: number; operationId: string } | null>(null);
  const [selectedBoostPostId, setSelectedBoostPostId] = useState('');
  const [discoverBoostOptions, setDiscoverBoostOptions] = useState<DiscoverBoostOption[]>([]);
  const [discoverBoostOptionsLoaded, setDiscoverBoostOptionsLoaded] = useState(false);
  const [discoverBoostOptionsError, setDiscoverBoostOptionsError] = useState('');
  const [boostPurchaseError, setBoostPurchaseError] = useState('');
  const [boostRetry, setBoostRetry] = useState(0);
  const [discoverBoostXpModeEnabled, setDiscoverBoostXpModeEnabled] = useState(false);
  const [selectedDiscoverBoostDuration, setSelectedDiscoverBoostDuration] = useState<number>(
    DISCOVER_BOOST_OPTIONS[0].durationMs,
  );
  const selectedDiscoverBoostOption = discoverBoostOptions.find(
    (option) => option.durationMs === selectedDiscoverBoostDuration,
  ) ?? discoverBoostOptions[0] ?? DISCOVER_BOOST_OPTIONS[0];
  const [boostNow, setBoostNow] = useState(() => Date.now());
  const activeBoost = isDiscoverBoostActive(discoverBoostUntil, boostNow);
  const eligibleBoostVideos = posts.filter(post => post.userId === userId && post.mediaType === 'video'
    && post.moderationStatus === 'approved' && post.mediaUrl && post.expiresAt > Math.max(boostNow, Date.now()));
  const selectedBoostVideo = eligibleBoostVideos.find(post => post.id === selectedBoostPostId);
  const selectedBoostUntil = Math.max(0, ...boostRecords.filter(boost => boost.userId === userId && boost.postId === selectedBoostPostId).map(boost => boost.until));
  const selectedVideoTooShort = !!selectedBoostVideo && selectedBoostVideo.expiresAt <= Math.max(Date.now(), selectedBoostUntil) + selectedDiscoverBoostOption.durationMs;
  const retryPendingBoost = pendingBoost?.userId === userId ? pendingBoost : null;

  useEffect(() => {
    setSelectedBoostPostId('');
    setBoostPurchaseError('');
    try {
      const pending = JSON.parse(localStorage.getItem('gespix_pending_boost_' + userId) || 'null');
      if (pending?.userId === userId && typeof pending.postId === 'string' && typeof pending.operationId === 'string' && Number.isSafeInteger(pending.durationMs) && Number.isSafeInteger(pending.cost)) {
        setPendingBoost(pending);
        setSelectedBoostPostId(pending.postId);
        return;
      }
    } catch { /* storage unavailable; keep the in-memory retry */ }
    setPendingBoost(null);
  }, [userId]);

  useEffect(() => {
    if (!showBoostOptions || !authReady || !/^\d{1,20}$/.test(userId)) {
      setDiscoverBoostOptionsLoaded(false);
      setDiscoverBoostOptions([]);
      return;
    }
    let cancelled = false;
    setDiscoverBoostOptionsLoaded(false);
    setDiscoverBoostOptionsError('');
    setDiscoverBoostOptions([]);
    void fetchDiscoverBoostOptions(userId).then((result) => {
      if (cancelled) return;
      setDiscoverBoostOptions(result.options);
      setDiscoverBoostOptionsLoaded(true);
      setDiscoverBoostXpModeEnabled(result.xpModeEnabled === true);
      setSelectedDiscoverBoostDuration(current => result.options.some(option => option.durationMs === current) ? current : result.options[0].durationMs);
    }).catch((error) => {
      if (!cancelled) setDiscoverBoostOptionsError(error instanceof Error ? error.message : 'Boost qiymətləri yüklənmədi.');
    });
    return () => { cancelled = true; };
  }, [userId, authReady, showBoostOptions, boostRetry, playerProfile?.proPanelActive, playerProfile?.userPlan, playerProfile?.hasVipPass, playerProfile?.isVipLifetime, playerProfile?.creatorPanelExpiresAt, playerProfile?.cosmetics?.vip?.expiresAt]);
  const [showWalletModal, setShowWalletModal] = useState(false);
  const [accountEmail, setAccountEmail] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [accountEmailVerified, setAccountEmailVerified] = useState(false);
  const [accountSecurityBusy, setAccountSecurityBusy] = useState(false);
  const [accountSecurityMessage, setAccountSecurityMessage] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('10');
  const [withdrawEmail, setWithdrawEmail] = useState('');
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [withdrawMessage, setWithdrawMessage] = useState('');
  const [myReferralCode, setMyReferralCode] = useState('');
  const [applyReferralCode, setApplyReferralCode] = useState('');
  const [referralBusy, setReferralBusy] = useState(false);
  const [referralMessage, setReferralMessage] = useState('');
  const [walletReferralCount, setWalletReferralCount] = useState(0);
  const [walletActivated, setWalletActivated] = useState(false);
  const [walletActivationBusy, setWalletActivationBusy] = useState(false);
  const [walletReferralProgressLoading, setWalletReferralProgressLoading] = useState(false);
  const [walletReferralProgressReady, setWalletReferralProgressReady] = useState(false);
  const [walletReferralProgressError, setWalletReferralProgressError] = useState('');

  const loadWalletReferralProgress = useCallback(async () => {
    if (!currentUser.id || currentUser.id === 'anonim_user_id') {
      setWalletReferralProgressReady(false);
      return;
    }
    setWalletReferralProgressLoading(true);
    setWalletReferralProgressError('');
    try {
      const result = await callSecureApi<
        { userId: string },
        { activeCount: number; pendingCount: number; walletActivated?: boolean }
      >('/api/get-my-referrals', 'getMyReferrals', { userId: currentUser.id });
      const activeCount = Math.max(0, Number(result.activeCount) || 0);
      setWalletReferralCount(activeCount);
      setWalletActivated(result.walletActivated === true);
      setWalletReferralProgressReady(true);
    } catch (error) {
      setWalletReferralProgressReady(false);
      setWalletReferralProgressError(error instanceof Error ? error.message : 'Dost dəvətləri yoxlanmadı.');
    } finally {
      setWalletReferralProgressLoading(false);
    }
  }, [currentUser.id]);

  useEffect(() => {
    setBoostRecords([]);
    if (!authReady || !userId) return;
    return listenUserDiscoverBoosts(userId, records => { setBoostRecords(records); setBoostNow(Date.now()); }, () => setBoostPurchaseError('Aktiv Boost məlumatı yüklənmədi.'));
  }, [userId, authReady]);

  useEffect(() => {
    if (!showWalletModal) return;
    const email = auth.currentUser?.email || '';
    setAccountEmail(email);
    setWithdrawEmail(email);
    setAccountEmailVerified(auth.currentUser?.emailVerified === true);
    void loadWalletReferralProgress();
  }, [showWalletModal, loadWalletReferralProgress]);

  const handleLinkAndVerifyEmail = async () => {
    setAccountSecurityBusy(true);
    setAccountSecurityMessage('');
    try {
      const user = await linkCurrentAccountToEmail(accountEmail, accountPassword);
      setAccountEmail(user.email || accountEmail.trim());
      setWithdrawEmail(user.email || accountEmail.trim());
      setAccountEmailVerified(user.emailVerified);
      setAccountPassword('');
      setAccountSecurityMessage('Təsdiq linki emailə göndərildi. Linki açdıqdan sonra “Təsdiqi yoxla” düyməsinə vur.');
    } catch (err) {
      setAccountSecurityMessage(err instanceof Error ? err.message : 'Email hesaba bağlanmadı.');
    } finally {
      setAccountSecurityBusy(false);
    }
  };

  const handleCheckEmailVerification = async () => {
    setAccountSecurityBusy(true);
    setAccountSecurityMessage('');
    try {
      const state = await refreshEmailVerification();
      setAccountEmail(state.email || accountEmail);
      setWithdrawEmail(state.email || accountEmail);
      setAccountEmailVerified(state.verified);
      setAccountSecurityMessage(state.verified ? 'Email təsdiqləndi.' : 'Təsdiq hələ görünmür. Emaildəki linki açıb yenidən yoxla.');
    } catch (err) {
      setAccountSecurityMessage(err instanceof Error ? err.message : 'Email təsdiqi yoxlanmadı.');
    } finally {
      setAccountSecurityBusy(false);
    }
  };

  const handleActivateWallet = async () => {
    if (!currentUser.id || walletActivationBusy || walletReferralCount < 2 || walletActivated) return;
    setWalletActivationBusy(true);
    setReferralMessage('');
    try {
      const result = await callSecureApi<
        { userId: string },
        { walletActivated: boolean; activatedAt: number }
      >('/api/activate-manat-wallet', 'activateManatWallet', { userId: currentUser.id });
      setWalletActivated(result.walletActivated === true);
      setReferralMessage('Cüzdan uğurla aktivləşdirildi. İndi uyğun pul çıxarışını edə bilərsən.');
      void loadWalletReferralProgress();
    } catch (error) {
      setReferralMessage(error instanceof Error ? error.message : 'Cüzdan aktivləşdirilmədi.');
    } finally {
      setWalletActivationBusy(false);
    }
  };

  const handleCreateWithdrawal = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!accountEmailVerified) {
      setWithdrawMessage('Pul çıxarışı üçün Firebase hesabının emailini əvvəlcə təsdiqlə.');
      return;
    }
    if (!walletReferralProgressReady || !walletActivated) {
      setWithdrawMessage(
        walletReferralProgressReady
          ? 'Pul çıxarmaq üçün əvvəlcə cüzdanı ayrıca aktivləşdir.'
          : walletReferralProgressError || 'Cüzdan statusu yoxlanır. Bir az sonra yenidən yoxla.',
      );
      return;
    }
    const amount = Number(withdrawAmount);
    if (!Number.isSafeInteger(amount) || amount < 10) {
      setWithdrawMessage('Minimum çıxarış məbləği 10 AZN-dir.');
      return;
    }
    if (!(await confirmAction(
      `${amount} AZN məbləğində çıxarış sorğusu yaratmaq istəyirsiniz? Məbləğ balansdan ayrılacaq və sorğu 48 saatlıq yoxlamaya keçəcək.`,
      { title: 'Pul çıxarışını təsdiqlə', confirmLabel: 'Sorğu yarat' },
    ))) return;
    setWithdrawBusy(true);
    setWithdrawMessage('');
    try {
      await refreshEmailVerification();
      const result = await callSecureApi<
        { userId: string; amount: number; paymentEmail: string; legalName: string },
        { requestId: string; amount: number; status: string; availableAt: number }
      >('/api/create-withdrawal-request', 'createWithdrawalRequest', {
        userId: currentUser.id,
        amount,
        paymentEmail: withdrawEmail.trim(),
        legalName: `${currentUser.name} ${currentUser.surname}`.trim(),
      });
      setWithdrawMessage(`${result.amount} AZN üçün sorğu yaradıldı. 48 saatdan sonra yoxlanış mərhələsinə keçəcək.`);
      setWithdrawAmount('10');
    } catch (err) {
      setWithdrawMessage(err instanceof Error ? err.message : 'Pul çıxarışı sorğusu yaradılmadı.');
    } finally {
      setWithdrawBusy(false);
    }
  };

  const handleLoadReferralCode = async () => {
    setReferralBusy(true);
    setReferralMessage('');
    try {
      const result = await callSecureApi<
        { userId: string },
        { code: string }
      >('/api/referrals?action=getMyReferralCode', 'getMyReferralCode', { userId: currentUser.id });
      setMyReferralCode(result.code);
      void loadWalletReferralProgress();
    } catch (err) {
      setReferralMessage(err instanceof Error ? err.message : 'Referral kodu alınmadı.');
    } finally {
      setReferralBusy(false);
    }
  };

  const handleApplyReferralCode = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!accountEmailVerified) {
      setReferralMessage('Referral üçün Firebase hesabının emaili təsdiqlənməlidir.');
      return;
    }
    setReferralBusy(true);
    setReferralMessage('');
    try {
      await refreshEmailVerification();
      const result = await callSecureApi<
        { userId: string; code: string },
        { status: string; xpThreshold: number }
      >('/api/referrals?action=applyReferral', 'applyReferral', { userId: currentUser.id, code: applyReferralCode.trim().toUpperCase() });
      setReferralMessage(`Dəvət qeydə alındı, 7 günlük yoxlanışdan sonra baxılacaq (${result.status}).`);
      setApplyReferralCode('');
    } catch (err) {
      setReferralMessage(err instanceof Error ? err.message : 'Referral kodu tətbiq edilmədi.');
    } finally {
      setReferralBusy(false);
    }
  };

  useEffect(() => {
    let timer: number | undefined;
    const tick = () => {
      const now = Date.now();
      setBoostNow(now);
      if (timer !== undefined) window.clearTimeout(timer);
      if (discoverBoostUntil > now) timer = window.setTimeout(tick, Math.min(1000, discoverBoostUntil - now + 20));
    };
    tick();
    document.addEventListener('visibilitychange', tick);
    return () => { if (timer !== undefined) window.clearTimeout(timer); document.removeEventListener('visibilitychange', tick); };
  }, [discoverBoostUntil, showBoostOptions]);

  const [showProfileComments, setShowProfileComments] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [isGiftModalOpen, setIsGiftModalOpen] = useState(false);
  const [newPostTitle, setNewPostTitle] = useState('');
  const postTitleTextareaRef = useRef<HTMLTextAreaElement>(null);
  const [newPostType, setNewPostType] = useState<'video' | 'image'>('image');
  const [postPreviewMuted, setPostPreviewMuted] = useState(true);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadReadyFile, setUploadReadyFile] = useState<File | null>(null);
  const [uploadReadyFiles, setUploadReadyFiles] = useState<File[]>([]);
  const [isPreparingFile, setIsPreparingFile] = useState(false);
  const [filePreviewUrl, setFilePreviewUrl] = useState('');

  const postGalleryInputRef = useRef<HTMLInputElement>(null);
  const postPhotoCameraInputRef = useRef<HTMLInputElement>(null);
  const postVideoCameraInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingPost, setIsUploadingPost] = useState(false);
  const [uploadProgress, setUploadProgress] = useState('');
  const [postsLoadError, setPostsLoadError] = useState('');
  const [likedPostIds, setLikedPostIds] = useState<Set<string>>(new Set());
  const likedPostIdsRef = useRef(likedPostIds);
  likedPostIdsRef.current = likedPostIds;

  useEffect(() => {
    if (!currentUser.id || !isRegistered) return;
    return listenUserLikedPostIds(currentUser.id, setLikedPostIds);
  }, [currentUser.id, isRegistered]);

  useEffect(() => {
    if (!currentUser.id || !isRegistered) return;
    setPosts((prev) =>
      prev.map((p) => ({ ...p, isLiked: likedPostIds.has(p.id) }))
    );
  }, [likedPostIds, currentUser.id, isRegistered]);

  useEffect(() => {
    if (!currentUser.id || !isRegistered) return;
    setPostsLoadError('');
    setPostsLoading(true);
    return listenUserPosts(
      currentUser.id,
      (firebasePosts: SocialPost[]) => {
        setPostsLoading(false);
        setPosts(firebasePosts.map((p) => ({
          id: p.id,
          userId: p.userId,
          title: p.title,
          mediaUrl: p.mediaUrl,
          thumbnail: p.thumbnailUrl || p.mediaUrl,
          mediaType: p.mediaType,
          moderationStatus: p.moderationStatus,
          views: p.views,
          likes: p.likes,
          isLiked: likedPostIdsRef.current.has(p.id),
          isSaved: false,
          receivedGifts: [],
          createdAt: p.createdAt,
          expiresAt: p.expiresAt,
        })));
      },
      (error) => {
        setPostsLoading(false);
        setPostsLoadError(error);
      },
      { includePending: true },
    );
  }, [currentUser.id, isRegistered]);

  useEffect(() => {
    if (!currentUser.id || !isRegistered) return;
    const live = posts.reduce((sum, post) => sum + (Number(post.likes) || 0), 0);
    if (live <= 0) return;
    setStats((prev) => (live > prev.likes ? { ...prev, likes: live } : prev));
    const stored = readCachedLikesReceived(currentUser.id);
    if (live > stored) {
      writeCachedLikesReceived(currentUser.id, live);
    }
  }, [posts, currentUser.id, isRegistered]);

  const closePostViewer = () => { setShowProfileComments(false); setSelectedPostId(null); };

  useEffect(() => {
    if (!selectedPostId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closePostViewer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedPostId]);



  const activePost = posts.find(p => p.id === selectedPostId);

  useEffect(() => {
    if (!viewPostId || !isRegistered) return;
    const targetPost = posts.find((post) => post.id === viewPostId);
    if (!targetPost) return;

    // Open the exact image/video in the profile viewer. For comment
    // notifications, open its comment sheet; for likes, keep comments closed.
    setSelectedPostId(targetPost.id);
    setShowProfileComments(openPostComments);
  }, [viewPostId, openPostComments, posts, isRegistered]);
  const allReceivedGifts = posts.flatMap(p => p.receivedGifts);

  const handleLike = async (id: string) => {
    const post = posts.find((p) => p.id === id);
    if (!post) return;
    try {
      const result = await toggleLikePost(id, currentUser.id);
      setLikedPostIds((prev) => {
        const next = new Set(prev);
        if (result.liked) next.add(id); else next.delete(id);
        return next;
      });
      setPosts((prev) =>
        prev.map((p) =>
          p.id === id ? { ...p, isLiked: result.liked, likes: result.likes } : p
        )
      );
      if (result.liked && !result.alreadyLiked) {
        setStats((prev) => {
          const nextLikes = prev.likes + 1;
          writeCachedLikesReceived(currentUser.id, nextLikes);
          return { ...prev, likes: nextLikes };
        });
      }
    } catch (err) {
      console.error(err);
      alert('Bəyənmə qeydə alınmadı.');
    }
  };

  const handleDeleteOwnPost = async (postId: string) => {
    const postToRestore = posts.find((post) => post.id === postId);
    if (!postToRestore) return;
    if (!(await confirmAction('Bu paylaşımı silmək istəyirsiniz?', { danger: true, confirmLabel: 'Sil' }))) return;

    // Optimistic UI: paylaşımı server cavabını gözləmədən dərhal gizlət.
    setPosts((current) => current.filter((post) => post.id !== postId));
    setSelectedPostId(null);

    try {
      await deleteOwnPost(postId, currentUser.id);
    } catch (error) {
      // Server silməni qəbul etməsə, paylaşımı əvvəlki yerinə qaytar.
      setPosts((current) => current.some((post) => post.id === postId)
        ? current
        : [...current, postToRestore].sort((a, b) => b.createdAt - a.createdAt));
      setSelectedPostId(postId);
      alert(error instanceof Error ? error.message : 'Paylaşım silinmədi.');
    }
  };
  const handleSharePost = async (postId: string, title: string) => {
    const url = `${window.location.origin}/profile?user=${currentUser.id}&post=${encodeURIComponent(postId)}`;
    const shareTitle = `${currentUser.name} — ${title}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: shareTitle, text: shareTitle, url });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return;
      }
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const field = document.createElement('textarea');
        field.value = url;
        field.setAttribute('readonly', '');
        field.style.position = 'fixed';
        field.style.opacity = '0';
        document.body.appendChild(field);
        field.select();
        const copied = document.execCommand('copy');
        field.remove();
        if (!copied) throw new Error('COPY_FAILED');
      }
      alert('Paylaşım linki kopyalandı.');
    } catch {
      window.prompt('Paylaşım linkini kopyalayın:', url);
    }
  };

  const handleSave = (id: string) => {
    setPosts(prev => prev.map(p => {
      if (p.id === id) {
        const newIsSaved = !p.isSaved;
        alert(newIsSaved ? 'Paylaşım yaddaşa saxlandı! 💾' : 'Paylaşım yaddaşdan çıxarıldı.');
        return { ...p, isSaved: newIsSaved };
      }
      return p;
    }));
  };

  const handleReport = async () => {
    if (!activePost) return;
    const reason = prompt('Şikayət səbəbini qeyd edin:');
    if (!reason?.trim()) return;
    try {
      await reportContent({
        reporterId: currentUser.id,
        targetUserId: activePost.userId,
        targetPostId: activePost.id,
        reason: reason.trim(),
        type: 'post',
      });
      alert('Şikayətiniz admin panelə göndərildi.');
    } catch (err) {
      console.error(err);
      alert('Şikayət göndərilmədi. Yenidən cəhd edin.');
    }
  };

  const handleSendGift = async (gift: GiftItem) => {
    if (manat < gift.price) {
      alert("Balansınızda kifayət qədər manat yoxdur! ₼");
      return;
    }

    const ok = await spendManat(gift.price);
    if (!ok) {
      alert("Balansınızda kifayət qədər manat yoxdur! ₼");
      return;
    }

    setPosts(prev => prev.map(p => {
      if (p.id === selectedPostId) {
        return {
          ...p,
          receivedGifts: [gift, ...p.receivedGifts]
        };
      }
      return p;
    }));

    setIsGiftModalOpen(false);
    alert(`Uğurla ${gift.name} hədiyyəsi göndərildi! 🎉`);
  };

  const handleOpenUploadModal = () => {
    setNewPostTitle('');
    setSelectedFile(null);
    setSelectedFiles([]);
    setUploadReadyFile(null);
    setUploadReadyFiles([]);
    setIsPreparingFile(false);
    setFilePreviewUrl('');
    setIsUploadModalOpen(true);
    void ensureFirebaseAuth();
  };

  const handlePostFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;

    const hasVideo = files.some((file) => file.type.startsWith('video/'));
    const hasImage = files.some((file) => file.type.startsWith('image/'));
    if (hasVideo && (hasImage || files.length > 1)) {
      alert('Video ayrıca paylaşılmalıdır. Bir paylaşımda yalnız şəkilləri birlikdə seçə bilərsiniz.');
      return;
    }
    if (hasImage && files.length > 10) {
      alert('Bir paylaşımda maksimum 10 şəkil seçə bilərsiniz.');
      return;
    }
    if (files.some((file) => file.type.startsWith('video/') && file.size > 40 * 1024 * 1024)) {
      alert('Video faylı 40 MB-dan böyükdür. Daha kiçik video seçin.');
      return;
    }
    if (files.some((file) => file.type.startsWith('image/') && file.size > 8 * 1024 * 1024)) {
      alert('Şəkillərdən biri 8 MB-dan böyükdür. Daha kiçik şəkil seçin.');
      return;
    }

    const first = files[0];
    setSelectedFiles(files);
    setSelectedFile(first);
    setUploadReadyFiles(hasImage ? [] : files);
    setUploadReadyFile(hasImage ? null : first);
    if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
    setFilePreviewUrl(URL.createObjectURL(first));
    setNewPostType(hasVideo ? 'video' : 'image');

    if (hasImage) {
      setIsPreparingFile(true);
      void Promise.all(files.map((file) => preparePostMediaFile(file).catch(() => file)))
        .then((prepared) => {
          setUploadReadyFiles(prepared);
          setUploadReadyFile(prepared[0] || null);
        })
        .finally(() => setIsPreparingFile(false));
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isRegistered || !currentUser.id) {
      alert('Paylaşım üçün əvvəlcə profil qeydiyyatını tamamlayın.');
      return;
    }
    if (!selectedFiles.length) {
      alert("Zəhmət olmasa şəkil və ya video seçin.");
      return;
    }
    if (isPreparingFile) {
      alert('Fayl hazırlanır, bir neçə saniyə gözləyin.');
      return;
    }
    if (isUploadingPost) return;

    try {
      await uploadSelectedPost();
    } catch (err) {
      console.error('Paylaşım xətası:', err);
      const code = err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
      if (code === 'permission-denied' || (err instanceof Error && /missing or insufficient permissions/i.test(err.message))) {
        alert('Paylaşım yadda saxlanmadı: media yazmaq üçün icazə rədd edildi. Heç bir Firebase email və ya şifrə tələb olunmur. Səhifəni yeniləyib bir daha yoxlayın.');
        return;
      }
      const msg = err instanceof Error ? err.message : 'Paylaşım yüklənmədi.';
      alert(msg);
    }
  };

  const uploadSelectedPost = async () => {
    if (!currentUser.id || !selectedFiles.length) return;
    const filesToUpload = uploadReadyFiles.length === selectedFiles.length
      ? uploadReadyFiles
      : selectedFiles;
    setIsUploadingPost(true);
    setUploadProgress('Paylaşım hazırlanır...');
    // Upload continues in the background; close the composer so the user can keep navigating.
    setIsUploadModalOpen(false);
    try {
      const userProfile = {
        id: currentUser.id,
        name: currentUser.name,
        surname: currentUser.surname,
        handle: currentUser.handle,
        gender: currentUser.gender,
        birthDate: currentUser.birthDate,
        avatar: currentUser.avatar,
        region: (currentUser as { region?: string }).region,
      };
      if (newPostType === 'image' && filesToUpload.length > 1) {
        await createPostAlbum(userProfile, newPostTitle.trim(), filesToUpload, setUploadProgress);
      } else {
        await createPost(
          userProfile,
          newPostTitle.trim(),
          filesToUpload[0],
          newPostType,
          setUploadProgress
        );
      }

      if (filePreviewUrl) URL.revokeObjectURL(filePreviewUrl);
      setNewPostTitle('');
      setSelectedFile(null);
      setSelectedFiles([]);
      setUploadReadyFile(null);
      setUploadReadyFiles([]);
      setFilePreviewUrl('');
      setIsUploadModalOpen(false);
    } finally {
      setIsUploadingPost(false);
      setUploadProgress('');
    }
  };


  const activeProfileRoute = viewUserId ? `user:${viewUserId}` : 'self';
  if (profileBooting || resolvedProfileRoute !== activeProfileRoute) {
    return <ProfileBootSkeleton />;
  }

  if (viewUserId && viewUserId !== currentUser.id) {
    return <OtherUserProfile targetUserId={viewUserId} myId={userId} />;
  }

  if (!isRegistered) {
    return (
      <div className={profileStyles.registerWorld}>
        <div className={profileStyles.registerCard}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <h2 className={profileStyles.registerTitle}>{t.registerTitle}</h2>
            <div style={{ display: 'flex', gap: '5px' }}>
              <button type="button" onClick={() => setSettingsLang('az')} style={{ ...langBtnStyle, fontWeight: language === 'az' ? 800 : 400, backgroundColor: language === 'az' ? 'rgba(236,72,153,0.3)' : 'rgba(30,41,59,0.8)', color: '#e2e8f0' }}>AZ</button>
              <button type="button" onClick={() => setSettingsLang('ru')} style={{ ...langBtnStyle, fontWeight: language === 'ru' ? 800 : 400, backgroundColor: language === 'ru' ? 'rgba(236,72,153,0.3)' : 'rgba(30,41,59,0.8)', color: '#e2e8f0' }}>RU</button>
              <button type="button" onClick={() => setSettingsLang('en')} style={{ ...langBtnStyle, fontWeight: language === 'en' ? 800 : 400, backgroundColor: language === 'en' ? 'rgba(236,72,153,0.3)' : 'rgba(30,41,59,0.8)', color: '#e2e8f0' }}>EN</button>
              <button type="button" onClick={() => setSettingsLang('tr')} style={{ ...langBtnStyle, fontWeight: language === 'tr' ? 800 : 400, backgroundColor: language === 'tr' ? 'rgba(236,72,153,0.3)' : 'rgba(30,41,59,0.8)', color: '#e2e8f0' }}>TR</button>
            </div>
          </div>
          <p className={profileStyles.registerSub}>{t.registerSubtitle}</p>

          <form onSubmit={handleRegister} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div>
              <label className={profileStyles.registerLabel}>{t.name}</label>
              <input type="text" placeholder="Məs: Sədi" value={inputName} onChange={(e) => setInputName(e.target.value)} className={profileStyles.registerInput} required />
            </div>
            <div>
              <label className={profileStyles.registerLabel}>{t.surname}</label>
              <input type="text" placeholder="Məs: Məmmədov" value={inputSurname} onChange={(e) => setInputSurname(e.target.value)} className={profileStyles.registerInput} required />
            </div>
            <div>
              <label className={profileStyles.registerLabel}>{t.handle}</label>
              <input type="text" placeholder="Məs: @sadi" value={inputHandle} onChange={(e) => setInputHandle(e.target.value)} className={profileStyles.registerInput} />
            </div>
            <div>
              <label className={profileStyles.registerLabel}>{t.gender}</label>
              <select value={inputGender} onChange={(e) => setInputGender(e.target.value)} className={profileStyles.registerInput}>
                <option value="Kişi">{t.male}</option>
                <option value="Qadın">{t.female}</option>
              </select>
            </div>
            <div>
              <label className={profileStyles.registerLabel}>{t.birthDate}</label>
              <input type="date" value={inputBirthDate} onChange={(e) => setInputBirthDate(e.target.value)} className={profileStyles.registerInput} required />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px' }}>
              <input type="checkbox" id="terms" checked={acceptedTerms} onChange={(e) => setAcceptedTerms(e.target.checked)} required />
              <label htmlFor="terms" style={{ fontSize: '11px', fontWeight: 600, color: '#e2e8f0', cursor: 'pointer' }}>{t.termsAccept}</label>
            </div>
            <div style={{ display: 'flex', gap: '12px', fontSize: '12px' }}>
              <Link href="/terms">İstifadə şərtləri</Link>
              <Link href="/privacy">Məxfilik siyasəti</Link>
            </div>

            <button type="submit" className={profileStyles.registerSubmit}>{t.submitBtn}</button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className={profileStyles.profileWorld}>
      {isUploadingPost && (
        <div className={profileStyles.postUploadStatus} role="status" aria-live="polite">
          <div className={profileStyles.postUploadTrack} aria-hidden="true">
            <span className={profileStyles.postUploadTrackFill} />
          </div>
          <span className={profileStyles.postUploadSpinner} aria-hidden="true" />
          <span className={profileStyles.postUploadStatusText}>Paylaşım yüklənir</span>
        </div>
      )}
      <div className={profileStyles.profileGlow} aria-hidden />
      <header className={profileStyles.profileTopBar}>
        <div className={profileStyles.profileTopLeft}>
          <div className={profileStyles.profileAdBoltWrap}>
            <GoogleAdButton
              variant="bolt"
              label="Videonu Kəşf etə çıxart"
              className={isDiscoverBoostActive(discoverBoostUntil, boostNow) ? profileStyles.profileAdBoltOn : undefined}
              onClick={() => { setBoostNow(Date.now()); if (!retryPendingBoost) setSelectedBoostPostId(''); setShowBoostOptions(true); }}
            />
            {isDiscoverBoostActive(discoverBoostUntil, boostNow) ? (
              <span className={profileStyles.profileAdBoltTimer}>
                {Math.ceil((discoverBoostUntil - boostNow) / 1000)}s
              </span>
            ) : null}
          </div>
        </div>
        <div className={profileStyles.profileTopActions}>
          <button
            type="button"
            className={profileStyles.walletPill}
            onClick={() => setShowWalletModal(true)}
            title={t.wallet}
          >
            <span className={profileStyles.walletBalanceAmount}>{isBalanceVisible ? manat.toLocaleString('az-AZ') : '•••'}</span>
            <span className={profileStyles.walletCurrencyIcon} aria-hidden="true">₼</span>
          </button>
          <AppLink href="/settings" className={profileStyles.settingsBtn} title="Ayarlar" aria-label="Ayarlar">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: 'block', flex: '0 0 22px' }}>
              <circle cx="12" cy="11" r="3.5" />
              <path d="m19.4 15 .1.1a1.8 1.8 0 0 1-2.5 2.5l-.1-.1a1.8 1.8 0 0 0-3 .9v.2a1.8 1.8 0 0 1-3.6 0v-.2a1.8 1.8 0 0 0-3-.9l-.1.1a1.8 1.8 0 0 1-2.5-2.5l.1-.1a1.8 1.8 0 0 0-.9-3h-.2a1.8 1.8 0 0 1 0-3.6h.2a1.8 1.8 0 0 0 .9-3l-.1-.1a1.8 1.8 0 0 1 2.5-2.5l.1.1a1.8 1.8 0 0 0 3-.9v-.2a1.8 1.8 0 0 1 3.6 0v.2a1.8 1.8 0 0 0 3 .9l.1-.1a1.8 1.8 0 0 1 2.5 2.5l-.1.1a1.8 1.8 0 0 0 .9 3h.2a1.8 1.8 0 0 1 0 3.6h-.2a1.8 1.8 0 0 0-.9 3Z" />
            </svg>
          </AppLink>
          <NotificationBell />
        </div>
      </header>

      <ProfileHeroDisplay
        name={currentUser.name}
        surname={currentUser.surname}
        avatar={currentUser.avatar}
        handle={currentUser.handle}
        metaExtra={`${currentUser.gender} · ID ${currentUser.id}`}
        bio={currentUser.bio || ''}
        cosmetics={playerProfile?.cosmetics}
        bannerFallback={currentUser.bannerGradient}
        bannerImage={currentUser.bannerImage || undefined}
        editable={isRegistered}
        uploadingAvatar={uploadingAvatar}
        uploadingBanner={uploadingBanner}
        onEditName={() => void editProfileName()}

      >
        <div className={profileStyles.statPills}>
          <button
            type="button"
            className={`${profileStyles.statPill} ${profileStyles.statPillBtn}`}
            onClick={() => setFollowListMode('followers')}
          >
            <span className={profileStyles.statPillValue}>{stats.followers}</span>
            <span className={profileStyles.statPillLabel}>{t.followers}</span>
          </button>
          <button
            type="button"
            className={`${profileStyles.statPill} ${profileStyles.statPillBtn}`}
            onClick={() => setFollowListMode('following')}
          >
            <span className={profileStyles.statPillValue}>{stats.following}</span>
            <span className={profileStyles.statPillLabel}>{t.following}</span>
          </button>
          <div className={profileStyles.statPill}>
            <span className={profileStyles.statPillValue}>{stats.likes}</span>
            <span className={profileStyles.statPillLabel}>{t.likes}</span>
          </div>
          <div className={profileStyles.statPill}>
            <span className={profileStyles.statPillValue}>{stats.viewsReceived}</span>
            <span className={profileStyles.statPillLabel}>{t.views}</span>
          </div>
        </div>
      </ProfileHeroDisplay>

      <input
        ref={avatarInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={handleAvatarFile}
      />
      <input
        ref={bannerInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={handleBannerFile}
      />

      {profileEditOpen && (
        <div className={profileStyles.profileEditOverlay} role="presentation" onClick={() => !savingProfileDetails && setProfileEditOpen(false)}>
          <section className={profileStyles.profileEditPanel} role="dialog" aria-modal="true" aria-labelledby="profile-edit-heading" onClick={(event) => event.stopPropagation()}>
            <div className={profileStyles.profileEditHeader}>
              <div>
                <span className={profileStyles.profileEditEyebrow}>GESBX PROFİLİ</span>
                <h2 id="profile-edit-heading" className={profileStyles.profileEditTitle}>Profilini yenilə</h2>
                <p className={profileStyles.profileEditSubtitle}>Məlumatlarını və şəkillərini bir yerdən idarə et.</p>
              </div>
              <button type="button" className={profileStyles.profileEditClose} onClick={() => setProfileEditOpen(false)} disabled={savingProfileDetails} aria-label="Pəncərəni bağla">×</button>
            </div>

            <div className={profileStyles.profileEditFields}>
              <label className={profileStyles.profileEditField}>
                <span>Ad</span>
                <input value={editProfileFirstName} maxLength={60} placeholder="Adını daxil et" onChange={(event) => setEditProfileFirstName(event.target.value)} />
              </label>
              <label className={profileStyles.profileEditField}>
                <span>Soyad</span>
                <input value={editProfileLastName} maxLength={60} placeholder="Soyadını daxil et" onChange={(event) => setEditProfileLastName(event.target.value)} />
              </label>
              <label className={profileStyles.profileEditField}>
                <span>Haqqımda</span>
                <textarea value={editProfileBio} maxLength={240} rows={3} placeholder="Özün haqqında qısa məlumat yaz…" onChange={(event) => setEditProfileBio(event.target.value)} />
                <small>{editProfileBio.length}/240</small>
              </label>
            </div>

            <div className={profileStyles.profileEditMediaGroup}>
              <div className={profileStyles.profileEditSectionTitle}>Şəkillər</div>
              <div className={profileStyles.profileEditMediaCard}>
                <div className={profileStyles.profileEditMediaIcon}>◎</div>
                <div className={profileStyles.profileEditMediaInfo}><strong>Profil şəkli</strong><span>Hesabında görünən əsas şəkil</span></div>
                <button type="button" className={profileStyles.profileEditAction} onClick={() => avatarInputRef.current?.click()} disabled={uploadingAvatar}>{uploadingAvatar ? 'Hazırlanır…' : 'Dəyiş'}</button>
                <button type="button" className={profileStyles.profileEditRemove} style={{ color: '#ff5b64', fontWeight: 700 }} onClick={() => void removeProfilePhoto('avatar')} disabled={uploadingAvatar}>Sil</button>
              </div>
              <div className={profileStyles.profileEditMediaCard}>
                <div className={profileStyles.profileEditMediaIcon}>▱</div>
                <div className={profileStyles.profileEditMediaInfo}><strong>Qapaq şəkli</strong><span>Profilinin yuxarı fonu</span></div>
                <button type="button" className={profileStyles.profileEditAction} onClick={() => bannerInputRef.current?.click()} disabled={uploadingBanner}>{uploadingBanner ? 'Hazırlanır…' : 'Dəyiş'}</button>
                <button type="button" className={profileStyles.profileEditRemove} style={{ color: '#ff5b64', fontWeight: 700 }} onClick={() => void removeProfilePhoto('banner')} disabled={uploadingBanner || !currentUser.bannerImage}>Sil</button>
              </div>
            </div>

            <div className={profileStyles.profileEditFooter}>
              <button type="button" className={profileStyles.profileEditCancel} onClick={() => setProfileEditOpen(false)} disabled={savingProfileDetails}>Bağla</button>
              <button type="button" className={profileStyles.profileEditSave} onClick={() => void saveProfileDetails()} disabled={savingProfileDetails}>{savingProfileDetails ? 'Saxlanılır…' : 'Dəyişiklikləri saxla'}</button>
            </div>
          </section>
        </div>
      )}

      <ProfilePhotoEditorModal
        open={photoEditor !== null}
        kind={photoEditor?.kind ?? 'avatar'}
        file={photoEditor?.file ?? null}
        onClose={closePhotoEditor}
        onConfirm={(file) => {
          const kind = photoEditor?.kind ?? 'avatar';
          void uploadProfilePhoto(kind, file);
        }}
      />

      <div className={profileStyles.profileQuickRow}>
        <button type="button" className={`${profileStyles.profileQuickBtn} ${profileStyles.quickAlliance}`} onClick={() => setShowAllianceModal(true)}>
          <span className={profileStyles.actionIcon} aria-hidden="true"><svg data-neon-gradient="true" width="23" height="23" viewBox="0 0 64 64" fill="none"><defs><linearGradient id="profileAllianceGlyph" x1="8" y1="6" x2="56" y2="58"><stop stopColor="#38BDF8"/><stop offset=".52" stopColor="#818CF8"/><stop offset="1" stopColor="#EC4899"/></linearGradient></defs><path d="M32 5 53 13v16c0 14-8.5 24-21 30C19.5 53 11 43 11 29V13L32 5Z" fill="url(#profileAllianceGlyph)" fillOpacity=".72" stroke="url(#profileAllianceGlyph)" strokeWidth="3.5" strokeLinejoin="round"/><path d="m21 31 7 7 15-16" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/></svg></span>
          <span className={profileStyles.actionLabel}>İttifaq</span>
        </button>
        <button type="button" className={`${profileStyles.profileQuickBtn} ${profileStyles.quickRank}`} onClick={() => setShowRankModal(true)}>
          <span className={profileStyles.actionIcon} aria-hidden="true"><svg width="23" height="23" viewBox="0 0 64 64" fill="none"><defs><linearGradient id="profileRankGlyph" x1="7" y1="5" x2="57" y2="59"><stop stopColor="#38BDF8"/><stop offset=".52" stopColor="#818CF8"/><stop offset="1" stopColor="#EC4899"/></linearGradient></defs><path d="M18 8h28v13c0 13-5 21-14 25-9-4-14-12-14-25V8Z" fill="url(#profileRankGlyph)" fillOpacity=".78" stroke="url(#profileRankGlyph)" strokeWidth="3.5" strokeLinejoin="round"/><path d="M18 15H8v7c0 9 5 14 15 15M46 15h10v7c0 9-5 14-15 15M32 46v8M21 57h22" stroke="url(#profileRankGlyph)" strokeWidth="4" strokeLinecap="round"/><path d="m32 16 3.5 7 7.5 1-5.5 5.5 1.3 7.5-6.8-3.6-6.8 3.6 1.3-7.5-5.5-5.5 7.5-1L32 16Z" fill="#fff" fillOpacity=".88"/></svg></span>
          <span className={profileStyles.actionLabel}>Reytinq</span>
        </button>
        <button type="button" className={`${profileStyles.profileQuickBtn} ${profileStyles.quickGifts}`} onClick={() => setShowGiftsModal(true)}>
          <span className={profileStyles.actionIcon} aria-hidden="true"><svg width="23" height="23" viewBox="0 0 64 64" fill="none"><defs><linearGradient id="profileGiftGlyph" x1="6" y1="7" x2="58" y2="57"><stop stopColor="#38BDF8"/><stop offset=".52" stopColor="#818CF8"/><stop offset="1" stopColor="#EC4899"/></linearGradient></defs><path d="M8 26h48v30H8V26Z" fill="url(#profileGiftGlyph)" fillOpacity=".72" stroke="url(#profileGiftGlyph)" strokeWidth="3.5" strokeLinejoin="round"/><path d="M5 17h54v12H5V17Z" fill="url(#profileGiftGlyph)" stroke="url(#profileGiftGlyph)" strokeWidth="3.5" strokeLinejoin="round"/><path d="M32 17v39" stroke="#fff" strokeWidth="4"/><path d="M32 17c-15 0-20-2-18-9 2-7 13-4 18 9Zm0 0c15 0 20-2 18-9-2-7-13-4-18 9Z" fill="url(#profileGiftGlyph)" stroke="#fff" strokeWidth="2.5" strokeLinejoin="round"/></svg></span>
          <span className={profileStyles.actionLabel}>Hədiyyələr</span>
        </button>
        <Link href="/profile/xp" className={`${profileStyles.profileQuickBtn} ${profileStyles.quickXp}`} aria-label={`Gündəlik XP: ${dailyXp.toLocaleString('az-AZ')}. XP statistikasını aç`}>
          <span className={profileStyles.xpQuickMark} aria-hidden="true">XP</span>
          <span className={profileStyles.xpQuickLabel}>Gündəlik XP</span>
          <span className={profileStyles.xpQuickValue}>{dailyXp.toLocaleString('az-AZ')}</span>
        </Link>

      </div>

      <div className={profileStyles.contentStack}>
        <section className={profileStyles.postsPanel}>
          <div className={profileStyles.postsSectionHead}>
            <h2 className={profileStyles.postsSectionTitle}>{t.postsTitle}</h2>
            <div className={profileStyles.postsHeaderActions}>
              <span className={profileStyles.postsSectionCount}>{posts.length} paylaşım</span>
              <button
                type="button"
                className={profileStyles.postsAddButton}
                onClick={handleOpenUploadModal}
                aria-label="Yeni paylaşım"
                title="Yeni paylaşım"
              >+</button>
            </div>
          </div>
          <p className={profileStyles.postsSectionSub}>{t.postsSubtitle}</p>
          {postsLoadError ? (
            <div style={{ textAlign: 'center', padding: 16, color: '#f87171', fontSize: 13 }}>{postsLoadError}</div>
          ) : null}
          {postsLoading ? (
            <div className={profileStyles.postsEmpty} role="status">
              <p className={profileStyles.postsEmptyTitle}>Paylaşımlar yüklənir…</p>
            </div>
          ) : posts.length === 0 ? (
            <div className={profileStyles.postsEmpty}>
              <p className={profileStyles.postsEmptyTitle}>{t.noPosts}</p>
              <p className={profileStyles.postsEmptyHint}>{t.noPostsHint}</p>
            </div>
          ) : (
            <div className={profileStyles.postGridPremium}>
              {posts.map((post, index) => (
                <div key={post.id} className={profileStyles.postTile} onClick={() => { setShowProfileComments(false); setSelectedPostId(post.id); }}>
                  {(post.mediaUrl || post.thumbnail) ? (post.mediaType === 'video' ? (
                    <VideoPostPreview
                      src={post.mediaUrl}
                      thumbnailUrl={post.thumbnail}
                      overlayClassName={profileStyles.postVideoPlay}
                      priority={index < 3}
                    />
                  ) : (
                    <img src={post.mediaUrl} alt={post.title} />
                  )) : <span className={profileStyles.postMediaPending}>Media yüklənir...</span>}
                  {post.moderationStatus === 'pending' && (
                    <span className={profileStyles.pendingPostBadge}>Yüklənir...</span>
                  )}
                  {post.moderationStatus === 'rejected' && (
                    <span className={profileStyles.pendingPostBadge}>Rədd edildi</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <FollowListSheet
        open={followListMode !== null}
        onClose={() => setFollowListMode(null)}
        userId={currentUser.id}
        mode={followListMode ?? 'followers'}
        title={followListMode === 'following' ? t.followingList : t.followersList}
        emptyText={followListMode === 'following' ? t.emptyFollowing : t.emptyFollowers}
      />

      {isSuperAdmin(currentUser.id) && (
        <AdminPanel userId={currentUser.id} displayName={`${currentUser.name} ${currentUser.surname}`.trim()} />
      )}

      <AppBottomNav activeTab="profile" />

      {activePost && (
        <div
          className={`${socialStyles.modalOverlay} ${profileStyles.postViewerOverlay}`}
          onClick={closePostViewer}
          role="dialog"
          aria-modal="true"
          aria-label="Paylaşım"
        >
          <div className={profileStyles.postViewerSheet} onClick={(e) => e.stopPropagation()}>
            <div className={profileStyles.postViewerHeader}>
              <h3 className={profileStyles.postViewerTitle}>{activePost.title}</h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ position: 'relative' }}><button type="button" className={socialStyles.commentMiniAction} onClick={() => setOwnPostMenuOpen((open) => !open)} aria-label="Paylaşım menyusu" aria-expanded={ownPostMenuOpen} style={{ width: 30, height: 34, padding: 0, border: 0, borderRadius: 0, background: 'transparent', boxShadow: 'none', color: '#fff', fontSize: 27, lineHeight: 1 }}>⋮</button>{ownPostMenuOpen && <div role="menu" style={{ position: 'absolute', right: 0, top: 38, zIndex: 10, minWidth: 130, padding: 6, borderRadius: 10, background: '#111827', border: '1px solid rgba(255,255,255,.18)' }}><button type="button" role="menuitem" onClick={() => { setOwnPostMenuOpen(false); void handleDeleteOwnPost(activePost.id); }} style={{ width: '100%', padding: 10, border: 0, background: 'transparent', color: '#ff5b64', textAlign: 'left', fontWeight: 700 }}>Sil</button></div>}</div>
                <button type="button" className={profileStyles.profileModalClose} onClick={closePostViewer} aria-label="Bağla">✕</button>
              </div>
            </div>

            <div className={profileStyles.postViewerMedia}>
              {activePost.mediaUrl ? activePost.mediaType === 'video' ? (
                <video src={activePost.mediaUrl} controls playsInline />
              ) : (
                <img src={activePost.mediaUrl} alt={activePost.title} />
              ) : <span className={profileStyles.postMediaPending}>Media yüklənir...</span>}
            </div>

            <div className={profileStyles.postViewerBody}>
              {activePost.moderationStatus !== 'approved' ? (
                <p className={profileStyles.postPendingNotice}>
                  {activePost.moderationStatus === 'pending'
                    ? 'Media hazırlanır. Yükləmə tamamlandıqda paylaşım avtomatik yayımlanacaq.'
                    : 'Bu paylaşım administrator tərəfindən rədd edilib və başqalarına göstərilmir. Yenidən paylaşmaq üçün yeni paylaşım yarada bilərsiniz.'}
                </p>
              ) : <div className={profileStyles.postViewerActions}>
                <div className={profileStyles.postViewerActionGroup}>
                  <button
                    type="button"
                    className={profileStyles.postViewerActionBtn}
                    onClick={() => handleLike(activePost.id)}
                    disabled={activePost.isLiked}
                    aria-label="Bəyən"
                  >
                    <PostActionIcon kind={activePost.isLiked ? 'like-active' : 'like'} alt="Bəyən" size="sm" />
                    <span>{activePost.likes}</span>
                  </button>
                  <button type="button" className={profileStyles.postViewerActionBtn} onClick={() => setIsGiftModalOpen(true)}>
                    🎁 Hədiyyə
                  </button>
                </div>
                <div className={profileStyles.postViewerActionGroup}>
                  <button
                    type="button"
                    className={profileStyles.postViewerActionBtn}
                    onClick={() => void handleSharePost(activePost.id, activePost.title)}
                    aria-label="Paylaş"
                  >
                    <PostActionIcon kind="share" alt="Paylaş" size="sm" />
                  </button>
                  <button type="button" className={profileStyles.postViewerActionBtn} onClick={handleReport} title="Bildir" aria-label="Bildir">
                    <PostActionIcon kind="report" alt="Bildir" size="sm" />
                  </button>
                </div>
              </div>}

              <div className={profileStyles.postViewerSection}>
                Alınan hədiyyələr ({activePost.receivedGifts.length})
              </div>
              <div className={profileStyles.postViewerGifts}>
                {activePost.receivedGifts.length === 0 ? (
                  <span style={{ fontSize: 11, color: '#64748b' }}>Hələ hədiyyə yoxdur</span>
                ) : (
                  activePost.receivedGifts.map((g, i) => (
                    <span key={i} title={`${g.name} (${g.price} ₼)`} style={{ fontSize: 22 }}>{g.icon}</span>
                  ))
                )}
              </div>

              <button
                type="button"
                className={profileStyles.postViewerCommentSubmit}
                onClick={() => setShowProfileComments(true)}
                style={{ width: '100%', marginTop: 10 }}
              >
                💬 Şərhlər və cavablar
              </button>
            </div>

            <div className={profileStyles.postViewerCloseBar}>
              <button type="button" className={profileStyles.postViewerCloseBtn} onClick={closePostViewer}>
                Bağla
              </button>
            </div>
          </div>
        </div>
      )}

      <PostCommentsSheet
        open={showProfileComments && Boolean(activePost)}
        postId={activePost?.id || null}
        postTitle={activePost?.title}
        onClose={() => setShowProfileComments(false)}
        currentUserId={currentUser.id}
        currentUserName={`${currentUser.name || 'Sən'} ${currentUser.surname || ''}`.trim()}
        currentUserAvatar={currentUser.avatar}
      />

      {showWalletModal && (
        <div className={socialStyles.modalOverlay} onClick={() => setShowWalletModal(false)}>
          <div className={socialStyles.modalSheet} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h2 className={socialStyles.modalTitle}>₼ {t.wallet}</h2>
              <button type="button" className={profileStyles.profileModalClose} onClick={() => setShowWalletModal(false)} aria-label="Bağla">✕</button>
            </div>
            <div className={profileStyles.walletModalAmount}>
              {isBalanceVisible ? `${manat.toLocaleString('az-AZ')} Manat` : '••••••'}
            </div>
            <div className={profileStyles.walletModalActions}>
              <button type="button" className={socialStyles.secondaryBtn} style={{ flex: 1 }} onClick={() => setIsBalanceVisible(!isBalanceVisible)}>
                {isBalanceVisible ? t.hide : t.show}
              </button>
            </div>
            <section style={{ marginTop: 18, padding: 14, borderRadius: 16, border: '1px solid rgba(34,211,238,0.24)', background: 'rgba(15,23,42,0.55)' }}>
              <h3 style={{ margin: '0 0 6px', fontSize: 15, fontWeight: 800 }}>Təsdiqlənmiş email</h3>
              <p style={{ margin: '0 0 10px', color: '#94a3b8', fontSize: 12 }}>
                Referral və pul çıxarışı üçün hesab emailini bağla və təsdiqlə.
              </p>
              <input
                type="email"
                value={accountEmail}
                onChange={(event) => setAccountEmail(event.target.value)}
                placeholder="Email ünvanı"
                autoComplete="email"
                className={profileStyles.registerInput}
                disabled={accountEmailVerified}
              />
              {!accountEmailVerified ? (
                <input
                  type="password"
                  value={accountPassword}
                  onChange={(event) => setAccountPassword(event.target.value)}
                  placeholder="Şifrə (ən azı 6 simvol)"
                  autoComplete="new-password"
                  className={profileStyles.registerInput}
                  style={{ marginTop: 8 }}
                />
              ) : null}
              <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                {!accountEmailVerified ? (
                  <button type="button" className={socialStyles.primaryBtn} disabled={accountSecurityBusy} onClick={() => void handleLinkAndVerifyEmail()}>
                    {accountSecurityBusy ? 'Gözlə…' : auth.currentUser?.email ? 'Təsdiq linkini göndər' : 'Emaili hesaba bağla'}
                  </button>
                ) : <span style={{ color: '#67e8f9', fontWeight: 700 }}>Email təsdiqlənib</span>}
                <button type="button" className={socialStyles.secondaryBtn} disabled={accountSecurityBusy} onClick={() => void handleCheckEmailVerification()}>
                  Təsdiqi yoxla
                </button>
              </div>
              {accountSecurityMessage ? <p role="status" style={{ margin: '8px 0 0', color: '#cbd5e1', fontSize: 12 }}>{accountSecurityMessage}</p> : null}
            </section>

            <section style={{ marginTop: 12, padding: 14, borderRadius: 16, border: '1px solid rgba(168,85,247,0.25)', background: 'rgba(15,23,42,0.55)' }}>
              <h3 style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 800 }}>Dost dəvəti</h3>
              <p style={{ margin: '0 0 10px', color: '#c4b5fd', fontSize: 12, lineHeight: 1.5 }}>
                Cüzdanı aktivləşdirmək üçün 2 dəvətin hər biri 6.500 XP toplamalı və aktiv status almalıdır.
              </p>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10, padding: '8px 10px', borderRadius: 10, background: 'rgba(124,58,237,0.12)', color: '#e9d5ff', fontSize: 12 }}>
                <span>
                  Aktiv referal: {walletReferralProgressReady ? `${Math.min(walletReferralCount, 2)}/2` : '—/2'}
                </span>
                <button
                  type="button"
                  onClick={() => void loadWalletReferralProgress()}
                  disabled={walletReferralProgressLoading}
                  style={{ border: 0, background: 'transparent', color: '#c4b5fd', fontWeight: 700, cursor: walletReferralProgressLoading ? 'wait' : 'pointer' }}
                >
                  {walletReferralProgressLoading ? 'Yoxlanır…' : 'Yenilə'}
                </button>
              </div>
              {walletReferralProgressError ? (
                <p role="status" style={{ margin: '0 0 10px', color: '#fca5a5', fontSize: 12 }}>{walletReferralProgressError}</p>
              ) : null}
              <button type="button" className={socialStyles.secondaryBtn} disabled={referralBusy} onClick={() => void handleLoadReferralCode()}>
                {referralBusy ? 'Gözlə…' : 'Dəvət kodumu göstər'}
              </button>
              {myReferralCode ? <p style={{ margin: '8px 0', color: '#c4b5fd', fontWeight: 800, letterSpacing: 2 }}>{myReferralCode}</p> : null}
              <button
                type="button"
                className={walletActivated ? socialStyles.secondaryBtn : socialStyles.primaryBtn}
                onClick={() => void handleActivateWallet()}
                disabled={walletActivated || walletActivationBusy || !walletReferralProgressReady || walletReferralCount < 2}
                style={{ marginTop: 8 }}
              >
                {walletActivated ? 'Cüzdan aktivdir' : walletActivationBusy ? 'Aktivləşdirilir…' : 'Cüzdanı aktivləşdir'}
              </button>
              <form onSubmit={handleApplyReferralCode} style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <input
                  value={applyReferralCode}
                  onChange={(event) => setApplyReferralCode(event.target.value.toUpperCase())}
                  placeholder="Dəvət kodu"
                  maxLength={20}
                  className={profileStyles.registerInput}
                />
                <button type="submit" className={socialStyles.primaryBtn} disabled={referralBusy || !applyReferralCode.trim()}>
                  Tətbiq et
                </button>
              </form>
              {referralMessage ? <p role="status" style={{ margin: '8px 0 0', color: '#cbd5e1', fontSize: 12 }}>{referralMessage}</p> : null}
            </section>

            <section style={{ marginTop: 12, padding: 14, borderRadius: 16, border: '1px solid rgba(34,197,94,0.22)', background: 'rgba(15,23,42,0.55)' }}>
              <h3 style={{ margin: '0 0 6px', fontSize: 15, fontWeight: 800 }}>Manatı çıxar</h3>
              <p style={{ margin: '0 0 10px', color: '#94a3b8', fontSize: 12 }}>
                {walletActivated
                  ? 'Cüzdan aktivdir. Minimum 10 AZN; sorğu balansdan ayrılır və 48 saatlıq yoxlamaya keçir.'
                  : 'Pul çıxarmaq üçün əvvəlcə 2 aktiv və hərəsi 6.500 XP toplamış referalla cüzdanı aktivləşdir.'}
              </p>
              <form onSubmit={handleCreateWithdrawal} style={{ display: 'grid', gap: 8 }}>
                <input
                  type="number"
                  min={10}
                  step={1}
                  value={withdrawAmount}
                  onChange={(event) => setWithdrawAmount(event.target.value)}
                  className={profileStyles.registerInput}
                  aria-label="Çıxarış məbləği, AZN"
                  disabled={!walletReferralProgressReady || !walletActivated}
                />
                <input
                  type="email"
                  value={withdrawEmail}
                  onChange={(event) => setWithdrawEmail(event.target.value)}
                  placeholder="Təsdiqlənmiş PayPal emaili"
                  className={profileStyles.registerInput}
                  required
                  disabled={!walletReferralProgressReady || walletReferralCount < 2}
                />
                <button type="submit" className={socialStyles.primaryBtn} disabled={withdrawBusy || !accountEmailVerified || !walletReferralProgressReady || !walletActivated}>
                  {withdrawBusy ? 'Sorğu göndərilir…' : 'Çıxarış sorğusu yarat'}
                </button>
              </form>
              {withdrawMessage ? <p role="status" style={{ margin: '8px 0 0', color: '#cbd5e1', fontSize: 12 }}>{withdrawMessage}</p> : null}
            </section>
          </div>
        </div>
      )}

      {showAllianceModal && (
        <div className={socialStyles.modalOverlay} onClick={() => setShowAllianceModal(false)}>
          <div className={socialStyles.modalSheet} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h2 className={socialStyles.modalTitle}>🛡️ {t.allianceTitle}</h2>
              <button type="button" className={profileStyles.profileModalClose} onClick={() => setShowAllianceModal(false)} aria-label="Bağla">✕</button>
            </div>
            <AllianceProfileCard title={t.allianceTitle} />
          </div>
        </div>
      )}

      {showRankModal && (
        <div className={socialStyles.modalOverlay} onClick={() => setShowRankModal(false)}>
          <div className={socialStyles.modalSheet} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h2 className={socialStyles.modalTitle}>🏆 {t.rankTitle}</h2>
              <button type="button" className={profileStyles.profileModalClose} onClick={() => setShowRankModal(false)} aria-label="Bağla">✕</button>
            </div>
            <div className={profileStyles.glassCardBody} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderRadius: 16, background: 'rgba(15,23,42,0.5)' }}>
              <div>
                <div style={{ fontSize: 11, color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>{t.activeSeason}</div>
                <div style={{ fontSize: 30, fontWeight: 900, color: '#f1f5f9', margin: '4px 0' }}>Unranked</div>
                <div style={{ fontSize: 12, color: '#94a3b8' }}>{t.score}: <strong style={{ color: '#f472b6' }}>{stats.activeSeasonScore}</strong></div>
              </div>
              <div className={profileStyles.rankBadge}>🛡️</div>
            </div>
          </div>
        </div>
      )}

      {showGiftsModal && (
        <div className={socialStyles.modalOverlay} onClick={() => setShowGiftsModal(false)}>
          <div className={socialStyles.modalSheet} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h2 className={socialStyles.modalTitle}>🎁 {t.giftGallery} ({allReceivedGifts.length})</h2>
              <button type="button" className={profileStyles.profileModalClose} onClick={() => setShowGiftsModal(false)} aria-label="Bağla">✕</button>
            </div>
            {allReceivedGifts.length === 0 ? (
              <div style={{ color: '#64748b', fontSize: 13, textAlign: 'center', padding: '24px 0' }}>{t.noGifts}</div>
            ) : (
              <div className={profileStyles.giftGrid}>
                {allReceivedGifts.map((gift, idx) => (
                  <div key={idx} className={profileStyles.giftItem}>
                    <div className={profileStyles.giftIcon}>{gift.icon}</div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#e2e8f0' }}>{gift.name.split(' ')[0]}</div>
                    <div style={{ fontSize: 10, color: '#f472b6', fontWeight: 600 }}>{gift.price} ₼</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {showBoostOptions && (
        <div style={modalOverlayStyle} onClick={() => !buyingDiscoverBoost && setShowBoostOptions(false)}>
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="discover-boost-title"
            onClick={(event) => event.stopPropagation()}
            style={{ ...modalContentStyle, width: '92%', maxWidth: 420, height: 'auto', maxHeight: 'calc(100dvh - 32px)', overflowY: 'auto', padding: 22, gap: 14, color: '#f8fafc', background: '#111827', border: '1px solid #374151' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 id="discover-boost-title" style={{ margin: 0, fontSize: 19 }}>Videonu Kəşf etə çıxart</h2>
              <button type="button" onClick={() => setShowBoostOptions(false)} disabled={buyingDiscoverBoost} aria-label="Bağla" style={{ color: '#e5e7eb', background: 'transparent', border: 0, fontSize: 20, cursor: 'pointer' }}>✕</button>
            </div>
            <p style={{ margin: 0, color: '#9ca3af', fontSize: 13 }}>Boost yalnız seçdiyin videonu Kəşf et bölməsində önə çıxarır.</p>
            <label style={{ display: 'grid', gap: 6, color: '#e5e7eb', fontSize: 13 }}>
              Önə çıxarılacaq video
              <select value={selectedBoostPostId} onChange={(event) => setSelectedBoostPostId(event.target.value)}
                disabled={buyingDiscoverBoost || !!retryPendingBoost}
                style={{ width: '100%', padding: 12, borderRadius: 10, color: '#f8fafc', background: '#1f2937', border: '1px solid #4b5563' }}>
                <option value="">{postsLoading ? 'Videolar yüklənir…' : 'Video seç'}</option>
                {eligibleBoostVideos.map((post, index) => <option key={post.id} value={post.id}>{post.title.trim().slice(0, 60) || 'Video ' + (index + 1)} · {new Date(post.createdAt).toLocaleString('az-AZ')}{boostRecords.some(boost => boost.postId === post.id && boost.until > boostNow) ? ' · Aktiv Boost' : ''}</option>)}
              </select>
            </label>
            {selectedBoostVideo && <video key={selectedBoostVideo.id} src={selectedBoostVideo.mediaUrl} muted playsInline controls preload="metadata" style={{ width: '100%', maxHeight: 150, borderRadius: 8, background: '#030712' }} />}
            {!postsLoading && !eligibleBoostVideos.length && <p style={{ margin: 0, fontSize: 13, color: '#fbbf24' }}>Boost üçün təsdiqlənmiş, aktiv video yoxdur.</p>}
            {activeBoost && <p style={{ margin: 0, fontSize: 13, color: '#c4b5fd' }}>Aktiv Boost: {boostRecords.filter(boost => boost.userId === userId && boost.until > boostNow).length} · Ən uzun qalan müddət: {Math.ceil((discoverBoostUntil - boostNow) / 1000)} saniyə</p>}
            {selectedBoostUntil > boostNow && <p style={{ margin: 0, fontSize: 13, color: '#c4b5fd' }}>Bu videonun qalan müddəti: {Math.ceil((selectedBoostUntil - boostNow) / 1000)} saniyə. Yeni müddət onun üzərinə əlavə ediləcək.</p>}
            {discoverBoostOptionsError && <div role="alert" style={{ fontSize: 13, color: '#fbbf24' }}>{discoverBoostOptionsError} <button type="button" onClick={() => setBoostRetry(v => v + 1)}>Yenilə</button></div>}
            {!discoverBoostOptionsLoaded && !discoverBoostOptionsError && <p style={{ margin: 0, fontSize: 13 }}>Server qiymətləri yüklənir…</p>}
            {discoverBoostOptionsLoaded && !discoverBoostXpModeEnabled && <p style={{ margin: 0, fontSize: 13, color: '#fbbf24' }}>XP rejimini aktiv et.</p>}
            {selectedVideoTooShort && <p style={{ margin: 0, fontSize: 13, color: '#fbbf24' }}>Bu videonun paylaşım müddəti seçilmiş Boost üçün kifayət etmir.</p>}
            {boostPurchaseError && <p role="alert" style={{ margin: 0, fontSize: 13, color: '#fbbf24' }}>{boostPurchaseError}</p>}
            <button type="button" disabled style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 6, textAlign: 'left', padding: '10px 12px', borderRadius: 10, border: '1px solid #8b5cf6', background: 'rgba(124,58,237,.22)', color: '#f8fafc', cursor: 'not-allowed' }}>
              <strong style={{ display: 'block' }}>▶ Reklama bax · 2 dəqiqə</strong>
              <span style={{ display: 'block', marginTop: 5, fontSize: 12, color: '#9ca3af' }}>AdMob reklamı və server təsdiqi qoşulandan sonra aktiv olacaq.</span>
            </button>
            <div style={{ position: 'relative', width: '100%', minWidth: 0 }}>
            <div
              ref={boostOptionsScrollRef}
              role="group"
              aria-label="Boost müddəti və XP seçimi"
              onWheel={(event) => {
                const delta = Math.abs(event.deltaY) > Math.abs(event.deltaX)
                  ? event.deltaY
                  : event.deltaX;
                event.currentTarget.scrollLeft += delta;
                if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) event.preventDefault();
              }}
              style={{
                display: 'flex',
                flexDirection: 'row',
                gap: 8,
                maxWidth: '100%',
                overflowX: 'auto',
                overflowY: 'hidden',
                overscrollBehaviorX: 'contain',
                overscrollBehaviorY: 'none',
                scrollSnapType: 'x mandatory',
                scrollbarWidth: 'thin',
                scrollbarColor: '#6b7280 #1f2937',
                touchAction: 'pan-x',
                paddingBottom: 6,
              }}
            >
              {discoverBoostOptions.map((option) => {
                const selected = option.durationMs === selectedDiscoverBoostOption.durationMs;
                const hasEnoughXp = Number(playerProfile?.xp || 0) >= option.cost;
                return (
                  <button
                    key={option.durationMs}
                    type="button"
                    aria-pressed={selected}
                    disabled={buyingDiscoverBoost || !!retryPendingBoost || !discoverBoostOptionsLoaded}
                    onClick={() => setSelectedDiscoverBoostDuration(option.durationMs)}
                    style={{
                      display: 'flex',
                      flex: '0 0 142px',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      justifyContent: 'center',
                      gap: 6,
                      minHeight: 68,
                      padding: '10px 12px',
                      borderRadius: 10,
                      border: selected ? '1px solid #8b5cf6' : '1px solid #374151',
                      background: selected ? 'rgba(124,58,237,.22)' : '#1f2937',
                      color: hasEnoughXp ? '#f8fafc' : '#9ca3af',
                      textAlign: 'left',
                      cursor: buyingDiscoverBoost ? 'wait' : 'pointer',
                      scrollSnapAlign: 'start',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    <strong>{option.label}</strong>
                    <span style={{ fontWeight: 700, color: selected ? '#c4b5fd' : '#d1d5db' }}>
                      {option.cost.toLocaleString('az-AZ')} XP
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              aria-label="Növbəti boost müddətlərinə keç"
              title="Sağa sürüşdür"
              disabled={buyingDiscoverBoost}
              onClick={() => boostOptionsScrollRef.current?.scrollBy({ left: 300, behavior: 'smooth' })}
              style={{ position: 'absolute', right: 2, top: '50%', transform: 'translateY(-50%)', display: 'grid', placeItems: 'center', width: 38, height: 44, padding: 0, border: '1px solid rgba(167,139,250,.72)', borderRadius: 12, background: 'linear-gradient(145deg, rgba(91,33,182,.96), rgba(49,46,129,.97))', color: '#fff', cursor: 'pointer', boxShadow: '0 4px 16px rgba(76,29,149,.38), inset 0 1px 0 rgba(255,255,255,.16)' }}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 12h14" />
                <path d="m12 5 7 7-7 7" />
              </svg>
            </button>
            </div>
            <button
              type="button"
              disabled={buyingDiscoverBoost || !userId || (!retryPendingBoost && (!selectedBoostVideo || selectedVideoTooShort || !discoverBoostOptionsLoaded || !discoverBoostXpModeEnabled || Number(playerProfile?.xp || 0) < selectedDiscoverBoostOption.cost))}
              onClick={async () => {
                if (!userId || boostPurchaseLock.current) return;
                const purchase = retryPendingBoost ?? { userId, postId: selectedBoostPostId, durationMs: selectedDiscoverBoostOption.durationMs, cost: selectedDiscoverBoostOption.cost, operationId: createSecureOperationId() };
                boostPurchaseLock.current = true;
                setPendingBoost(purchase);
                try { localStorage.setItem('gespix_pending_boost_' + purchase.userId, JSON.stringify(purchase)); } catch {}
                setBuyingDiscoverBoost(true);
                setBoostPurchaseError('');
                try {
                  const result = await activateDiscoverBoost(purchase.userId, purchase.postId, purchase.durationMs, purchase.cost, purchase.operationId);
                  setBoostRecords(records => [...records.filter(boost => boost.postId !== result.postId || boost.userId !== purchase.userId), { userId: purchase.userId, until: result.until, postId: result.postId }]);
                  setBoostNow(Date.now());
                  try { localStorage.removeItem('gespix_pending_boost_' + purchase.userId); } catch {}
                  setPendingBoost(null);
                  setShowBoostOptions(false);
                } catch (err) {
                  const code = (err as { code?: string })?.code;
                  if (code && ['BOOST_PRICE_CHANGED', 'BOOST_DURATION_INVALID', 'BOOST_OPERATION_MISMATCH', 'BOOST_VIDEO_INVALID', 'BOOST_VIDEO_EXPIRES', 'XP_MODE_DISABLED', 'INSUFFICIENT_XP'].includes(code)) {
                    try { localStorage.removeItem('gespix_pending_boost_' + purchase.userId); } catch {}
                    setPendingBoost(null);
                    setBoostRetry(v => v + 1);
                  }
                  setBoostPurchaseError(err instanceof Error ? err.message : 'Kəşf boostu alınmadı');
                } finally {
                  boostPurchaseLock.current = false;
                  setBuyingDiscoverBoost(false);
                }
              }}
              style={{ textAlign: 'left', padding: 14, borderRadius: 12, border: 0, background: 'linear-gradient(100deg,#7c3aed,#4f46e5)', color: 'white', cursor: buyingDiscoverBoost ? 'wait' : 'pointer', opacity: buyingDiscoverBoost || (!retryPendingBoost && (!selectedBoostVideo || selectedVideoTooShort || !discoverBoostOptionsLoaded || !discoverBoostXpModeEnabled || Number(playerProfile?.xp || 0) < selectedDiscoverBoostOption.cost)) ? .5 : 1 }}
            >
              <strong style={{ display: 'block' }}>
                {buyingDiscoverBoost
                  ? 'Aktivləşdirilir…'
                  : retryPendingBoost ? 'Əməliyyatı yenidən yoxla' : discoverBoostOptionsLoaded ? `⚡ ${selectedDiscoverBoostOption.cost.toLocaleString('az-AZ')} XP xərclə · ${selectedDiscoverBoostOption.label}` : 'Qiymət gözlənilir'}
              </strong>
              <span style={{ display: 'block', marginTop: 5, fontSize: 12, color: '#e0e7ff' }}>
                Balans: {Number(playerProfile?.xp || 0).toLocaleString('az-AZ')} XP
                {discoverBoostOptionsLoaded && !retryPendingBoost && Number(playerProfile?.xp || 0) < selectedDiscoverBoostOption.cost
                  ? ` · ${selectedDiscoverBoostOption.cost - Number(playerProfile?.xp || 0)} XP çatmır`
                  : ''}
              </span>
            </button>
          </section>
        </div>
      )}

      {isUploadModalOpen && (
        <div className={socialStyles.modalOverlay} onClick={() => !isUploadingPost && setIsUploadModalOpen(false)}>
          <div
            className={socialStyles.modalSheet}
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(94vw, 480px)',
              maxHeight: '88dvh',
              overflowY: 'auto',
              padding: '18px 16px 20px',
              borderRadius: 26,
              background: 'linear-gradient(145deg, rgba(35, 43, 75, .96), rgba(48, 39, 82, .96))',
              border: '1px solid rgba(167, 139, 250, .34)',
              boxShadow: '0 18px 55px rgba(5, 8, 25, .48)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative', minHeight: 38, marginBottom: 14 }}>
              <h2 className={socialStyles.modalTitle} style={{ margin: 0, fontSize: 19, fontWeight: 750, letterSpacing: '.1px' }}>Yeni paylaşım</h2>
              <button type="button" className={profileStyles.profileModalClose} onClick={() => setIsUploadModalOpen(false)} disabled={isUploadingPost} aria-label="Bağla" style={{ position: 'absolute', right: 0, top: '50%', transform: 'translateY(-50%)', background: 'linear-gradient(135deg, #28b9e8 0%, #8062e8 55%, #a44fe7 100%)', color: '#fff', border: '1px solid rgba(255,255,255,.18)', boxShadow: '0 3px 12px rgba(128,98,232,.28)' }}>✕</button>
            </div>
            <form onSubmit={handleCreatePost}>
              {filePreviewUrl ? (
                <div style={{ position: 'relative', width: '100%', maxHeight: '42dvh', minHeight: 190, overflow: 'hidden', borderRadius: 20, marginBottom: 13, background: 'rgba(8, 12, 28, .72)', border: '1px solid rgba(167, 139, 250, .24)' }}>
                  {newPostType === 'video' ? (
                    <>
                      <video src={filePreviewUrl} autoPlay muted={postPreviewMuted} loop playsInline preload="auto" style={{ width: '100%', maxHeight: '42dvh', minHeight: 190, objectFit: 'contain', display: 'block' }} />
                      <button
                        type="button"
                        onClick={() => setPostPreviewMuted((muted) => !muted)}
                        aria-label={postPreviewMuted ? 'Videonun səsini aç' : 'Videonu səssiz et'}
                        title={postPreviewMuted ? 'Səsi aç' : 'Səsi bağla'}
                        style={{ position: 'absolute', top: 12, right: 12, zIndex: 2, display: 'grid', placeItems: 'center', width: 36, height: 36, padding: 0, border: '1px solid rgba(167, 139, 250, .62)', borderRadius: '50%', background: 'linear-gradient(135deg, rgba(40, 185, 232, .94), rgba(128, 98, 232, .96), rgba(164, 79, 231, .94))', color: '#fff', cursor: 'pointer', boxShadow: '0 3px 14px rgba(20, 18, 55, .42)' }}
                      >
                        <svg aria-hidden="true" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 5 6 9H3v6h3l5 4V5Z" />
                          {postPreviewMuted ? <><path d="m16 9 5 6" /><path d="m21 9-5 6" /></> : <><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9 9 0 0 1 0 13" /></>}
                        </svg>
                      </button>
                    </>
                  ) : (
                    <img src={filePreviewUrl} alt="Paylaşım önizləməsi" style={{ width: '100%', maxHeight: '42dvh', minHeight: 190, objectFit: 'contain', display: 'block' }} />
                  )}
                </div>
              ) : (
                <div aria-label="Paylaşımın önizləməsi" style={{ width: '100%', minHeight: 190, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, marginBottom: 13, borderRadius: 20, border: '1px dashed rgba(167, 139, 250, .48)', background: 'linear-gradient(145deg, rgba(74, 93, 155, .20), rgba(108, 76, 159, .18))', color: '#dcd8f5', textAlign: 'center' }}>
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="url(#postPreviewIconGradient)" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <defs><linearGradient id="postPreviewIconGradient" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse"><stop stopColor="#60a5fa" /><stop offset="1" stopColor="#a78bfa" /></linearGradient></defs>
                    <rect x="3" y="4" width="18" height="16" rx="3" />
                    <circle cx="8.5" cy="9" r="1.5" />
                    <path d="m4 17 5-5 3 3 2-2 6 5" />
                    <path d="M15 7h3" />
                  </svg>
                  <span style={{ fontSize: 14, fontWeight: 600 }}>Paylaşımın önizləməsi</span>
                </div>
              )}
              <textarea
                ref={postTitleTextareaRef}
                placeholder="Açıqlama yaz..."
                value={newPostTitle}
                onChange={(e) => setNewPostTitle(e.target.value)}
                className={socialStyles.input}
                rows={2}
                style={{ minHeight: 66, maxHeight: 110, resize: 'vertical', lineHeight: 1.45, marginBottom: 13, borderRadius: 16, background: 'rgba(24, 29, 55, .62)', borderColor: 'rgba(167, 139, 250, .30)', padding: '13px 14px' }}
              />
              <div className={profileStyles.postPickRow} style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', alignItems: 'center', justifyItems: 'center', gap: 10, margin: '0 0 14px' }}>
                
                
                
              <button type="button" className={profileStyles.postPickBtn} style={{ width: 48, height: 48, minWidth: 48, padding: 0, display: 'grid', placeItems: 'center' }} onClick={() => postGalleryInputRef.current?.click()} aria-label="Qalereyadan seç" title="Qalereya">
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="url(#galleryIconGradient)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <defs><linearGradient id="galleryIconGradient" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse"><stop stopColor="#60a5fa" /><stop offset="1" stopColor="#a78bfa" /></linearGradient></defs>
                    <rect x="3" y="3.5" width="18" height="17" rx="3" />
                    <circle cx="8.5" cy="9" r="1.5" />
                    <path d="m4 17 5-5 3 3 2-2 6 5" />
                  </svg>
                </button><button type="button" className={profileStyles.postPickBtn} style={{ width: 48, height: 48, minWidth: 48, padding: 0, display: 'grid', placeItems: 'center' }} onClick={() => postGalleryInputRef.current?.click()} aria-label="Şəkil seç" title="Şəkil seç">
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="url(#photoIconGradient)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <defs><linearGradient id="photoIconGradient" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse"><stop stopColor="#60a5fa" /><stop offset="1" stopColor="#a78bfa" /></linearGradient></defs>
                    <path d="M5 7h3l1.5-2h5L16 7h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
                    <circle cx="12" cy="13.5" r="3.5" />
                  </svg>
                </button><button type="button" className={profileStyles.postPickBtn} style={{ width: 48, height: 48, minWidth: 48, padding: 0, display: 'grid', placeItems: 'center' }} onClick={() => postGalleryInputRef.current?.click()} aria-label="Video seç" title="Video seç">
                  <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="url(#videoIconGradient)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <defs><linearGradient id="videoIconGradient" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse"><stop stopColor="#60a5fa" /><stop offset="1" stopColor="#a78bfa" /></linearGradient></defs>
                    <rect x="3" y="6" width="13" height="12" rx="3" />
                    <path d="m16 10 5-3v10l-5-3z" />
                  </svg>
                </button></div>
              <input ref={postGalleryInputRef} type="file" accept="image/*,.jpg,.jpeg,.png,.gif,.webp,.bmp,.avif,.heic,.heif,video/*" multiple className={profileStyles.hiddenFileInput} onChange={handlePostFileChange} />
              <input ref={postPhotoCameraInputRef} type="file" accept="image/*" className={profileStyles.hiddenFileInput} onChange={handlePostFileChange} />
              <input ref={postVideoCameraInputRef} type="file" accept="video/*" className={profileStyles.hiddenFileInput} onChange={handlePostFileChange} />
              
              <button type="submit" className={socialStyles.primaryBtn} disabled={isUploadingPost || isPreparingFile || !selectedFiles.length} style={{ width: '100%', minHeight: 48, borderRadius: 15 }}>
                {isUploadingPost ? 'Yüklənir...' : isPreparingFile ? 'Hazırlanır...' : 'Paylaş'}
              </button>
              {isPreparingFile && <p style={{ fontSize: 11, color: '#c9c5e5', textAlign: 'center', marginTop: 8 }}>Fayl hazırlanır...</p>}
              {isUploadingPost && <p style={{ fontSize: 11, color: '#c9c5e5', textAlign: 'center', marginTop: 8 }}>{uploadProgress || 'Paylaşım göndərilir...'}</p>}
            </form>
          </div>
        </div>
      )}

      {isGiftModalOpen && (
        <div style={modalOverlayStyle}>
          <div style={{ ...modalContentStyle, width: '90%', maxWidth: '400px', height: 'auto', padding: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>Hədiyyə Seçin</h3>
              <button onClick={() => setIsGiftModalOpen(false)} style={{ background: 'none', border: 'none', fontSize: '18px', cursor: 'pointer' }}>✕</button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '10px', marginBottom: '15px' }}>
              {availableGifts.map(gift => (
                <div 
                  key={gift.id} 
                  onClick={() => handleSendGift(gift)}
                  style={{ border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px', textAlign: 'center', cursor: 'pointer', background: '#f8fafc' }}
                >
                  <div style={{ fontSize: '30px', marginBottom: '5px' }}>{gift.icon}</div>
                  <div style={{ fontSize: '11px', fontWeight: 700, color: '#0f172a' }}>{gift.name}</div>
                  <div style={{ fontSize: '11px', color: '#4f46e5', fontWeight: 600, marginTop: '4px' }}>{gift.price} ₼</div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setIsGiftModalOpen(false)}
              style={{ width: '100%', minHeight: 44, border: '1px solid #cbd5e1', borderRadius: 10, background: '#e2e8f0', color: '#0f172a', fontWeight: 800, cursor: 'pointer' }}
            >
              ← Geri qayıt
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

const fullScreenWrapperStyle: React.CSSProperties = {
  width: '100%',
  minHeight: '100vh',
  backgroundColor: '#ffffff',
  position: 'relative',
  paddingBottom: '80px',
  boxSizing: 'border-box'
};

const topHeaderStandardStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '15px 20px',
  borderBottom: '1px solid #f1f5f9',
  backgroundColor: '#ffffff',
  position: 'sticky',
  top: 0,
  zIndex: 80
};

const mainContentContainerStyle: React.CSSProperties = {
  width: '100%',
  maxWidth: '800px',
  margin: '0 auto',
  boxSizing: 'border-box'
};

const balanceHeaderContainerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '15px 20px',
  borderBottom: '1px solid #f1f5f9',
  flexWrap: 'wrap',
  gap: '10px'
};

const uploadHeaderBtnStyle: React.CSSProperties = {
  backgroundColor: '#4f46e5',
  color: '#fff',
  border: 'none',
  padding: '8px 14px',
  borderRadius: '8px',
  fontSize: '12px',
  fontWeight: 700,
  cursor: 'pointer'
};

const toggleBalanceBtnStyle: React.CSSProperties = {
  backgroundColor: '#f1f5f9',
  color: '#334155',
  border: 'none',
  padding: '8px 12px',
  borderRadius: '8px',
  fontSize: '12px',
  fontWeight: 600,
  cursor: 'pointer'
};

const headerBannerStyle: React.CSSProperties = {
  height: '160px',
  width: '100%'
};

const profileInfoStyle: React.CSSProperties = {
  padding: '0 20px 20px 20px',
  position: 'relative',
  borderBottom: '1px solid #f1f5f9'
};

const avatarWrapperStyle: React.CSSProperties = {
  width: '90px',
  height: '90px',
  borderRadius: '50%',
  border: '4px solid #fff',
  overflow: 'hidden',
  marginTop: '-45px',
  backgroundColor: '#fff',
  boxShadow: '0 4px 10px rgba(0,0,0,0.1)'
};

const avatarImgStyle: React.CSSProperties = {
  width: '100%',
  height: '100%',
  objectFit: 'cover'
};

const nameTitleStyle: React.CSSProperties = {
  fontSize: '18px',
  fontWeight: 900,
  color: '#0f172a',
  margin: '8px 0 2px 0'
};

const handleTitleStyle: React.CSSProperties = {
  fontSize: '12px',
  color: '#64748b',
  fontWeight: 600,
  marginBottom: '15px'
};

const statsContainerStyle: React.CSSProperties = {
  display: 'flex',
  gap: '20px',
  fontSize: '12px',
  color: '#64748b',
  flexWrap: 'wrap'
};

const gridContainerStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
  gap: '15px',
  padding: '20px'
};

const postsGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))',
  gap: '15px'
};

const cardStyle: React.CSSProperties = {
  backgroundColor: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: '12px',
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column'
};

const cardHeaderStyle: React.CSSProperties = {
  padding: '12px 16px',
  backgroundColor: '#f8fafc',
  borderBottom: '1px solid #e2e8f0',
  fontSize: '11px',
  fontWeight: 800,
  color: '#475569',
  letterSpacing: '0.5px'
};

const cardBodyStyle: React.CSSProperties = {
  padding: '16px',
  display: 'flex',
  flexDirection: 'column',
  flex: 1
};

const iconBoxStyle: React.CSSProperties = {
  width: '36px',
  height: '36px',
  backgroundColor: '#f1f5f9',
  borderRadius: '8px',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontSize: '18px',
  flexShrink: 0
};

const cardFooterStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  fontSize: '11px',
  color: '#64748b',
  marginBottom: '12px'
};

const actionButtonStyle: React.CSSProperties = {
  width: '100%',
  backgroundColor: '#4f46e5',
  color: '#fff',
  border: 'none',
  padding: '10px',
  borderRadius: '8px',
  fontSize: '12px',
  fontWeight: 700,
  cursor: 'pointer'
};

const registerContainerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  minHeight: '100vh',
  width: '100%',
  backgroundColor: '#f8fafc',
  padding: '20px',
  boxSizing: 'border-box'
};

const registerCardStyle: React.CSSProperties = {
  backgroundColor: '#ffffff',
  padding: '24px',
  borderRadius: '16px',
  boxShadow: '0 10px 25px rgba(0,0,0,0.05)',
  border: '1px solid #e2e8f0'
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: '8px',
  border: '1px solid #cbd5e1',
  fontSize: '12px',
  outline: 'none',
  marginTop: '4px',
  boxSizing: 'border-box'
};

const langBtnStyle: React.CSSProperties = {
  padding: '4px 8px',
  borderRadius: '6px',
  border: 'none',
  cursor: 'pointer',
  fontSize: '11px'
};

const bottomNavBarStyle: React.CSSProperties = {
  height: '65px',
  width: '100%',
  backgroundColor: '#ffffff',
  borderTop: '1px solid #f1f5f9',
  display: 'flex',
  justifyContent: 'space-around',
  alignItems: 'center',
  position: 'fixed',
  bottom: 0,
  left: 0,
  zIndex: 90,
  boxShadow: '0 -4px 20px rgba(0, 0, 0, 0.05)'
};

const navItemStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  textDecoration: 'none',
  gap: '3px'
};

const centerNavItemStyle: React.CSSProperties = {
  width: '52px',
  height: '52px',
  backgroundColor: '#4f46e5',
  borderRadius: '50%',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxShadow: '0 4px 15px rgba(79, 70, 229, 0.4)',
  marginTop: '-8px'
};

const modalOverlayStyle: React.CSSProperties = {
  position: 'fixed',
  top: 0,
  left: 0,
  width: '100vw',
  height: '100vh',
  backgroundColor: 'rgba(0,0,0,0.5)',
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'center',
  zIndex: 100,
  padding: '10px',
  boxSizing: 'border-box'
};

const modalContentStyle: React.CSSProperties = {
  width: '100%',
  maxWidth: '750px',
  height: '500px',
  backgroundColor: '#ffffff',
  borderRadius: '16px',
  overflow: 'hidden',
  display: 'flex',
  flexDirection: 'column',
  boxSizing: 'border-box'
};

const modalBodyGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
  height: 'calc(100% - 60px)'
};
