import { doc, onSnapshot, type Unsubscribe } from 'firebase/firestore';
import { auth, db } from '@/firebase';
import { callSecureApi, callSecureFunction } from './secureFunctions';

export type SoloArenaQueueState = {
  state: 'waiting' | 'invite_pending' | 'matched' | 'ineligible' | 'idle';
  matchId?: string | null;
  opponentName?: string | null;
  updatedAt?: number;
  inviteId?: string | null;
  expiresAt?: number;
};

export async function queueSoloArenaMatch(userId: string): Promise<SoloArenaQueueState> {
  return callSecureApi<{ userId: string }, SoloArenaQueueState>(
    '/api/solo-arena?action=queueSoloArenaMatch',
    'queueSoloArenaMatch',
    { userId },
  );
}

export type IncomingSoloArenaInvite = {
  inviteId: string;
  inviterPlayerId: string;
  inviterName: string;
  targetPlayerId: string;
  expiresAt: number;
};

export async function acceptSoloArenaInvite(userId: string, inviteId: string): Promise<SoloArenaQueueState> {
  return callSecureFunction<{ userId: string; inviteId: string }, SoloArenaQueueState>(
    'acceptSoloArenaInvite',
    { userId, inviteId },
  );
}

export async function rejectSoloArenaInvite(userId: string, inviteId: string): Promise<{ rejected: boolean }> {
  return callSecureFunction<{ userId: string; inviteId: string }, { rejected: boolean }>(
    'rejectSoloArenaInvite',
    { userId, inviteId },
  );
}

export function listenIncomingSoloArenaInvite(
  firebaseUid: string,
  onChange: (invite: IncomingSoloArenaInvite | null) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (!firebaseUid) {
    onChange(null);
    return () => undefined;
  }
  return onSnapshot(doc(db, 'solo_arena_incoming', firebaseUid), (snapshot) => {
    if (!snapshot.exists()) {
      onChange(null);
      return;
    }
    const data = snapshot.data();
    if (data.status !== 'pending' || typeof data.inviteId !== 'string') {
      onChange(null);
      return;
    }
    onChange({
      inviteId: data.inviteId,
      inviterPlayerId: String(data.inviterPlayerId || ''),
      inviterName: String(data.inviterName || 'Oyunçu'),
      targetPlayerId: String(data.targetPlayerId || ''),
      expiresAt: Number(data.expiresAt) || 0,
    });
  }, (error) => onError?.(error));
}

export async function cancelSoloArenaQueue(userId: string): Promise<{ cancelled: boolean }> {
  return callSecureApi<{ userId: string }, { cancelled: boolean }>(
    '/api/solo-arena?action=cancelSoloArenaQueue',
    'cancelSoloArenaQueue',
    { userId },
  );
}

export type AllianceLiveArenaMatch = {
  matchId: string;
  voiceOwnerPlayerId: string;
  fighterName: string;
  opponentName: string;
  side: 'home' | 'away';
  allianceId: string;
  createdAt: number;
};

export async function listAllianceArenaMatches(userId: string): Promise<AllianceLiveArenaMatch[]> {
  return callSecureApi<{ userId: string }, AllianceLiveArenaMatch[]>(
    '/api/solo-arena?action=listAllianceArenaMatches',
    'listAllianceArenaMatches',
    { userId },
  );
}

export type OfflineSoloArenaOpponent = {
  playerId: string;
  displayName: string;
  avatar: string;
  score: number;
  hasDefenseLoadout: boolean;
};

export async function listOfflineSoloArenaOpponents(userId: string): Promise<OfflineSoloArenaOpponent[]> {
  return callSecureApi<{ userId: string }, OfflineSoloArenaOpponent[]>(
    '/api/solo-arena?action=listOfflineSoloArenaOpponents',
    'listOfflineSoloArenaOpponents',
    { userId },
  );
}

export async function startOfflineSoloArenaMatch(
  userId: string,
  opponentPlayerId: string,
): Promise<SoloArenaQueueState> {
  return callSecureApi<{ userId: string; opponentPlayerId: string }, SoloArenaQueueState>(
    '/api/solo-arena?action=startOfflineSoloArenaMatch',
    'startOfflineSoloArenaMatch',
    { userId, opponentPlayerId },
  );
}

export function listenSoloArenaQueue(
  onChange: (state: SoloArenaQueueState) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    onChange({ state: 'idle', matchId: null, opponentName: null, updatedAt: 0 });
    return () => undefined;
  }
  return onSnapshot(doc(db, 'solo_arena_queue', uid), (snapshot) => {
    if (!snapshot.exists()) {
      onChange({ state: 'idle', matchId: null, opponentName: null, updatedAt: 0 });
      return;
    }
    const data = snapshot.data();
    const state = data.state === 'waiting' || data.state === 'invite_pending' || data.state === 'matched' || data.state === 'ineligible'
      ? data.state
      : 'idle';
    onChange({
      state,
      matchId: typeof data.matchId === 'string' ? data.matchId : null,
      opponentName: typeof data.opponentName === 'string' ? data.opponentName : null,
      updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : 0,
      inviteId: typeof data.inviteId === 'string' ? data.inviteId : null,
    });
  }, (error) => onError?.(error));
}
