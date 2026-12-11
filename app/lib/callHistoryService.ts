import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  where,
  Unsubscribe,
} from 'firebase/firestore';
import { db } from '@/firebase';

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

export function listenCallHistory(
  userId: string,
  callback: (items: CallHistoryItem[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const profileKey = String(userId).trim();
  // callService writes callerId/calleeId as strings, and Firestore rules
  // authorize only string profile IDs. A parallel numeric query is therefore
  // guaranteed to fail with permission-denied and incorrectly raises the
  // "call history failed" alert even when the string queries succeed.
  const idVariants: string[] = profileKey ? [profileKey] : [];
  const snapshots = new Map<number, Map<string, Record<string, unknown>>>();
  const unsubscribers: Unsubscribe[] = [];

  const merge = () => {
    const documents = new Map<string, Record<string, unknown>>();
    snapshots.forEach((rows) => rows.forEach((data, id) => documents.set(id, data)));
    const items: CallHistoryItem[] = [];

    documents.forEach((data, id) => {
      const callerId = String(data.callerId ?? '');
      const calleeId = String(data.calleeId ?? '');
      if (callerId !== profileKey && calleeId !== profileKey) return;

      const direction = callerId === profileKey ? 'outgoing' : 'incoming';
      const peerId = direction === 'outgoing' ? calleeId : callerId;
      const peerName = direction === 'outgoing'
        ? String(data.calleeName || data.peerName || 'İstifadəçi')
        : String(data.callerName || data.peerName || 'İstifadəçi');
      const raw = data.createdAt ?? data.startedAt ?? data.startTime ?? data.timestamp;
      let createdAt = 0;
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        createdAt = raw > 0 && raw < 100_000_000_000 ? raw * 1000 : raw;
      } else if (raw && typeof raw === 'object') {
        const timestamp = raw as { toMillis?: () => number; seconds?: number; _seconds?: number };
        if (typeof timestamp.toMillis === 'function') createdAt = timestamp.toMillis();
        else {
          const seconds = Number(timestamp.seconds ?? timestamp._seconds);
          if (Number.isFinite(seconds) && seconds > 0) createdAt = seconds * 1000;
        }
      } else if (typeof raw === 'string') {
        const parsed = Date.parse(raw);
        if (Number.isFinite(parsed)) createdAt = parsed;
      }

      items.push({
        documentId: id,
        callId: String(data.callId || id),
        peerId,
        peerName,
        callType: data.callType === 'video' ? 'video' : 'voice',
        direction,
        status: String(data.status || 'ended'),
        createdAt,
      });
    });

    items.sort((a, b) => b.createdAt - a.createdAt);
    callback(items.slice(0, 50));
  };

  let sourceIndex = 0;
  idVariants.forEach((value) => {
    (['callerId', 'calleeId'] as const).forEach((field) => {
      const index = sourceIndex++;
      const q = query(collection(db, 'call_sessions'), where(field, '==', value));
      unsubscribers.push(onSnapshot(q, (snap) => {
        const rows = new Map<string, Record<string, unknown>>();
        snap.forEach((d) => rows.set(d.id, d.data() as Record<string, unknown>));
        snapshots.set(index, rows);
        merge();
      }, (cause) => {
        console.error('[Calls] call history query failed:', field, value, cause);
        onError?.(cause instanceof Error ? cause : new Error(String(cause)));
      }));
    });
  });

  return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
}

/** Deletes one call-history record owned by the current user's call session. */
export async function deleteCallHistoryItem(documentId: string): Promise<void> {
  if (!documentId) throw new Error('Zəng qeydi tapılmadı.');
  await deleteDoc(doc(db, 'call_sessions', documentId));
}
