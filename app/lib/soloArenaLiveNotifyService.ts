import { doc, setDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import type { AllianceLiveArenaMatch } from './soloArenaQueueService';

/** Writes one stable chat entry per live 1v1 match and alliance. */
export async function notifyAllianceLiveArenaStarted(
  match: AllianceLiveArenaMatch,
): Promise<void> {
  if (!match.matchId || !match.allianceId || !match.voiceOwnerPlayerId) return;
  const messageId = `live_arena_${match.allianceId}_${match.matchId}`;
  const now = Date.now();
  await setDoc(doc(db, 'alliance_chat', messageId), {
    user: 'Sistem',
    userId: 'system',
    text: `⚔️ ${match.fighterName} ${match.opponentName} ilə 1v1 döyüşünə başladı. Canlı izləmək mümkündür.`,
    time: new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    createdAt: now,
    allianceId: match.allianceId,
    kind: 'system',
    liveMatchId: match.matchId,
    liveVoiceOwnerPlayerId: match.voiceOwnerPlayerId,
    liveFighterName: match.fighterName,
    liveOpponentName: match.opponentName,
  }, { merge: true });
}
