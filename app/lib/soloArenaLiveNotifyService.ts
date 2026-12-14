import { doc, runTransaction } from 'firebase/firestore';
import { db } from '../../firebase';
import type { AllianceLiveArenaMatch } from './soloArenaQueueService';

/** Creates one live 1v1 system-style chat item per match/alliance, without duplicate polling writes. */
export async function notifyAllianceLiveArenaStarted(
  match: AllianceLiveArenaMatch,
  senderPlayerId: string,
): Promise<void> {
  if (!match.matchId || !match.allianceId || !match.voiceOwnerPlayerId || !senderPlayerId) return;
  const messageId = `live_arena_${match.allianceId}_${match.matchId}`;
  const messageRef = doc(db, 'alliance_chat', messageId);
  const now = Date.now();
  const watchMarker = `[[LIVE_ARENA_WATCH|${match.matchId}|${match.voiceOwnerPlayerId}]]`;
  const text = `⚔️ ${match.fighterName} ${match.opponentName} ilə 1v1 döyüşünə başladı. Canlı izləmək mümkündür. ${watchMarker}`;

  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(messageRef);
    if (existing.exists()) return;
    transaction.set(messageRef, {
      allianceId: match.allianceId,
      userId: senderPlayerId,
      user: 'Sistem',
      text,
      time: new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      createdAt: now,
    });
  });
}
