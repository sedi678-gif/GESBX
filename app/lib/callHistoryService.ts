import { deleteDoc, doc, Unsubscribe } from 'firebase/firestore';
import { db } from '@/firebase';
import { privateMessagesRequest } from './messageService';

export interface CallHistoryItem {
  callId: string;
  documentId: string;
  peerId: string;
  peerName: string;
  callType: 'voice' | 'video';
  direction: 'incoming' | 'outgoing';
  status: string;
  createdAt: number;
}

type RawCallRecord = Record<string, unknown>;

function timestamp(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value > 0 && value < 100_000_000_000 ? value * 1000 : value;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value && typeof value === 'object') {
    const raw = value as { toMillis?: () => number; seconds?: number; _seconds?: number };
    if (typeof raw.toMillis === 'function') return raw.toMillis();
    const seconds = Number(raw.seconds ?? raw._seconds);
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
  }
  return 0;
}

function toCallHistoryItem(data: RawCallRecord, documentId: string, profileKey: string, isMessage = false): CallHistoryItem | null {
  const callerId = String(data.callerId ?? data.senderId ?? '');
  const calleeId = String(data.calleeId ?? data.recipientId ?? '');
  if (callerId !== profileKey && calleeId !== profileKey) return null;
  const direction = callerId === profileKey ? 'outgoing' : 'incoming';
  const peerId = direction === 'outgoing' ? calleeId : callerId;
  const peerName = direction === 'outgoing'
    ? String(data.calleeName || data.recipientName || data.peerName || 'İstifadəçi')
    : String(data.callerName || data.senderName || data.peerName || 'İstifadəçi');
  const createdAt = timestamp(data.createdAt ?? data.startedAt ?? data.startTime ?? data.timestamp);
  return {
    documentId,
    callId: String(data.callId || (isMessage ? documentId : documentId)),
    peerId,
    peerName,
    callType: data.callType === 'video' ? 'video' : 'voice',
    direction,
    status: String(data.status || data.callStatus || 'ended'),
    createdAt,
  };
}

async function fetchCallHistory(profileKey: string): Promise<CallHistoryItem[]> {
  const result = await privateMessagesRequest<{ sessions?: RawCallRecord[]; messages?: RawCallRecord[] }>(
    'call-history', profileKey
  );
  const sessions = (result.sessions || [])
    .map((record) => toCallHistoryItem(record, String(record.documentId || record.callId || ''), profileKey))
    .filter((item): item is CallHistoryItem => Boolean(item));
  const legacy = (result.messages || [])
    .map((record) => toCallHistoryItem(record, String(record.documentId || record.id || ''), profileKey, true))
    .filter((item): item is CallHistoryItem => Boolean(item));

  // Session records are authoritative. Use old call-log messages only when
  // there is no matching session close to that timestamp.
  const merged = [...sessions];
  legacy.forEach((item) => {
    const duplicate = sessions.some((session) =>
      session.peerId === item.peerId
      && session.callType === item.callType
      && Math.abs(session.createdAt - item.createdAt) <= 15 * 60 * 1000
    );
    if (!duplicate) merged.push(item);
  });
  merged.sort((a, b) => b.createdAt - a.createdAt);
  return merged.slice(0, 50);
}

export function listenCallHistory(
  userId: string,
  callback: (items: CallHistoryItem[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const profileKey = String(userId).trim();
  let cancelled = false;
  let loading = false;
  let reportedError = false;
  let lastSignature = '';

  const load = async () => {
    if (cancelled || loading || !profileKey) return;
    loading = true;
    try {
      const items = await fetchCallHistory(profileKey);
      if (cancelled) return;
      reportedError = false;
      const signature = items.map((item) =>
        [item.documentId, item.status, item.createdAt, item.peerName].join(':')
      ).join('|');
      if (signature !== lastSignature) {
        lastSignature = signature;
        callback(items);
      }
    } catch (error) {
      if (!cancelled && !reportedError) {
        reportedError = true;
        onError?.(error instanceof Error ? error : new Error(String(error)));
      }
    } finally {
      loading = false;
    }
  };

  void load();
  const interval = window.setInterval(() => {
    if (document.visibilityState === 'visible') void load();
  }, 10_000);
  const refresh = () => {
    if (document.visibilityState === 'visible') void load();
  };
  window.addEventListener('focus', refresh);
  window.addEventListener('online', refresh);
  document.addEventListener('visibilitychange', refresh);

  return () => {
    cancelled = true;
    window.clearInterval(interval);
    window.removeEventListener('focus', refresh);
    window.removeEventListener('online', refresh);
    document.removeEventListener('visibilitychange', refresh);
  };
}

/** Deletes one call-history record owned by the current user's call session. */
export async function deleteCallHistoryItem(documentId: string): Promise<void> {
  if (!documentId) throw new Error('Zəng qeydi tapılmadı.');
  await deleteDoc(doc(db, 'call_sessions', documentId));
}
