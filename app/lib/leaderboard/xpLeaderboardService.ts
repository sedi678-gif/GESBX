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
  return onSnapshot(entries, (snapshot) => {
    const rows = snapshot.docs.map((item) => {
      const data = item.data();
      return {
        id: String(data.playerId || item.id),
        rank: 0,
        name: String(data.name || data.playerId || item.id),
        score: Math.round((Number(data.score) || 0) * 10) / 10,
        avatarUrl: String(data.avatar || data.photoURL || data.photoUrl || data.userAvatar || data.avatarUrl || data.profileImage || data.profilePhoto || '') || undefined,
      };
    }).filter((row) => row.score > 0)
      .map((row, index) => ({ ...row, rank: index + 1 }));
    onChange(rows);
  }, (error) => {
    console.warn('[XP leaderboard] Listener failed:', error);
    onChange([]);
  });
}


export interface AllianceXpLeaderboardRow {
  id: string;
  rank: number;
  name: string;
  score: number;
  earnedXp: number;
  lostXp: number;
  activeUsers?: number;
}

/** Weekly alliance XP ranking, independent from the battle-score/payout board. */
export function listenAllianceXpLeaderboardEntries(
  weekKey: string,
  onChange: (rows: AllianceXpLeaderboardRow[]) => void
): Unsubscribe {
  const entries = collection(db, 'xp_leaderboard_weekly', weekKey, 'entries');
  const ranked = query(entries, orderBy('score', 'desc'), limit(100));
  return onSnapshot(ranked, (snapshot) => {
    const rows = snapshot.docs.map((item) => {
      const data = item.data();
      return {
        id: String(data.allianceId || item.id),
        rank: 0,
        name: String(data.name || data.allianceId || item.id),
        score: Math.round((Number(data.score) || 0) * 10) / 10,
        earnedXp: Math.round((Number(data.earnedXp) || 0) * 10) / 10,
        lostXp: Math.round((Number(data.lostXp) || 0) * 10) / 10,
        activeUsers: Math.max(1, Math.trunc(Number(data.memberCount ?? data.activeUsers) || 1)),
      };
    }).filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((row, index) => ({ ...row, rank: index + 1 }));
    onChange(rows);
  }, (error) => {
    console.warn('[Alliance XP leaderboard] Listener failed:', error);
    onChange([]);
  });
}
