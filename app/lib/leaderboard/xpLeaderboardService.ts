import { collection, limit, onSnapshot, orderBy, query, type Unsubscribe } from 'firebase/firestore';
import { db } from '@/firebase';

export interface XpLeaderboardRow {
  id: string;
  rank: number;
  name: string;
  score: number;
  avatarUrl?: string;
}

/** Daily XP ranking; kept separate from battle-score and revenue-payout boards. */
export function listenXpLeaderboardEntries(
  dayKey: string,
  onChange: (rows: XpLeaderboardRow[]) => void
): Unsubscribe {
  const entries = collection(db, 'xp_leaderboard_daily', dayKey, 'entries');
  const ranked = query(entries, orderBy('score', 'desc'), limit(100));
  return onSnapshot(ranked, (snapshot) => {
    onChange(snapshot.docs.map((item, index) => {
      const data = item.data();
      return {
        id: String(data.playerId || item.id),
        rank: index + 1,
        name: String(data.name || data.playerId || item.id),
        score: Math.max(0, Math.trunc(Number(data.score) || 0)),
        avatarUrl: String(data.avatar || data.photoURL || data.photoUrl || data.userAvatar || data.avatarUrl || data.profileImage || data.profilePhoto || '') || undefined,
      };
    }));
  }, (error) => {
    console.warn('[XP leaderboard] Listener failed:', error);
    onChange([]);
  });
}
