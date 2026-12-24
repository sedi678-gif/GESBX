import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  updateDoc,
  deleteDoc,
  getDoc,
  getDocs,
  increment,
  runTransaction,
  setDoc,
  Unsubscribe,
} from 'firebase/firestore';
import { apiBaseUrl, db } from '@/firebase';
import { ensureFirebaseAuth, requireFirebaseAuth, compressImageSafe, withTimeout } from './firebaseAuth';
import { SocialPost, UserFeedItem, AppUserProfile, PostComment } from './socialTypes';
import { isDiscoverBoostActive, listenDiscoverBoostMap, type DiscoverBoost } from '@/app/lib/discoverBoost';
import { callSecureApi, getFirebaseInstallationId } from './secureFunctions';
import { getUserProfile } from './socialService';
import { sendPushNotification } from './pushNotifications';

const POST_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 40 * 1024 * 1024;
const MAX_MEDIA_CHUNKS = 64;
const POST_IMAGE_MAX_WIDTH = 960;
const POST_IMAGE_QUALITY = 0.66;
const MAX_INLINE_MEDIA_BYTES = 700 * 1024;
const IMAGE_POST_TIMEOUT_MS = 30_000;
const VIDEO_POST_TIMEOUT_MS = 300_000;

function calcAge(birthDate?: string): number | undefined {
  if (!birthDate) return undefined;
  const born = new Date(birthDate);
  if (Number.isNaN(born.getTime())) return undefined;
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  const m = now.getMonth() - born.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < born.getDate())) age--;
  return age;
}

function isExpired(raw: Record<string, unknown>, now = Date.now()): boolean {
  const expiresAt = Number(raw.expiresAt);
  return !Number.isFinite(expiresAt) || expiresAt <= now;
}

function scheduleExpiry(posts: SocialPost[], refresh: () => void) {
  const next = posts.reduce((min, post) => Math.min(min, post.expiresAt), Infinity);
  if (Number.isFinite(next)) return setTimeout(refresh, Math.max(0, Math.min(2147000000, next - Date.now())));
}

function mapPostDoc(
  id: string,
  raw: Record<string, unknown>,
  includePending = false,
): SocialPost | null {
  const moderationStatus = raw.moderationStatus;
  const ownerReviewStatus = includePending && (moderationStatus === 'pending' || moderationStatus === 'rejected');
  if (moderationStatus !== 'approved' && !ownerReviewStatus) return null;
  if (isExpired(raw)) {
    return null;
  }

  const createdAt = Number(raw.createdAt);
  if (!Number.isFinite(createdAt) || !raw.mediaUrl || !raw.userId) return null;

  return {
    id,
    userId: String(raw.userId),
    categoryId: String(raw.categoryId || raw.category || ""),
    mediaGroupId: typeof raw.mediaGroupId === 'string' && raw.mediaGroupId ? raw.mediaGroupId : undefined,
    moderationStatus: moderationStatus as SocialPost['moderationStatus'],
    userName: String(raw.userName || 'İstifadəçi'),
    userHandle: String(raw.userHandle || ''),
    userAvatar: String(raw.userAvatar || ''),
    userGender: raw.userGender ? String(raw.userGender) : undefined,
    userRegion: raw.userRegion ? String(raw.userRegion) : undefined,
    userAge: typeof raw.userAge === 'number' ? raw.userAge : undefined,
    title: String(raw.title || ''),
    mediaUrl: String(raw.mediaUrl),
    thumbnailUrl: typeof raw.thumbnailUrl === 'string' ? raw.thumbnailUrl : undefined,
    mediaType: raw.mediaType === 'video' ? 'video' : 'image',
    durationSeconds: Number.isFinite(Number(raw.durationSeconds)) ? Number(raw.durationSeconds) : undefined,
    likes: Number(raw.likes) || 0,
    views: Number(raw.views) || 0,
    commentsCount: Number(raw.commentsCount) || 0,
    giftCount: Number(raw.giftCount) || 0,
    createdAt,
    expiresAt: Number(raw.expiresAt),
  };
}

/** Fayl seçiləndə arxa planda çağır — paylaşım daha tez başlayır */
export async function preparePostMediaFile(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || /\.gif$/i.test(file.name)) return file;
  if (file.type === 'image/jpeg' && file.size <= MAX_INLINE_MEDIA_BYTES) return file;
  let blob = await compressImageSafe(file, POST_IMAGE_MAX_WIDTH, POST_IMAGE_QUALITY);
  if (blob.size > MAX_INLINE_MEDIA_BYTES) blob = await compressImageSafe(file, 640, 0.48);
  if (blob.size > MAX_INLINE_MEDIA_BYTES) throw new Error('Şəkil çox böyük qaldı. Daha kiçik şəkil seçin.');
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
  return new File([blob], `${baseName}.jpg`, {
    type: 'image/jpeg',
    lastModified: Date.now(),
  });
}

async function validatePostMediaDimensions(file: File, mediaType: 'video' | 'image'): Promise<void> {
  const minimum = mediaType === 'image' ? 480 : 360;
  const url = URL.createObjectURL(file);
  try {
    const dimensions = mediaType === 'image'
      ? await new Promise<{ width: number; height: number }>((resolve, reject) => {
          const image = new Image();
          image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
          image.onerror = () => reject(new Error('Şəkil oxunmadı. Başqa fayl seçin.'));
          image.src = url;
        })
      : await new Promise<{ width: number; height: number }>((resolve, reject) => {
          const video = document.createElement('video');
          video.preload = 'metadata';
          video.onloadedmetadata = () => resolve({ width: video.videoWidth, height: video.videoHeight });
          video.onerror = () => reject(new Error('Video oxunmadı. Başqa fayl seçin.'));
          video.src = url;
        });
    if (Math.min(dimensions.width, dimensions.height) < minimum) {
      throw new Error(mediaType === 'image' ? 'Şəkil ən azı 480 × 480 piksel olmalıdır.' : 'Video ən azı 360p olmalıdır.');
    }
  } finally {
    URL.revokeObjectURL(url);
  }
}


async function createVideoThumbnailDataUrl(file: File): Promise<string | undefined> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Thumbnail timeout')), 8000);
      const finish = () => { window.clearTimeout(timeout); resolve(); };
      video.onloadeddata = finish;
      video.onerror = () => { window.clearTimeout(timeout); reject(new Error('Video thumbnail unavailable')); };
      video.onloadedmetadata = () => {
        try { video.currentTime = Math.min(0.1, Math.max(0, video.duration / 20)); }
        catch { /* loadeddata fallback */ }
      };
      video.onseeked = finish;
    });
    const width = video.videoWidth || 320;
    const height = video.videoHeight || 320;
    const scale = Math.min(1, 320 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    if (!context) return undefined;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.48);
  } catch (error) {
    console.warn('Video thumbnail generation skipped:', error);
    return undefined;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

async function readVideoDurationSeconds(file: File): Promise<number> {
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.src = objectUrl;

  try {
    const duration = await new Promise<number>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('Videonun müddətini oxumaq mümkün olmadı.')), 10_000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timeout);
        resolve(video.duration);
      };
      video.onerror = () => {
        window.clearTimeout(timeout);
        reject(new Error('Video faylının məlumatı oxunmadı.'));
      };
    });

    if (!Number.isFinite(duration) || duration < 5 || duration > 3600) {
      throw new Error('Video 5 saniyə ilə 60 dəqiqə arasında olmalıdır.');
    }
    return Number(duration.toFixed(1));
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(objectUrl);
  }
}

async function uploadMedia(
  file: File,
  postId: string,
  mediaPath: string,
  onProgress?: (message: string) => void
): Promise<{ url: string; path: string }> {
  if (file.type.startsWith('video/') && file.size > MAX_VIDEO_BYTES) {
    throw new Error('Video faylı 40 MB-dan böyükdür.');
  }
  if (file.type.startsWith('image/') && file.size > MAX_IMAGE_BYTES) {
    throw new Error('Şəkil çox böyükdür (maks. 8 MB).');
  }
  const contentType = file.type || (file.name.endsWith('.jpg') ? 'image/jpeg' : 'video/mp4');
  const firebaseUser = await requireFirebaseAuth();
  const installationId = await getFirebaseInstallationId();
  onProgress?.('Media R2 serverinə yüklənir...');
  const signResponse = await fetch(`${apiBaseUrl}/api/post-media?postId=${encodeURIComponent(postId)}&contentType=${encodeURIComponent(contentType)}&size=${file.size}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await firebaseUser.getIdToken()}`,
      'X-Firebase-Installation-Id': installationId,
    },
    cache: 'no-store',
  });
  const signed = await signResponse.json().catch(() => ({}));
  if (!signResponse.ok || typeof signed.uploadUrl !== 'string') {
    const errors: Record<string, string> = {
      R2_CONFIGURATION_MISSING: 'R2 server ayarları tamamlanmayıb.',
      POST_OWNER_FORBIDDEN: 'Bu paylaşım bu profilə aid deyil. Yenidən daxil olun.',
    };
    throw new Error(errors[String(signed.error || '')] || 'Media yükləmə bağlantısı yaradılmadı.');
  }
  const uploadResponse = await fetch(signed.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: file,
  });
  if (!uploadResponse.ok) {
    throw new Error(`R2_UPLOAD_FAILED_${uploadResponse.status}`);
  }
  onProgress?.('Media yükləndi.');
  return { url: `${apiBaseUrl}/api/post-media?postId=${encodeURIComponent(postId)}`, path: mediaPath };
}

async function publishOwnedPost(postId: string, userId: string, thumbnailUrl?: string): Promise<void> {
  const firebaseUser = await requireFirebaseAuth();
  const installationId = await getFirebaseInstallationId();
  const operationId = `publish_${postId}`;
  const response = await fetch(`${apiBaseUrl}/api/admin-moderate-post`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await firebaseUser.getIdToken()}`,
      'Content-Type': 'application/json',
      'X-Firebase-Installation-Id': installationId,
      'Idempotency-Key': operationId,
    },
    body: JSON.stringify({
      action: 'publish',
      postId,
      userId,
      ...(thumbnailUrl ? { thumbnailUrl } : {}),
    }),
    cache: 'no-store',
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errors: Record<string, string> = {
      POST_OWNER_FORBIDDEN: 'Bu paylaşım bu profilə aid deyil. Yenidən daxil olun.',
      POST_NOT_FOUND: 'Paylaşım tapılmadı.',
      MEDIA_INCOMPLETE: 'Şəkil və ya video tam yüklənməyib. Yenidən paylaşın.',
      MEDIA_INVALID: 'Media faylının formatı dəstəklənmir.',
      MEDIA_TOO_LARGE: 'Media faylı icazə verilən ölçüdən böyükdür.',
      RATE_LIMITED: 'Çox tez-tez paylaşım edirsiniz. Bir az gözləyin.',
    };
    throw new Error(errors[String(result.error || '')] || 'Paylaşım serverdə yayımlanmadı. İnterneti yoxlayıb yenidən cəhd edin.');
  }
}

async function createPostInternal(
  user: AppUserProfile,
  title: string,
  file: File,
  mediaType: 'video' | 'image',
  onProgress?: (message: string) => void,
  mediaGroupId?: string,
): Promise<string> {
  if (!user.id?.trim()) {
    throw new Error('Profil tapılmadı. Əvvəlcə qeydiyyatdan keçin.');
  }

  onProgress?.(mediaType === 'image' ? 'Şəkil hazırlanır...' : 'Video məlumatları oxunur...');
  const uploadFile = mediaType === 'image' ? await preparePostMediaFile(file) : file;
  await validatePostMediaDimensions(uploadFile, mediaType);
  const durationSeconds = mediaType === 'video' ? await readVideoDurationSeconds(uploadFile) : undefined;
  const thumbnailUrl = mediaType === 'video' ? await createVideoThumbnailDataUrl(uploadFile) : undefined;
  onProgress?.('Hesab təsdiqlənir...');
  const firebaseUser = await ensureFirebaseAuth();
  if (!firebaseUser) {
    throw new Error('Firebase bağlantısı qurulmadı. Səhifəni yeniləyib təkrar yoxlayın.');
  }
  const postRef = doc(collection(db, 'posts'));
  const ext = mediaType === 'video' ? 'mp4' : 'jpg';
  const mediaPath = `posts/${user.id}/${postRef.id}/${postRef.id}.${ext}`;
  const now = Date.now();
  const fullName = [user.name, user.surname].filter(Boolean).join(' ').trim();

  const mediaUrl = `${apiBaseUrl}/api/post-media?postId=${encodeURIComponent(postRef.id)}`;
  const postData = {
    userId: user.id,
    userName: fullName || user.name || 'İstifadəçi',
    userHandle: user.handle || '',
    userAvatar: user.avatar || '',
    userGender: user.gender || '',
    userRegion: user.region || '',
    ...(calcAge(user.birthDate) !== undefined ? { userAge: calcAge(user.birthDate) } : {}),
    title: title.trim().slice(0, 500),
    mediaUrl,
    mediaPath,
    mediaStorage: 'r2',
    mediaType,
    ...(mediaGroupId ? { mediaGroupId } : {}),
    moderationStatus: 'pending',
    ...(durationSeconds ? { durationSeconds } : {}),
    likes: 0,
    views: 0,
    commentsCount: 0,
    giftCount: 0,
    createdAt: now,
    expiresAt: now + POST_TTL_MS,
  };

  await setDoc(postRef, postData);
  try {
    onProgress?.('Media yüklənir...');
    const uploadedMedia = await uploadMedia(uploadFile, postRef.id, mediaPath, onProgress);
    if (uploadedMedia.url !== mediaUrl) await updateDoc(postRef, { mediaUrl: uploadedMedia.url });
    onProgress?.('Paylaşım yayımlanır...');
    await publishOwnedPost(postRef.id, user.id, thumbnailUrl);
  } catch (error) {
    // R2 object cleanup is handled separately; do not write media chunks to Firestore.
    await deleteDoc(postRef).catch((cleanupError) => console.warn('Yarımçıq paylaşım qeydi silinmədi:', cleanupError));
    throw error;
  }

  return postRef.id;
}

export async function createPost(
  user: AppUserProfile,
  title: string,
  file: File,
  mediaType: 'video' | 'image',
  onProgress?: (message: string) => void
): Promise<string> {
  return withTimeout(
    createPostInternal(user, title, file, mediaType, onProgress),
    mediaType === 'image' ? IMAGE_POST_TIMEOUT_MS : VIDEO_POST_TIMEOUT_MS,
    'Paylaşım vaxtı bitdi. İnternet bağlantısını yoxlayın və yenidən cəhd edin.'
  );
}

export async function createPostAlbum(
  user: AppUserProfile,
  title: string,
  files: File[],
  onProgress?: (message: string) => void,
): Promise<string[]> {
  if (!files.length || files.length > 10) throw new Error('Bir paylaşımda 1–10 şəkil seçə bilərsiniz.');
  if (files.some((file) => !file.type.startsWith('image/'))) throw new Error('Bir albomda yalnız şəkillər paylaşmaq olar.');
  const mediaGroupId = doc(collection(db, 'posts')).id;
  const createdIds: string[] = [];
  try {
    for (let index = 0; index < files.length; index += 1) {
      onProgress?.(`${index + 1}/${files.length} şəkil yüklənir...`);
      const id = await createPostInternal(user, title, files[index], 'image', onProgress, mediaGroupId);
      createdIds.push(id);
    }
    return createdIds;
  } catch (error) {
    console.error('Albomu tamamlamaq mümkün olmadı. Uğurlu yüklənən şəkillər saxlanılır:', createdIds);
    throw error;
  }
}

export function postsToFeed(posts: SocialPost[]): UserFeedItem[] {
  const byPostGroup = new Map<string, UserFeedItem>();

  for (const post of posts) {
    // Legacy posts have no group ID, so each remains its own one-photo post.
    const groupKey = post.mediaGroupId || post.id;
    const existing = byPostGroup.get(groupKey);
    const media = {
      id: post.id,
      mediaUrl: post.mediaUrl,
      thumbnailUrl: post.thumbnailUrl,
      mediaType: post.mediaType,
      title: post.title,
      createdAt: post.createdAt,
      views: post.views,
      categoryId: post.categoryId,
      likes: post.likes,
      commentsCount: post.commentsCount,
    };

    if (existing) {
      existing.mediaList.push(media);
      existing.likes += post.likes;
      existing.commentsCount += post.commentsCount;
      existing.giftCount += post.giftCount;
    } else {
      byPostGroup.set(groupKey, {
        userId: post.userId,
        userName: post.userName,
        userHandle: post.userHandle,
        userAvatar: post.userAvatar,
        userAge: post.userAge,
        userGender: post.userGender,
        userRegion: post.userRegion,
        mediaList: [media],
        likes: post.likes,
        commentsCount: post.commentsCount,
        giftCount: post.giftCount,
      });
    }
  }

  return Array.from(byPostGroup.values())
    .map((item) => ({
      ...item,
      mediaList: item.mediaList.sort((a, b) => a.createdAt - b.createdAt),
    }))
    .sort((a, b) => (b.mediaList[0]?.createdAt ?? 0) - (a.mediaList[0]?.createdAt ?? 0));
}

export function rankExploreFeed(
  items: UserFeedItem[], boosts: Map<string, DiscoverBoost>, now = Date.now()
): UserFeedItem[] {
  return items.map(item => {
    const until = Math.max(0, ...[...boosts.values()].filter(boost =>
      boost.userId === item.userId && boost.until > now && item.mediaList.some(media =>
        media.mediaType === 'video' && (!boost.postId || boost.postId === media.id))).map(boost => boost.until));
    return { ...item, boostedUntil: until };
  }).sort((a,b) => Number(Boolean(b.boostedUntil)) - Number(Boolean(a.boostedUntil)) ||
    (b.mediaList[0]?.createdAt ?? 0) - (a.mediaList[0]?.createdAt ?? 0));
}

export function listenExploreFeed(
  callback: (feed: UserFeedItem[]) => void, blockedUserIds: string[] = [],
  onError?: (message: string) => void
): Unsubscribe {
  const approved = where('moderationStatus', '==', 'approved');
  const q = query(collection(db, 'posts'), approved, orderBy('createdAt', 'desc'), limit(36));
  const popular = new Map<string, SocialPost>();
  const watchers = new Map<string, Unsubscribe>();
  let active = true;
  const abort = new AbortController();
  let ordinary: SocialPost[] = [];
  let featured: UserFeedItem[] = [];
  let ready = false;
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  let featuredReady = false;
  const emit = () => {
    if (!ready || !featuredReady) return;
    clearTimeout(expiryTimer);
    ordinary = ordinary.filter(post => post.expiresAt > Date.now());
    const combined = new Map(ordinary.map(post => [post.id, post]));
    for (const [id, post] of popular) {
      if (post.expiresAt > Date.now() && !combined.has(id)) combined.set(id, post);
    }
    const pool = [...combined.values()];
    expiryTimer = scheduleExpiry(pool, emit);
    // Paid videos are merged independently of the organic candidate pool.
    const ids = new Set(featured.flatMap(item => item.mediaList.map(media => media.id)));
    callback([...featured, ...postsToFeed(pool.filter(post => !ids.has(post.id) && post.expiresAt > Date.now()))]);
  };
  let popularIds: string[] = [];
  const syncPopular = () => {
    if (!active || !ready) return;
    const wanted = new Set(popularIds.filter(id => !ordinary.some(post => post.id === id)));
    for (const [id, stop] of watchers) {
      if (!wanted.has(id)) { stop(); watchers.delete(id); popular.delete(id); }
    }
    for (const id of wanted) {
      if (watchers.has(id)) continue;
      watchers.set(id, onSnapshot(doc(db, 'posts', id), snap => {
        if (!active || !watchers.has(id)) return;
        const post = snap.exists() ? mapPostDoc(id, snap.data()) : null;
        if (post && !blockedUserIds.includes(post.userId)) popular.set(id, post);
        else popular.delete(id);
        emit();
      }, () => { popular.delete(id); if (active) emit(); }));
    }
  };
  void fetch(apiBaseUrl + '/api/explore-popular', { signal: abort.signal })
    .then(response => response.ok ? response.json() : null)
    .then(data => {
      if (!active || !Array.isArray(data?.ids)) return;
      popularIds = data.ids.filter((id: unknown) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,150}$/.test(id)).slice(0,16);
      syncPopular();
    }).catch(() => { /* The ordinary feed stays available offline. */ });
  const subscribe = (ordered: boolean): Unsubscribe => onSnapshot(
    ordered ? q : query(collection(db, 'posts'), approved, limit(36)), snap => {
      ordinary = snap.docs.flatMap(d => {
        const p = mapPostDoc(d.id, d.data());
        return p && !blockedUserIds.includes(p.userId) ? [p] : [];
      });
      ready = true;
      syncPopular();
      emit();
    }, error => {
      if (!active) return;
      if (ordered && error.code === 'failed-precondition') {
        unsubscribePosts = subscribe(false);
        return;
      }
      console.error('Kəşf et feed xətası:', error);
      ready = true; ordinary = []; emit();
      onError?.('Paylaşımlar yüklənmədi. İnternet bağlantısını yoxlayın.');
    });
  let unsubscribePosts = subscribe(true);
  const unsubscribeBoosts = listenFeaturedExploreFeed(next => { featured = next; featuredReady = true; emit(); }, blockedUserIds, message => { featuredReady = true; emit(); onError?.(message); });
  return () => {
    active = false;
    abort.abort();
    watchers.forEach(stop => stop());
    clearTimeout(expiryTimer);
    unsubscribePosts();
    unsubscribeBoosts();
  };
}

/** Active selected videos only. Legacy purchases without a target are honored
 *  until expiry; new purchases never promote all of a user's posts. */
export function listenFeaturedExploreFeed(
  callback: (feed: UserFeedItem[]) => void, blockedUserIds: string[] = [],
  onError?: (message: string) => void
): Unsubscribe {
  let boosts = new Map<string, DiscoverBoost>();
  let active = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const watchers = new Map<string, { key: string; unsubscribe: Unsubscribe }>();
  const posts = new Map<string, SocialPost[]>();
  const pending = new Set<string>();
  let hasEmitted = false;
  const blocked = new Set(blockedUserIds);
  function emit() {
    if (!active) return;
    if (timer) { clearTimeout(timer); timer = null; }
    const now = Date.now();
    const live = new Map([...boosts].filter(([id, boost]) => !blocked.has(boost.userId) && boost.until > now));
    const videos = [...new Map([...posts.values()].flat().map(post => [post.id, post])).values()].filter(post =>
      post.mediaType === 'video' && post.expiresAt > now &&
      [...live.values()].some(boost => boost.userId === post.userId && (!boost.postId || boost.postId === post.id)));
    if (hasEmitted || videos.length || !pending.size) { hasEmitted = true; callback(rankExploreFeed(postsToFeed(videos), live, now).filter(item => item.boostedUntil)); }
    const expiries = [...live.values()].map(boost => boost.until).concat(videos.map(post => post.expiresAt));
    const next = Math.min(...expiries);
    if (Number.isFinite(next)) timer = setTimeout(sync, Math.min(2_147_000_000, Math.max(50, next - now + 30)));
  }
  function sync() {
    if (!active) return;
    const now = Date.now();
    for (const [id, watch] of watchers) {
      const boost = boosts.get(id);
      if (boost && boost.until > now && !blocked.has(boost.userId) && watch.key === (boost.postId || 'legacy')) continue;
      watch.unsubscribe(); watchers.delete(id); posts.delete(id); pending.delete(id);
    }
    for (const [id, boost] of boosts) {
      if (boost.until <= now || blocked.has(boost.userId) || watchers.has(id)) continue;
      const key = boost.postId || 'legacy';
      pending.add(id);
      const receive = (rows: SocialPost[]) => {
        if (!active || watchers.get(id)?.key !== key) return;
        pending.delete(id); posts.set(id, rows.filter(post => post.userId === boost.userId)); emit();
      };
      const fail = (error: Error) => {
        if (!active || watchers.get(id)?.key !== key) return;
        console.warn('[Explore Boost] video unavailable', error);
        onError?.('Önə çıxan video yüklənmədi. Yenidən yoxlayın.');
        receive([]);
      };
      const unsubscribe = boost.postId
        ? onSnapshot(doc(db, 'posts', boost.postId), snap => {
          const post = snap.exists() && !isExpired(snap.data()) ? mapPostDoc(snap.id, snap.data()) : null;
          receive(post ? [post] : []);
        }, fail)
        : onSnapshot(query(collection(db, 'posts'), where('userId', '==', boost.userId), where('moderationStatus', '==', 'approved'), where('mediaType', '==', 'video'), limit(12)), snap => {
          receive(snap.docs.flatMap(d => { const post = mapPostDoc(d.id, d.data()); return post ? [post] : []; }));
        }, fail);
      watchers.set(id, {key, unsubscribe});
    }
    emit();
  }
  const unsubscribe = listenDiscoverBoostMap(next => { boosts = next; sync(); }, () => onError?.('Boost məlumatları yüklənmədi.'));
  return () => {
    active = false; unsubscribe();
    if (timer) clearTimeout(timer);
    watchers.forEach(watcher => watcher.unsubscribe());
    watchers.clear(); posts.clear(); pending.clear();
  };
}

export function listenUserPosts(
  userId: string,
  callback: (posts: SocialPost[]) => void,
  onError?: (message: string) => void,
  options: { includePending?: boolean } = {},
): Unsubscribe {
  const includePending = options.includePending === true;
  // Pending records are only requested by the authenticated owner's profile.
  // Firestore Rules enforce ownership; public profile callers stay approved-only.
  const q = includePending
    ? query(collection(db, 'posts'), where('userId', '==', userId))
    : query(collection(db, 'posts'), where('userId', '==', userId), where('moderationStatus', '==', 'approved'));

  let active = true;
  let latestPosts: SocialPost[] = [];
  const pendingMediaUrls = new Map<string, string>();
  const pendingMediaLoads = new Set<string>();

  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  const publish = () => {
    clearTimeout(expiryTimer);
    latestPosts = latestPosts.filter(post => post.expiresAt > Date.now());
    expiryTimer = scheduleExpiry(latestPosts, publish);
    callback(latestPosts
      .map((post) => post.moderationStatus !== 'approved'
        ? { ...post, mediaUrl: pendingMediaUrls.get(post.id) || '' }
        : post)
      .sort((a, b) => b.createdAt - a.createdAt));
  };

  const loadPendingMedia = async (postId: string): Promise<string> => {
    const postSnap = await getDoc(doc(db, 'posts', postId));
    const post = postSnap.data();
    if (!postSnap.exists() || post?.userId !== userId
      || !['pending', 'rejected'].includes(String(post?.moderationStatus || ''))) {
      throw new Error('Pending post is no longer available to its owner.');
    }

    const chunksSnap = await getDocs(collection(db, 'posts', postId, 'media'));
    const chunks = chunksSnap.docs
      .map((chunkDoc) => chunkDoc.data())
      .sort((a, b) => Number(a.index) - Number(b.index));
    const first = chunks[0];
    const contentType = String(first?.contentType || '');
    const chunkCount = Number(first?.chunkCount);
    const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']);
    if (!chunks.length || chunks.length > MAX_MEDIA_CHUNKS || chunks.length !== chunkCount || !allowedTypes.has(contentType)) {
      throw new Error('Pending post media is incomplete.');
    }

    const parts = chunks.map((chunk, index) => {
      if (Number(chunk.index) !== index || Number(chunk.chunkCount) !== chunkCount
        || chunk.contentType !== contentType || chunk.ownerId !== userId || typeof chunk.data !== 'string') {
        throw new Error('Pending post media is invalid.');
      }
      const binary = atob(chunk.data);
      const bytes = new Uint8Array(binary.length);
      for (let offset = 0; offset < binary.length; offset += 1) bytes[offset] = binary.charCodeAt(offset);
      return bytes;
    });

    return URL.createObjectURL(new Blob(parts, { type: contentType }));
  };

  const unsubscribe = onSnapshot(
    q,
    (snap) => {
      const posts: SocialPost[] = [];
      snap.forEach((d) => {
        const mapped = mapPostDoc(d.id, d.data() as Record<string, unknown>, includePending);
        if (mapped) posts.push(mapped);
      });
      latestPosts = posts;
      const ownerReviewIds = new Set(posts
        .filter((post) => post.moderationStatus === 'pending' || post.moderationStatus === 'rejected')
        .map((post) => post.id));
      pendingMediaUrls.forEach((url, postId) => {
        if (!ownerReviewIds.has(postId)) {
          URL.revokeObjectURL(url);
          pendingMediaUrls.delete(postId);
        }
      });
      publish();

      if (!includePending) return;
      posts.forEach((post) => {
        if ((post.moderationStatus !== 'pending' && post.moderationStatus !== 'rejected')
          || pendingMediaUrls.has(post.id) || pendingMediaLoads.has(post.id)) return;
        pendingMediaLoads.add(post.id);
        void loadPendingMedia(post.id)
          .then((url) => {
            if (!active || !latestPosts.some((current) => current.id === post.id
              && (current.moderationStatus === 'pending' || current.moderationStatus === 'rejected'))) {
              URL.revokeObjectURL(url);
              return;
            }
            pendingMediaUrls.set(post.id, url);
            publish();
          })
          .catch((error) => console.warn(`Pending post preview could not be loaded (${post.id}):`, error))
          .finally(() => pendingMediaLoads.delete(post.id));
      });
    },
    (err) => {
      console.error('Profil paylaşımları xətası:', err);
      const code = typeof (err as { code?: unknown })?.code === 'string'
        ? (err as { code: string }).code
        : '';
      onError?.(code === 'permission-denied'
        ? 'Firestore oxuma icazəsini rədd etdi (permission-denied). gesbx-c4312 qaydalarında profil sahibinin öz gözləyən paylaşımlarını oxumasına icazə olmalıdır.'
        : code
          ? `Paylaşımlar yüklənmədi (${code}).`
          : 'Paylaşımlar yüklənmədi. İnternet bağlantısını yoxlayıb yenidən cəhd edin.');
      latestPosts = [];
      publish();
    }
  );

  return () => {
    active = false;
    clearTimeout(expiryTimer);
    unsubscribe();
    pendingMediaUrls.forEach((url) => URL.revokeObjectURL(url));
    pendingMediaUrls.clear();
  };
}

export function likesReceivedStorageKey(userId: string): string {
  return `profile_likes_received_${userId}`;
}

export function readCachedLikesReceived(userId: string): number {
  if (typeof window === 'undefined' || !userId) return 0;
  try {
    const n = Number(localStorage.getItem(likesReceivedStorageKey(userId)));
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

export function writeCachedLikesReceived(userId: string, likes: number): void {
  if (typeof window === 'undefined' || !userId) return;
  const n = Math.max(0, Math.floor(Number(likes) || 0));
  try {
    localStorage.setItem(likesReceivedStorageKey(userId), String(n));
  } catch {
    /* ignore */
  }
}

export async function reconcileUserLikesReceived(userId: string): Promise<number> {
  if (!userId) return 0;
  const firebaseUser = await ensureFirebaseAuth();
  if (!firebaseUser || firebaseUser.isAnonymous) return 0;
  const response = await fetch(`${apiBaseUrl}/api/social-likes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${await firebaseUser.getIdToken()}`,
    },
    body: JSON.stringify({ kind: 'likes-recount', userId }),
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(String(payload.error || 'Bəyənmə sayı bərpa edilmədi.'));
  return Math.max(0, Math.floor(Number(payload.likesReceived) || 0));
}

export function listenUserLikesReceived(
  userId: string,
  callback: (likes: number) => void
): Unsubscribe {
  if (!userId) {
    callback(0);
    return () => {};
  }

  return onSnapshot(
    doc(db, 'users', userId),
    (snap) => {
      const likes = Number(snap.data()?.likesReceived) || 0;
      callback(likes > 0 ? Math.floor(likes) : 0);
    },
    () => callback(readCachedLikesReceived(userId))
  );
}

export function listenUserViewsReceived(
  userId: string,
  callback: (views: number) => void
): Unsubscribe {
  if (!userId) {
    callback(0);
    return () => {};
  }

  return onSnapshot(
    doc(db, 'users', userId),
    (snap) => {
      const views = Number(snap.data()?.viewsReceived) || 0;
      callback(views > 0 ? Math.floor(views) : 0);
    },
    () => callback(readCachedViewsReceived(userId))
  );
}

export function viewsReceivedStorageKey(userId: string): string {
  return `profile_views_received_${userId}`;
}

export function readCachedViewsReceived(userId: string): number {
  if (typeof window === 'undefined' || !userId) return 0;
  try {
    const views = Number(localStorage.getItem(viewsReceivedStorageKey(userId)));
    return Number.isFinite(views) && views > 0 ? Math.floor(views) : 0;
  } catch {
    return 0;
  }
}

export function writeCachedViewsReceived(userId: string, views: number): void {
  if (typeof window === 'undefined' || !userId) return;
  const count = Math.max(0, Math.floor(Number(views) || 0));
  try {
    localStorage.setItem(viewsReceivedStorageKey(userId), String(count));
  } catch {
    /* ignore */
  }
}

/** Post baxışını gündə bir dəfə qeyd edir; ümumi profil sayğacı post silinsə də qalır. */
export async function recordPostView(
  postId: string,
  viewerId: string,
  ownerId?: string,
  rewardEligible = true,
): Promise<boolean> {
  if (!postId || !viewerId || viewerId === ownerId) return false;

  const authUser = await ensureFirebaseAuth();
  if (!authUser) return false;

  // XP, daily caps, post counters and deduplication are enforced by the Vercel server.
  const result = await callSecureApi<
    { userId: string; postId: string; ownerId?: string; rewardEligible: boolean },
    { recorded: boolean }
  >('/api/xp?action=recordPostView', 'recordPostView', {
    userId: viewerId,
    postId,
    ...(ownerId ? { ownerId } : {}),
    rewardEligible,
  });
  return result.recorded === true;
}

async function sendSocialLikeRequest(
  kind: 'post' | 'comment',
  targetId: string,
  userId: string,
): Promise<{ liked: boolean; likes?: number; count?: number; alreadyLiked?: boolean; ownerId?: string; notificationEventId?: string }> {
  const firebaseUser = await ensureFirebaseAuth();
  if (!firebaseUser || firebaseUser.isAnonymous) {
    throw new Error('Bəyənmək üçün qeydiyyatdan keçmiş hesaba daxil olun.');
  }
  const token = await firebaseUser.getIdToken();
  const response = await fetch(`${apiBaseUrl}/api/social-likes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ kind, targetId, userId }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const messages: Record<string, string> = {
      PROFILE_ACCOUNT_MISMATCH: 'Profil bu hesaba bağlı deyil. Hesabdan çıxıb yenidən daxil olun.',
      POST_NOT_FOUND: 'Paylaşım tapılmadı.',
      COMMENT_NOT_FOUND: 'Şərh tapılmadı.',
      REGISTERED_ACCOUNT_REQUIRED: 'Bəyənmək üçün qeydiyyatdan keçmiş hesaba daxil olun.',
    };
    throw new Error(messages[payload.error] || 'Bəyənmə qeydə alınmadı. Bir az sonra yenidən yoxlayın.');
  }
  return payload;
}

export async function toggleLikePost(
  postId: string,
  userId: string
): Promise<{ liked: boolean; likes: number; alreadyLiked: boolean; ownerId?: string }> {
  if (!postId || !userId) throw new Error('Bəyənmək üçün profil tələb olunur.');
  const result = await sendSocialLikeRequest('post', postId, userId);
  if (result.liked && !result.alreadyLiked && result.ownerId) {
    void sendPushNotification({
      senderId: userId,
      targetProfileId: result.ownerId,
      type: 'like',
      targetId: postId,
      postId,
      // Eyni event ID serverdə əvvəlcədən yazılmış inbox bildirişinə bağlanır.
      eventId: result.notificationEventId || `post_like_${postId}_${userId}_${Date.now()}`,
    }).catch((error) => console.warn('[Push] post-like notification failed:', error));
  }
  return {
    liked: Boolean(result.liked),
    likes: Number(result.likes) || 0,
    alreadyLiked: Boolean(result.alreadyLiked),
    ownerId: result.ownerId,
  };
}

export function listenUserLikedPostIds(
  userId: string,
  callback: (postIds: Set<string>) => void
): Unsubscribe {
  if (!userId) {
    callback(new Set());
    return () => {};
  }

  const q = query(collection(db, 'post_likes'), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snap) => {
      const ids = new Set<string>();
      snap.forEach((d) => {
        const postId = d.data().postId as string;
        if (postId) ids.add(postId);
      });
      callback(ids);
    },
    () => callback(new Set())
  );
}

/** @deprecated use toggleLikePost */
export async function likePost(postId: string, userId?: string): Promise<void> {
  if (!userId) return;
  await toggleLikePost(postId, userId);
}

export function getPostRemainingHours(expiresAt: number): number {
  return Math.max(0, Math.ceil((expiresAt - Date.now()) / (60 * 60 * 1000)));
}

function mapCommentDoc(id: string, raw: Record<string, unknown>): PostComment | null {
  const createdAt = Number(raw.createdAt);
  if (!raw.postId || !raw.userId || !raw.text || !Number.isFinite(createdAt)) return null;
  return {
    id,
    postId: String(raw.postId),
    userId: String(raw.userId),
    userName: String(raw.userName || 'İstifadəçi'),
    userAvatar: (raw.userAvatar || raw.avatar || raw.photoURL || raw.photoUrl) ? String(raw.userAvatar || raw.avatar || raw.photoURL || raw.photoUrl) : undefined,
    text: String(raw.text),
    createdAt,
    parentCommentId: raw.parentCommentId ? String(raw.parentCommentId) : undefined,
    authorSelected: raw.authorSelected === true,
  };
}

export function listenPostCommentCount(
  postId: string,
  callback: (count: number) => void
): Unsubscribe {
  if (!postId) {
    callback(0);
    return () => {};
  }

  const q = query(collection(db, 'post_comments'), where('postId', '==', postId));
  return onSnapshot(
    q,
    (snap) => callback(snap.size),
    (err) => {
      console.error('Post şərh sayı xətası:', err);
      callback(0);
    }
  );
}

const commentAvatarCache = new Map<string, Promise<string | undefined>>();

async function resolveCommentAvatar(userId: string): Promise<string | undefined> {
  if (!userId) return undefined;
  let cached = commentAvatarCache.get(userId);
  if (!cached) {
    cached = (async () => {
      // Resolve from the current GESBX public profile first. getUserProfile
      // checks both users/{id} and legacy players/{id}, then the server fallback.
      try {
        const profile = await getUserProfile(userId);
        if (profile?.avatar) return profile.avatar;
      } catch (error) {
        console.warn('[postsService] public profile avatar lookup failed:', userId, error);
      }
      return undefined;
    })();
    commentAvatarCache.set(userId, cached);
  }
  const resolved = await cached;
  if (!resolved) commentAvatarCache.delete(userId);
  return resolved;
}

export function listenPostComments(
  postId: string,
  callback: (comments: PostComment[]) => void,
  onError?: (message: string) => void
): Unsubscribe {
  if (!postId) {
    callback([]);
    return () => {};
  }

  let active = true;
  let latestComments: PostComment[] = [];
  let avatarResolveVersion = 0;
  const q = query(collection(db, 'post_comments'), where('postId', '==', postId));

  const unsubscribe = onSnapshot(
    q,
    (snap) => {
      const comments: PostComment[] = [];
      snap.forEach((d) => {
        const mapped = mapCommentDoc(d.id, d.data() as Record<string, unknown>);
        if (mapped) comments.push(mapped);
      });
      comments.sort((a, b) => a.createdAt - b.createdAt);
      latestComments = comments;
      const version = ++avatarResolveVersion;

      // Show comment text immediately; hydrate every author's current GESBX
      // profile photo in the background without requiring the sheet to reopen.
      callback(comments);
      const commenterIds = Array.from(new Set(comments.map((comment) => comment.userId)));
      if (commenterIds.length) {
        void Promise.all(commenterIds.map(async (userId) => [userId, await resolveCommentAvatar(userId)] as const))
          .then((avatars) => {
            if (!active || version !== avatarResolveVersion) return;
            const avatarByUserId = new Map(avatars);
            callback(latestComments.map((comment) => ({
              ...comment,
              userAvatar: avatarByUserId.get(comment.userId) || comment.userAvatar,
            })));
          });
      }
    },
    (err) => {
      console.error('Post şərhləri xətası:', err);
      onError?.('Şərhlər yüklənmədi.');
      callback([]);
    }
  );

  return () => {
    active = false;
    unsubscribe();
  };
}

export async function addPostComment(
  postId: string,
  user: { id: string; name: string; avatar?: string },
  text: string,
  parentCommentId?: string
): Promise<void> {
  const trimmed = text.trim();
  if (!postId || !user.id || !trimmed) throw new Error('Şərh yazmaq üçün məlumat çatışmır.');
  if (trimmed.length > 500) throw new Error('Şərh 500 simvoldan uzun ola bilməz.');

  const firebaseUser = await ensureFirebaseAuth();
  if (!firebaseUser || firebaseUser.isAnonymous) {
    throw new Error('Şərh yazmaq üçün qeydiyyatdan keçmiş hesaba daxil olun.');
  }
  const token = await firebaseUser.getIdToken();
  const response = await fetch(`${apiBaseUrl}/api/social-likes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      kind: 'comment-create',
      userId: user.id,
      postId,
      text: trimmed,
      userName: user.name || 'İstifadəçi',
      userAvatar: user.avatar || '',
      ...(parentCommentId ? { parentCommentId } : {}),
    }),
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const errors: Record<string, string> = {
      PROFILE_ACCOUNT_MISMATCH: 'Profil bu hesaba bağlı deyil. Yenidən daxil olun.',
      POST_NOT_FOUND: 'Bu paylaşım artıq mövcud deyil.',
      PARENT_COMMENT_NOT_FOUND: 'Cavab verilən rəy tapılmadı.',
      REGISTERED_ACCOUNT_REQUIRED: 'Şərh yazmaq üçün qeydiyyatdan keçin.',
    };
    throw new Error(errors[String(payload.error || '')] || 'Şərh göndərilmədi. Bir az sonra yenidən yoxlayın.');
  }

  const notificationTarget = String(payload.targetProfileId || '');
  if (notificationTarget && notificationTarget !== user.id) {
    void sendPushNotification({
      senderId: user.id,
      targetProfileId: notificationTarget,
      type: 'comment',
      targetId: String(payload.commentId || ''),
      postId,
      eventId: `comment_${String(payload.commentId || '')}_${user.id}`,
      body: `${user.name || 'İstifadəçi'} paylaşımına rəy yazdı.`,
    }).catch((error) => console.warn('[Push] comment notification failed:', error));
  }
}

export async function togglePostCommentLike(comment: PostComment, userId: string): Promise<{ liked: boolean; count: number }> {
  if (!comment.id || !comment.postId || !userId) {
    throw new Error('Şərhi bəyənmək üçün hesaba daxil olun.');
  }

  // Şərh bəyənməsini Vercel Admin API üzərindən et; brauzerdən Firestore
  // yazması istifadəçinin Firestore qaydalarına ilişməsin.
  const result = await sendSocialLikeRequest('comment', comment.id, userId);
  const liked = Boolean(result.liked);
  if (liked && comment.userId !== userId) {
    void sendPushNotification({
      senderId: userId,
      targetProfileId: comment.userId,
      type: 'comment_like',
      targetId: comment.id,
      postId: comment.postId,
      eventId: `comment_like_${comment.id}_${userId}_${Date.now()}`,
    }).catch((error) => console.warn('[Push] comment-like notification failed:', error));
  }
  return { liked, count: Math.max(0, Math.floor(Number(result.count) || 0)) };
}

export function listenPostCommentLikes(postId: string, userId: string, callback: (likes: Record<string, { count: number; liked: boolean }>) => void): Unsubscribe {
  if (!postId) { callback({}); return () => {}; }

  let active = true;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let loading = false;

  const load = async () => {
    if (!active || loading) return;
    loading = true;
    try {
      const firebaseUser = await ensureFirebaseAuth();
      if (!firebaseUser || firebaseUser.isAnonymous) {
        callback({});
        return;
      }
      const token = await firebaseUser.getIdToken();
      const params = new URLSearchParams({ handler: 'social-likes', postId, userId });
      const response = await fetch(`${apiBaseUrl}/api/paypal?${params.toString()}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(String(payload.error || 'Şərh bəyənmələri yüklənmədi.'));
      if (active && payload.likes && typeof payload.likes === 'object') callback(payload.likes);
    } catch (error) {
      console.error('Şərh bəyənmələri serverdən yüklənmədi:', error);
    } finally {
      loading = false;
      if (active) timer = setTimeout(load, 4000);
    }
  };

  void load();
  return () => {
    active = false;
    if (timer) clearTimeout(timer);
  };
}


async function runOwnedSocialAction(
  kind: 'post-delete' | 'comment-edit' | 'comment-delete' | 'comment-report' | 'comment-feature',
  userId: string,
  targetId: string,
  extra: Record<string, string> = {},
): Promise<void> {
  if (!userId || !targetId) throw new Error('Əməliyyat üçün məlumat çatışmır.');
  const firebaseUser = await ensureFirebaseAuth();
  if (!firebaseUser || firebaseUser.isAnonymous) {
    throw new Error('Bu əməliyyat üçün qeydiyyatdan keçmiş hesaba daxil olun.');
  }
  const response = await fetch(`${apiBaseUrl}/api/social-likes`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${await firebaseUser.getIdToken()}`,
    },
    body: JSON.stringify({ kind, userId, targetId, ...extra }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const messages: Record<string, string> = {
      POST_NOT_FOUND: 'Paylaşım tapılmadı.',
      COMMENT_NOT_FOUND: 'Şərh tapılmadı.',
      POST_OWNER_REQUIRED: 'Yalnız paylaşım müəllifi bu əməliyyatı edə bilər.',
      COMMENT_OWNER_REQUIRED: 'Yalnız öz şərhinizi dəyişə və ya silə bilərsiniz.',
      PROFILE_ACCOUNT_MISMATCH: 'Profil bu hesaba bağlı deyil. Yenidən daxil olun.',
      COMMENT_FIELDS_INVALID: 'Şərh boş ola bilməz və 500 simvoldan uzun ola bilməz.',
      REPORT_FIELDS_INVALID: 'Şikayət səbəbini yazın.',
      COMMENT_FEATURE_ROOT_ONLY: 'Yalnız əsas şərhləri seçmək mümkündür.',
    };
    throw new Error(messages[String(payload.error || '')] || 'Əməliyyat yerinə yetirilmədi. Bir az sonra yenidən yoxlayın.');
  }
}

export async function deletePost(postId: string, userId: string): Promise<void> {
  await runOwnedSocialAction('post-delete', userId, postId);
}

export async function deleteOwnPost(postId: string, userId: string): Promise<void> {
  await deletePost(postId, userId);
}

export async function editOwnPostComment(commentId: string, userId: string, text: string): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 500) throw new Error('Şərh 1–500 simvol arasında olmalıdır.');
  await runOwnedSocialAction('comment-edit', userId, commentId, { text: trimmed });
}

export async function deleteOwnPostComment(commentId: string, userId: string): Promise<void> {
  await runOwnedSocialAction('comment-delete', userId, commentId);
}

export async function setPostCommentAuthorSelection(commentId: string, userId: string, selected: boolean): Promise<void> {
  await runOwnedSocialAction('comment-feature', userId, commentId, { selected: selected ? 'true' : 'false' });
}

export async function reportPostComment(commentId: string, userId: string, reason: string): Promise<void> {
  const trimmed = reason.trim();
  if (!trimmed) throw new Error('Şikayət səbəbini yazın.');
  await runOwnedSocialAction('comment-report', userId, commentId, { reason: trimmed });
}
