'use client';

import { Capacitor, registerPlugin } from '@capacitor/core';
import { ensureFirebaseAuth } from './firebaseAuth';

const PUSH_SERVER = 'https://gesbx-realtime-vmhn.onrender.com';

interface PushBridgeApi {
  requestPermission(): Promise<{ granted: boolean }>;
  getToken(): Promise<{ token: string }>;
  requestFullScreenPermission(): Promise<{ granted: boolean; openedSettings?: boolean }>;
}

const PushBridge = registerPlugin<PushBridgeApi>('PushBridge');

export async function registerNativePushDevice(profileId: string): Promise<boolean> {
  if (!Capacitor.isNativePlatform() || !/^\d{1,20}$/.test(String(profileId || ''))) return false;
  const permission = await PushBridge.requestPermission();
  if (!permission.granted) return false;
  await PushBridge.requestFullScreenPermission();
  const { token } = await PushBridge.getToken();
  if (!token) return false;
  const user = await ensureFirebaseAuth();
  if (!user || user.isAnonymous) return false;
  const response = await fetch(`${PUSH_SERVER}/push/register`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${await user.getIdToken()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ profileId: String(profileId), token, platform: 'android' }),
  });
  if (!response.ok) throw new Error(`Push token qeydiyyatı alınmadı: ${response.status}`);
  return true;
}

export async function sendPushNotification(input: {
  senderId: string;
  targetProfileId: string;
  type: 'follow' | 'like' | 'comment' | 'message' | 'call';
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
  const requestBody = JSON.stringify({ ...input, senderName: input.senderName || user.displayName || 'GESBX istifadəçisi' });
  for (let attempt = 0; attempt < (input.type === 'call' ? 3 : 1); attempt += 1) {
    const response = await fetch(PUSH_SERVER + '/push/send', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + await user.getIdToken(), 'Content-Type': 'application/json' },
      body: requestBody,
    });
    if (response.ok) return;
    const payload = await response.json().catch(() => ({}));
    if (input.type === 'call' && payload.error === 'CALL_EVENT_NOT_FOUND' && attempt < 2) {
      await new Promise((resolve) => window.setTimeout(resolve, 500));
      continue;
    }
    throw new Error(String(payload.error || ('PUSH_SEND_FAILED_' + response.status)));
  }
}
