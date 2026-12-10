'use client';

import { Capacitor, registerPlugin } from '@capacitor/core';
import { ensureFirebaseAuth } from './firebaseAuth';
import { apiBaseUrl } from '@/firebase';

const PUSH_API = apiBaseUrl + '/api/paypal';

interface PushBridgeApi {
  requestPermission(): Promise<{ granted: boolean }>;
  getToken(): Promise<{ token: string }>;
  requestFullScreenPermission(): Promise<{ granted: boolean; openedSettings?: boolean }>;
  cancelCallNotification(options: { eventId: string }): Promise<void>;
  clearCallWindow(): Promise<void>;
}

const PushBridge = registerPlugin<PushBridgeApi>('PushBridge');

export async function registerNativePushDevice(profileId: string): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || !/^\d{1,20}$/.test(String(profileId || ''))) return false;
  const permission = await PushBridge.requestPermission();
  if (!permission.granted) {
    console.warn('[GESBX Push] Android bildiriş icazəsi verilməyib.');
    return false;
  }

  // Full-screen intent is an optional Android 14+ special access. It must
  // never block normal FCM token registration or message/social notifications.
  const { token } = await PushBridge.getToken();
  if (!token) throw new Error('Firebase FCM token boş qaytardı.');

  const user = await ensureFirebaseAuth();
  if (!user || user.isAnonymous) return false;
  const response = await fetch(PUSH_API + '?handler=push-register', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await user.getIdToken()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ profileId: String(profileId), token, platform: 'android' }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw new Error(`Push token qeydiyyatı alınmadı: ${response.status} ${String(payload.error || '')}`);
  }

  // Request lock-screen/full-screen call access only after FCM registration
  // has succeeded; failure here must not undo the registered push device.
  try {
    const fullScreen = await PushBridge.requestFullScreenPermission();
    if (!fullScreen.granted) {
      console.info('[GESBX Push] Zəngin tam ekran icazəsi ayrıca Android ayarlarından aktivləşdirilməlidir.');
    }
  } catch (error) {
    console.warn('[GESBX Push] Tam ekran zəng icazəsi alınmadı; adi bildirişlər aktiv qalır.', error);
  }
  return true;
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
  if (!user || user.isAnonymous) return;
  const requestBody = JSON.stringify(input);
  const maxAttempts = input.type === 'call' ? 3 : 2;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(PUSH_API + '?handler=push-send', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + await user.getIdToken(), 'Content-Type': 'application/json' },
        body: requestBody,
      });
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
    if (response.ok && (payload.sent === true || payload.duplicate === true)) return;
    const retryCallSession = input.type === 'call' && payload.error === 'CALL_EVENT_NOT_FOUND';
    if ((retryCallSession || response.status >= 500) && attempt + 1 < maxAttempts) {
      await new Promise((resolve) => window.setTimeout(resolve, 500 * (attempt + 1)));
      continue;
    }
    throw new Error(String(payload.error || ('PUSH_SEND_FAILED_' + response.status)));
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
  if (!user || user.isAnonymous) throw new Error('Bildirişləri görmək üçün hesaba daxil olun.');
  const url = PUSH_API + '?handler=' + encodeURIComponent(path) + (method === 'GET' ? '&profileId=' + encodeURIComponent(profileId) : '');
  return fetch(url, {
    method,
    headers: { Authorization: 'Bearer ' + await user.getIdToken(), 'Content-Type': 'application/json' },
    ...(method === 'POST' ? { body: JSON.stringify({ profileId, ...body }) } : {}),
    cache: 'no-store',
  });
}

export async function fetchNotificationInbox(profileId: string): Promise<AppNotification[]> {
  const response = await authenticatedPushRequest('push-inbox', profileId, 'GET');
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(String(payload.error || 'PUSH_INBOX_FAILED'));
  return Array.isArray(payload.notifications) ? payload.notifications as AppNotification[] : [];
}

export async function markNotificationsRead(profileId: string, notificationIds: string[]): Promise<void> {
  if (!notificationIds.length) return;
  const response = await authenticatedPushRequest('push-read', profileId, 'POST', { notificationIds });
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
