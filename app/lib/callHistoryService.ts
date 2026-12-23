import { collection, onSnapshot, query, where, Unsubscribe } from 'firebase/firestore';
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
  source: 'session' | 'message';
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
  // Keep the original call medium from both session records and legacy call messages.
  const rawCallType = String(data.callType ?? data.call_type ?? data.mediaType ?? data.mode ?? '').trim().toLowerCase();
  const callType: CallHistoryItem['callType'] =
    rawCallType === 'video' || rawCallType === 'video-call' || rawCallType === 'videocall'
      ? 'video'
      : 'voice';
  return {
    documentId,
    callId: String(data.callId || documentId),
    peerId,
    peerName,
    callType,
    direction,
    status: String(data.status || data.callStatus || 'ended'),
    createdAt,
    source: isMessage ? 'message' : 'session',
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
  const records = new Map<string, CallHistoryItem>();
  let cancelled = false;
  let fallbackStarted = false;

  const publish = () => {
    if (cancelled) return;
    const items = [...records.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
    callback(items);
  };

  const ingest = (data: RawCallRecord, documentId: string) => {
    const item = toCallHistoryItem(data, documentId, profileKey);
    if (item) records.set(documentId, item);
  };

  const loadFallback = () => {
    if (cancelled || fallbackStarted) return;
    fallbackStarted = true;
    void fetchCallHistory(profileKey)
      .then((items) => {
        if (cancelled) return;
        items.forEach((item) => records.set(item.documentId, item));
        publish();
      })
      .catch((error) => {
        if (!cancelled) onError?.(error instanceof Error ? error : new Error(String(error)));
      });
  };

  const callerQuery = query(collection(db, 'call_sessions'), where('callerId', '==', profileKey));
  const calleeQuery = query(collection(db, 'call_sessions'), where('calleeId', '==', profileKey));
  const unsubCaller = onSnapshot(callerQuery, (snap) => {
    if (cancelled) return;
    snap.forEach((document) => ingest(document.data() as RawCallRecord, document.id));
    publish();
    // An empty or partial realtime result does not prove that call history is empty.
    loadFallback();
  }, (error) => {
    console.error('[Calls] caller history listener failed; using server fallback:', error);
    loadFallback();
  });
  const unsubCallee = onSnapshot(calleeQuery, (snap) => {
    if (cancelled) return;
    snap.forEach((document) => ingest(document.data() as RawCallRecord, document.id));
    publish();
    loadFallback();
  }, (error) => {
    console.error('[Calls] callee history listener failed; using server fallback:', error);
    loadFallback();
  });

  return () => {
    cancelled = true;
    unsubCaller();
    unsubCallee();
  };
}

/** Deletes one call-history record owned by the current user's call session. */
export async function deleteCallHistoryItem(documentId: string, profileId: string): Promise<void> {
  if (!documentId || !profileId) throw new Error('Zəng qeydi tapılmadı.');
  await privateMessagesRequest('delete-call-history', profileId, 'POST', { documentId });
}
