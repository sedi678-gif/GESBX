import {
  collection,
  getDocs,
  getDoc,
  addDoc,
  query,
  where,
  onSnapshot,
  doc,
  setDoc,
  deleteDoc,
  Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/firebase';
import { ensureFirebaseAuth } from './firebaseAuth';
import { AppUserProfile } from './socialTypes';
import { sendPushNotification } from './pushNotifications';

export async function searchUsers(searchQuery: string, currentUserId?: string): Promise<AppUserProfile[]> {
  const q = searchQuery.trim().toLowerCase();
  if (!q) return [];

  const snap = await getDocs(collection(db, 'users'));
  const results: AppUserProfile[] = [];

  snap.forEach((d) => {
    const data = d.data() as AppUserProfile & { name?: string; surname?: string; handle?: string };
    const raw = data as unknown as Record<string, unknown>;
    const id = data.id || d.id;
    if (currentUserId && id === currentUserId) return;
    if (data.frozen || data.banned) return;

    const fullName = [data.name, data.surname].filter(Boolean).join(' ').toLowerCase();
    const handle = (data.handle || '').toLowerCase();

    if (fullName.includes(q) || handle.includes(q) || id.includes(q)) {
      results.push({
        id,
        name: data.name || '',
        surname: data.surname,
        handle: data.handle || '',
        gender: data.gender,
        avatar: String(raw.avatar || raw.photoURL || raw.photoUrl || raw.userAvatar || raw.avatarUrl || raw.profileImage || raw.profilePhoto || '') || undefined,
        region: data.region,
      });
    }
  });

  return results.slice(0, 30);
}

function mapPublicUserProfile(userId: string, data: Record<string, unknown>): AppUserProfile {
  return {
    id: userId,
    name: String(data.name || ''),
    surname: data.surname ? String(data.surname) : undefined,
    handle: String(data.handle || ''),
    gender: data.gender ? String(data.gender) : undefined,
    avatar: String(data.avatar || data.photoURL || data.photoUrl || data.userAvatar || data.avatarUrl || data.profileImage || data.profilePhoto || '') || undefined,
    region: data.region ? String(data.region) : undefined,
    bio: data.bio ? String(data.bio) : undefined,
    bannerGradient: data.bannerGradient ? String(data.bannerGradient) : undefined,
    bannerImage: data.bannerImage ? String(data.bannerImage) : undefined,
    vipTier: data.vipTier === 'gold' || data.vipTier === 'platinum' ? data.vipTier : 'none',
    vipExpiresAt: Number(data.vipExpiresAt) || undefined,
    equippedCosmetics: data.equippedCosmetics as AppUserProfile['equippedCosmetics'],
    frozen: Boolean(data.frozen),
    banned: Boolean(data.banned),
    likesReceived: Math.max(0, Math.floor(Number(data.likesReceived) || 0)),
    viewsReceived: Math.max(0, Math.floor(Number(data.viewsReceived) || 0)),
  };
}

export async function getUserProfile(userId: string): Promise<AppUserProfile | null> {
  if (!userId) return null;
  let localProfile: AppUserProfile | null = null;

  // Read current and legacy profile records together. This avoids a second
  // network round-trip for old accounts whose photo lives in players/{id}.
  const [userResult, playerResult] = await Promise.allSettled([
    getDoc(doc(db, 'users', userId)),
    getDoc(doc(db, 'players', userId)),
  ]);

  if (userResult.status === 'fulfilled' && userResult.value.exists()) {
    localProfile = mapPublicUserProfile(userId, userResult.value.data() as Record<string, unknown>);
  } else if (userResult.status === 'rejected') {
    console.warn('[socialService] public profile read failed:', userResult.reason);
  }

  if (playerResult.status === 'fulfilled' && playerResult.value.exists()) {
    const playerProfile = mapPublicUserProfile(userId, playerResult.value.data() as Record<string, unknown>);
    if (playerProfile.avatar) {
      return { ...(localProfile || playerProfile), avatar: playerProfile.avatar };
    }
  } else if (playerResult.status === 'rejected') {
    console.debug('[socialService] legacy player profile lookup failed:', playerResult.reason);
  }

  if (localProfile?.avatar) return localProfile;

  // The Render avatar endpoint checks users, players and Firebase-UID-linked
  // documents. It is a fallback only, so normal profile loads do not wait for
  // a sleeping free instance.
  try {
    const serverUrl = process.env.NEXT_PUBLIC_AVATAR_API_URL?.trim();
    const firebaseUser = await ensureFirebaseAuth();
    if (serverUrl && firebaseUser) {
      const token = await firebaseUser.getIdToken();
      const response = await fetch(`${serverUrl.endsWith('/') ? serverUrl.slice(0, -1) : serverUrl}/profile-avatar/${encodeURIComponent(userId)}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      if (response.ok) {
        const payload = await response.json().catch(() => ({}));
        if (typeof payload.avatar === 'string' && payload.avatar.trim()) {
          return { ...(localProfile || mapPublicUserProfile(userId, {})), avatar: payload.avatar.trim() };
        }
      }
    }
  } catch (error) {
    console.debug('[socialService] Render avatar fallback deferred:', error);
  }

  // The safe profile endpoint may still have details even when no photo exists.
  try {
    const firebaseUser = await ensureFirebaseAuth();
    if (!firebaseUser) return localProfile;
    const token = await firebaseUser.getIdToken();
    const response = await fetch(`/api/paypal?handler=social-likes&profileId=${encodeURIComponent(userId)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (response.status === 404) return localProfile;
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.profile || typeof payload.profile !== 'object') {
      throw new Error(String(payload.error || 'İstifadəçi profili yüklənmədi.'));
    }
    const remoteProfile = mapPublicUserProfile(userId, payload.profile as Record<string, unknown>);
    return { ...remoteProfile, avatar: remoteProfile.avatar || localProfile?.avatar };
  } catch (error) {
    if (localProfile) return localProfile;
    throw error;
  }
}

export async function followUser(followerId: string, followingId: string): Promise<void> {
  if (followerId === followingId) return;
  await ensureFirebaseAuth();
  const existing = await getDoc(doc(db, 'follows', `${followerId}_${followingId}`));
  await setDoc(doc(db, 'follows', `${followerId}_${followingId}`), {
    followerId,
    followingId,
    createdAt: Date.now(),
  });
  if (!existing.exists()) {
    void sendPushNotification({ senderId: followerId, targetProfileId: followingId, type: 'follow', eventId: `follow_${followerId}_${followingId}_${Date.now()}` })
      .catch((error) => console.warn('[Push] follow notification failed:', error));
  }
}

export async function unfollowUser(followerId: string, followingId: string): Promise<void> {
  await deleteDoc(doc(db, 'follows', `${followerId}_${followingId}`));
}

export function listenIsFollowing(
  followerId: string,
  followingId: string,
  callback: (following: boolean) => void
): Unsubscribe {
  return onSnapshot(doc(db, 'follows', `${followerId}_${followingId}`), (snap) => {
    callback(snap.exists());
  });
}

export function listenFollowingIds(
  userId: string,
  callback: (ids: string[]) => void
): Unsubscribe {
  const q = query(collection(db, 'follows'), where('followerId', '==', userId));
  return onSnapshot(q, (snap) => {
    const ids: string[] = [];
    snap.forEach((d) => ids.push(d.data().followingId as string));
    callback(ids);
  });
}

export function listenFollowerIds(
  userId: string,
  callback: (ids: string[]) => void
): Unsubscribe {
  const q = query(collection(db, 'follows'), where('followingId', '==', userId));
  return onSnapshot(q, (snap) => {
    const ids: string[] = [];
    snap.forEach((d) => ids.push(d.data().followerId as string));
    callback(ids);
  });
}

export async function isFollowing(followerId: string, followingId: string): Promise<boolean> {
  const snap = await getDoc(doc(db, 'follows', `${followerId}_${followingId}`));
  return snap.exists();
}

export function listenFollowCounts(
  userId: string,
  callback: (followers: number, following: number) => void
): Unsubscribe {
  let followers = 0;
  let following = 0;

  const unsub1 = onSnapshot(query(collection(db, 'follows'), where('followingId', '==', userId)), (snap) => {
    followers = snap.size;
    callback(followers, following);
  });

  const unsub2 = onSnapshot(query(collection(db, 'follows'), where('followerId', '==', userId)), (snap) => {
    following = snap.size;
    callback(followers, following);
  });

  return () => {
    unsub1();
    unsub2();
  };
}

export async function blockUser(blockerId: string, blockedId: string): Promise<void> {
  await ensureFirebaseAuth();
  await setDoc(doc(db, 'blocks', `${blockerId}_${blockedId}`), {
    blockerId,
    blockedId,
    createdAt: Date.now(),
  });
}

export async function unblockUser(blockerId: string, blockedId: string): Promise<void> {
  await setDoc(doc(db, 'blocks', `${blockerId}_${blockedId}`), {
    blockerId,
    blockedId,
    removed: true,
    createdAt: Date.now(),
  });
}

export function listenBlockedUsers(
  userId: string,
  callback: (blockedIds: string[]) => void
): Unsubscribe {
  const q = query(collection(db, 'blocks'), where('blockerId', '==', userId));
  return onSnapshot(q, (snap) => {
    const ids: string[] = [];
    snap.forEach((d) => {
      const data = d.data();
      if (!data.removed) ids.push(data.blockedId as string);
    });
    callback(ids);
  });
}

export async function reportContent(payload: {
  reporterId: string;
  targetUserId: string;
  targetPostId?: string;
  reason: string;
  type: 'user' | 'post' | 'message';
}): Promise<void> {
  if (!payload.reporterId?.trim() || !payload.targetUserId?.trim() || !payload.reason?.trim()) {
    throw new Error('Şikayət məlumatları natamamdır.');
  }

  const authUser = await ensureFirebaseAuth();
  if (!authUser) throw new Error('Şikayət göndərmək üçün hesaba daxil olun.');

  await addDoc(collection(db, 'reports'), {
    reporterId: payload.reporterId.trim(),
    targetUserId: payload.targetUserId.trim(),
    targetPostId: payload.targetPostId?.trim() || null,
    reason: payload.reason.trim(),
    type: payload.type,
    createdAt: Date.now(),
    status: 'pending',
  });
}

export function isBlocked(blockedIds: string[], userId: string): boolean {
  return blockedIds.includes(userId);
}

/** @deprecated use sendPrivateMessage from messageService */
export async function mirrorPrivateMessage(msg: {
  senderId: string;
  recipientId: string;
  text?: string;
}): Promise<void> {
  const { sendPrivateMessage } = await import('./messageService');
  await sendPrivateMessage({
    senderId: msg.senderId,
    recipientId: msg.recipientId,
    text: msg.text || '',
  });
}
