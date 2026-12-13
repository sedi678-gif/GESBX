import { doc, onSnapshot, runTransaction, serverTimestamp, type Unsubscribe } from 'firebase/firestore';
import { db, auth } from '@/firebase';
import { requireFirebaseAuth } from '@/app/lib/firebaseAuth';
import { sanitizePlayerId } from '@/app/lib/battleEventLog/sanitizeBattleEventMeta';
import { readArenaDefenseLoadout, validateArenaDefenseLoadout } from './arenaDefenseConfig';

function playerRef(playerId: string) {
  return doc(db, 'players', playerId);
}

export function listenArenaDefenseLoadout(
  playerId: string,
  onChange: (cardIds: string[]) => void,
): Unsubscribe {
  return onSnapshot(playerRef(sanitizePlayerId(playerId)), (snapshot) => {
    onChange(readArenaDefenseLoadout(snapshot.exists() ? snapshot.data() : null));
  });
}

export async function setArenaDefenseLoadout(playerId: string, rawCardIds: unknown): Promise<string[]> {
  const user = await requireFirebaseAuth();
  const id = sanitizePlayerId(playerId);
  const cardIds = validateArenaDefenseLoadout(rawCardIds);
  await runTransaction(db, async (tx) => {
    const ref = playerRef(id);
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Oyunçu profili tapılmadı.');
    if (snap.data().firebaseUid !== user.uid || auth.currentUser?.uid !== user.uid) {
      throw new Error('Bu müdafiə kartları sizin profilinizə aid deyil.');
    }
    tx.update(ref, {
      arenaDefenseLoadout: cardIds,
      arenaDefenseLoadoutUpdatedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
  return cardIds;
}
