import { collection, limit, onSnapshot, orderBy, query, type Unsubscribe } from 'firebase/firestore';
import { db } from '@/firebase';
import { readServerXp } from '@/app/lib/xpReadService';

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
  onChange: (rows: XpLeaderboardRow[]) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  const entries = collection(db, 'xp_leaderboard_daily', dayKey, 'entries');
  const ranked = query(entries, orderBy('score', 'desc'), limit(100));
  return onSnapshot(ranked, (snapshot) => {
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
      .map((row, index, all) => ({ ...row, rank: all.findIndex(item => item.score === row.score) + 1 }));
    onChange(rows);
  }, (error) => {
    console.warn('[XP leaderboard] Listener failed:', error);
    onError?.(error);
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
  onChange: (rows: AllianceXpLeaderboardRow[]) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  const entries = collection(db, 'xp_leaderboard_weekly', weekKey, 'entries');
  let active = true;
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inFlight = false;
  let pending = false;
  const refresh = async () => {
    if (!active || inFlight) { pending = true; return; }
    inFlight = true;
    pending = false;
    last = Date.now();
    try {
      const result = await readServerXp<Record<string, never>, { weekKey: string; rows: AllianceXpLeaderboardRow[] }>(
        'getAllianceXpRanking', '/api/xp?action=getAllianceXpRanking', {},
      );
      if (active && result.weekKey === weekKey) onChange(result.rows);
    } catch (error) {
      console.warn('[Alliance XP leaderboard] Server ranking failed:', error);
      if (active) onError?.(error);
    } finally {
      inFlight = false;
      if (pending && active) schedule();
    }
  };
  const schedule = () => {
    if (!active || timer) return;
    timer = setTimeout(() => { timer = null; void refresh(); }, Math.max(0, 10000 - (Date.now() - last)));
  };
  const unsub = onSnapshot(entries, schedule, error => {
    console.warn('[Alliance XP leaderboard] Listener failed:', error);
    schedule();
  });
  // Membership can change without XP writes. Refresh on return to the app.
  const onVisible = () => { if (document.visibilityState === 'visible') schedule(); };
  document.addEventListener('visibilitychange', onVisible);
  return () => { active = false; unsub(); if (timer) clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
}
