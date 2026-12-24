'use client';

import { Capacitor, registerPlugin } from '@capacitor/core';
import { ensureFirebaseAuth, withTimeout } from './firebaseAuth';
import { apiBaseUrl, auth } from '@/firebase';

const PUSH_API = apiBaseUrl + '/api/push-notifications';

// Avoid writing the same FCM token to Firestore on every app focus/resume.
// A rotated token naturally misses this cache and is registered immediately.
let lastRegisteredProfileId = '';
let lastRegisteredUid = '';
let lastRegisteredAt = 0;
const REGISTRATION_REFRESH_MS = 15 * 60_000;
let lastRegisteredFcmToken = '';
let lastRegisteredNotificationsEnabled: boolean | null = null;

interface PushBridgeApi {
  requestPermission(): Promise<{ granted: boolean; notificationsEnabled?: boolean }>;
  checkPermission(): Promise<{ granted: boolean; notificationsEnabled?: boolean }>;
  getToken(): Promise<{ token: string }>;
  requestFullScreenPermission(): Promise<{ granted: boolean; openedSettings?: boolean }>;
  cancelCallNotification(options: { eventId: string }): Promise<void>;
  clearCallWindow(): Promise<void>;
}

const PushBridge = registerPlugin<PushBridgeApi>('PushBridge');

async function fetchWithDeadline(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}


export async function registerNativePushDevice(
  profileId: string,
  options: { requestPermission?: boolean; forceRefresh?: boolean } = {},
): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android' || !/^\d{1,20}$/.test(String(profileId || ''))) return false;
  const user = await ensureFirebaseAuth();
  if (!user) throw new Error('AUTH_REQUIRED');
  // Ask once on first app entry. Resume checks must never reopen Android's
  // permission dialog; they only detect whether the user enabled it in Settings.
  // Older installed APKs do not expose checkPermission yet. Keep their already
  // registered token usable without calling a missing native plugin method.
  let permission: { granted: boolean; notificationsEnabled?: boolean };
  if (options.requestPermission === false) {
    try {
      permission = await PushBridge.checkPermission();
    } catch (error) {
      // Older APKs without checkPermission must still register on a fresh session.
      // Only fall back for a missing/unimplemented method, not arbitrary failures.
      const reason = String((error as { code?: string })?.code || '') + ' ' + String(error);
      if (!/unimplemented|not implemented|not available|does not exist/i.test(reason)) throw error;
      if (lastRegisteredProfileId === String(profileId) && lastRegisteredUid === user.uid && lastRegisteredFcmToken) {
        permission = { granted: lastRegisteredNotificationsEnabled === true };
      } else {
        permission = await PushBridge.requestPermission();
      }
    }
  } else {
    permission = await PushBridge.requestPermission();
  }
  if (!permission.granted) {
    console.warn(permission.notificationsEnabled === false
      ? '[GESBX Push] Android bildiriş icazəsi bağlıdır. FCM tokeni qeydiyyata alınacaq, amma sistem icazəsi açılana qədər bildiriş görünməyəcək.'
      : '[GESBX Push] Android bildiriş icazəsi verilməyib. FCM tokeni yenə qeydiyyata alınacaq.');
  }

  // Register the device token even while notification permission is disabled.
  // The server records it as disabled; the next app resume updates it to enabled
  // after the user grants notification access. This avoids losing device identity.
  const { token } = await withTimeout(PushBridge.getToken(), 15_000, 'FCM_TOKEN_TIMEOUT');
  if (!token) throw new Error('Firebase FCM token boş qaytardı.');
  if (auth.currentUser?.uid !== user.uid) throw new Error('AUTH_SESSION_CHANGED');
  if (!options.forceRefresh && lastRegisteredProfileId === String(profileId) && lastRegisteredUid === user.uid
    && lastRegisteredFcmToken === token && lastRegisteredNotificationsEnabled === permission.granted
    && Date.now() - lastRegisteredAt < REGISTRATION_REFRESH_MS) return permission.granted;
  const register = async (forceRefresh = false) => fetchWithDeadline(PUSH_API + '?action=register', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await user.getIdToken(forceRefresh)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ profileId: String(profileId), token, platform: 'android', notificationsEnabled: permission.granted }),
  }, 15_000);
  let response = await register();
  if (response.status === 401) response = await register(true);
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(`Push token qeydiyyatı alınmadı: ${response.status} ${String(payload.error || '')}`);
  }

  lastRegisteredProfileId = String(profileId);
  lastRegisteredUid = user.uid;
  lastRegisteredAt = Date.now();
  lastRegisteredFcmToken = token;
  lastRegisteredNotificationsEnabled = permission.granted;
  // Full-screen call access is optional; never open Android Settings during normal startup.
  return permission.granted;
}

export async function unregisterNativePushDevice(profileId: string): Promise<void> {
  if (Capacitor.getPlatform() !== 'android' || !auth.currentUser) return;
  const user = auth.currentUser;
  const { token } = await PushBridge.getToken();
  if (!token) return;
  const response = await fetch(PUSH_API + '?action=unregister', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + await user.getIdToken(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ profileId, token }),
  });
  if (!response.ok) throw new Error('Push cihazı silinmədi.');
  lastRegisteredProfileId = ''; lastRegisteredUid = ''; lastRegisteredFcmToken = '';
  lastRegisteredAt = 0; lastRegisteredNotificationsEnabled = null;
}

export async function sendPushNotification(input: {
  senderId: string;
  targetProfileId: string;
  type: 'follow' | 'like' | 'comment' | 'comment_like' | 'message' | 'call';
  title?: string;
  body?: string;
  senderName?: string;
  eventId?: string;
  targetId?: string;
  postId?: string;
  callType?: 'voice' | 'video';
}): Promise<void> {
  if (!input.senderId || !input.targetProfileId || input.senderId === input.targetProfileId) return;
  const user = await ensureFirebaseAuth();
  if (!user) throw new Error('AUTH_REQUIRED');
  const requestBody = JSON.stringify({ ...input, eventId: input.eventId || crypto.randomUUID() });
  let refreshToken = false;
  const maxAttempts = input.type === 'call' ? 3 : 2;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let response: Response;
    try {
      response = await fetchWithDeadline(PUSH_API + '?action=send', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + await user.getIdToken(refreshToken), 'Content-Type': 'application/json' },
        body: requestBody,
      }, 12_000);
    } catch (error) {
      if (attempt + 1 < maxAttempts) {
        await new Promise((resolve) => window.setTimeout(resolve, 500 * (attempt + 1)));
        continue;
      }
      throw error;
    }
    const payload = await response.json().catch(() => ({}));
    // HTTP 200 yalnız bildiriş qeydə alındı deməkdir; FCM cihaz tokeninə
    // faktiki göndəriş etməyibsə bunu uğur kimi göstərmə.
    if (response.ok && (payload.sent === true || payload.duplicate === true || payload.suppressed === true)) return;
    if (response.status === 401 && !refreshToken && attempt + 1 < maxAttempts) {
      refreshToken = true;
      continue;
    }
    // Firestore quota exhaustion is not transient at the 500ms retry scale;
    // retrying it multiplies reads while the project is already throttled.
    const retryableServerError = response.status >= 500
      && payload.error !== 'FIRESTORE_QUOTA_EXCEEDED';
    if (retryableServerError && attempt + 1 < maxAttempts) {
      await new Promise((resolve) => window.setTimeout(resolve, 500 * (attempt + 1)));
      continue;
    }
    throw new Error(String(payload.error || payload.reason || ('PUSH_SEND_FAILED_' + response.status)));
  }
}


export interface AppNotification {
  id: string;
  type: string;
  title: string;
  body: string;
  senderName?: string;
  senderId?: string;
  targetId?: string;
  postId?: string;
  postExpiresAt?: number;
  mediaType?: 'image' | 'video';
  mediaPreviewUrl?: string;
  mediaPosterUrl?: string;
  route?: string;
  createdAt: number;
  read: boolean;
}

async function authenticatedPushRequest(path: string, profileId: string, method: 'GET' | 'POST', body?: Record<string, unknown>) {
  const user = await ensureFirebaseAuth();
  if (!user) throw new Error('Bildirişləri görmək üçün Firebase sessiyası lazımdır.');
  const url = PUSH_API + '?action=' + encodeURIComponent(path) + (method === 'GET' ? '&profileId=' + encodeURIComponent(profileId) : '');
  return fetch(url, {
    method,
    headers: { Authorization: 'Bearer ' + await user.getIdToken(), 'Content-Type': 'application/json' },
    ...(method === 'POST' ? { body: JSON.stringify({ profileId, ...body }) } : {}),
    cache: 'no-store',
  });
}

let inboxQuotaRetryAt = 0;
export async function fetchNotificationInbox(profileId: string): Promise<AppNotification[]> {
  if (Date.now() < inboxQuotaRetryAt) throw new Error('FIRESTORE_QUOTA_EXCEEDED');
  const response = await authenticatedPushRequest('inbox', profileId, 'GET');
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (payload.error === 'FIRESTORE_QUOTA_EXCEEDED') inboxQuotaRetryAt = Date.now() + 5 * 60_000;
    throw new Error(String(payload.error || 'PUSH_INBOX_FAILED'));
  }
  return Array.isArray(payload.notifications) ? payload.notifications as AppNotification[] : [];
}

export async function markNotificationsRead(profileId: string, notificationIds: string[]): Promise<void> {
  if (!notificationIds.length) return;
  const response = await authenticatedPushRequest('read', profileId, 'POST', { notificationIds });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(String(payload.error || 'PUSH_MARK_READ_FAILED'));
  }
}

export function dismissIncomingCallNotification(callId: string): void {
  if (!Capacitor.isNativePlatform() || !callId) return;
  void PushBridge.cancelCallNotification({ eventId: 'call_' + callId }).catch((error) => {
    console.warn('[GESBX Push] incoming call notification could not be dismissed:', error);
  });
}

export function clearIncomingCallWindow(): void {
  if (!Capacitor.isNativePlatform()) return;
  void PushBridge.clearCallWindow().catch((error) => console.warn('[GESBX Push] could not clear lock-screen flags:', error));
}
