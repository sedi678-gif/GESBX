'use strict';
const { DAY_MS, bakuDayKey, roundXp, xpSource, emptySources, isXpEnabled } = require('./xpEngine');

function dayKeysFor(now) {
  const today = bakuDayKey(now);
  const start = Date.parse(today + 'T00:00:00Z');
  const days = Array.from({ length: 30 }, (_, i) => new Date(start - (29 - i) * DAY_MS).toISOString().slice(0, 10));
  const month = today.slice(0, 7);
  const monthDays = Array.from({ length: Number(today.slice(8)) }, (_, i) => month + '-' + String(i + 1).padStart(2, '0'));
  return { today, month, days, monthDays, keys: [...new Set([...days, ...monthDays])] };
}

function tallyHistory(ledger, rewards) {
  const sources = emptySources();
  const days = new Map();
  const seenPosts = new Set();
  let earned = 0, spent = 0, battleLost = 0;
  const add = (entry, type) => {
    const amount = roundXp(entry.amount);
    const source = xpSource(type);
    const gain = Math.max(0, amount), loss = Math.max(0, -amount);
    earned += gain; spent += loss;
    const battle = ['cards', 'match3'].includes(source) ? loss : 0;
    battleLost += battle;
    sources[source].earned += gain; sources[source].spent += loss;
    const stamp = typeof entry.createdAt?.toMillis === 'function' ? entry.createdAt.toMillis() : Number(entry.createdAt);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(entry.dayKey || '') ? entry.dayKey : stamp > 0 ? bakuDayKey(stamp) : '';
    if (!date) return;
    const d = days.get(date) || { earnedXp: 0, spentXp: 0, battleLostXp: 0, score: 0 };
    d.earnedXp += gain; d.spentXp += loss; d.battleLostXp += battle;
    d.score += Number.isFinite(entry.rankDelta) ? entry.rankDelta : source === 'boost' ? 0 : amount;
    days.set(date, d);
  };
  // Canonical ledger first; older post reward records fill only missing post IDs.
  for (const doc of ledger.docs) {
    const entry = doc.data();
    if (entry.type === 'post_create' && entry.source) {
      if (seenPosts.has(String(entry.source))) continue;
      seenPosts.add(String(entry.source));
    }
    add(entry, entry.type);
  }
  for (const doc of rewards.docs) {
    const entry = doc.data();
    const id = String(entry.postId || doc.id);
    if (seenPosts.has(id)) continue;
    seenPosts.add(id);
    add(entry, 'post_create');
  }
  for (const value of Object.values(sources)) {
    value.earned = roundXp(value.earned); value.spent = roundXp(value.spent);
  }
  return { earned: roundXp(earned), spent: roundXp(spent), battleLost: roundXp(battleLost), sources, days };
}

function readDay(date, data) {
  const earned = Math.max(0, roundXp(data.earnedXp ?? data.score));
  const spent = Math.max(0, roundXp(data.spentXp));
  const score = roundXp(data.score ?? earned);
  // Prior ledger writers did not track battleLostXp separately. Score excludes boosts.
  const battleLost = Math.max(0, roundXp(Math.max(Number(data.battleLostXp) || 0, earned - score)));
  return { date, xp: score, earned, spent, battleLost };
}
function sumDays(days, field) {
  return roundXp(days.reduce((n, d) => n + d[field], 0));
}

async function readXpStatistics({ db, FieldValue, uid, playerId, now = Date.now(), error }) {
  const playerRef = db.doc('players/' + playerId);
  const userRef = db.doc('users/' + playerId);
  const keys = dayKeysFor(now);
  return db.runTransaction(async tx => {
    const [p, u] = await Promise.all([tx.get(playerRef), tx.get(userRef)]);
    if (!p.exists || !u.exists) throw error(404, 'PROFILE_NOT_FOUND');
    const player = p.data(), user = u.data();
    if (player.firebaseUid !== uid || user.firebaseUid !== uid) throw error(403, 'PROFILE_OWNER_MISMATCH');
    if ([player, user].some(v => v.frozen || v.banned || v.deleted)) throw error(403, 'PROFILE_UNAVAILABLE');
    const current = await tx.getAll(...keys.keys.map(date => db.doc('xp_leaderboard_daily/' + date + '/entries/' + playerId)));
    let history;
    const sourceValues = Object.values(player.lifetimeXpSources || {});
    const sourceEarned = roundXp(sourceValues.reduce((sum, v) => sum + (Number(v.earned) || 0), 0));
    const sourceSpent = roundXp(sourceValues.reduce((sum, v) => sum + (Number(v.spent) || 0), 0));
    if (player.xpStatsVersion !== 1 || sourceEarned !== roundXp(player.lifetimeXpEarned) || sourceSpent !== roundXp(player.lifetimeXpSpent)) {
      // One-time migration; single-field indexes work without composite index deployment.
      const [ledger, rewards] = await Promise.all([
        tx.get(db.collection('xp_ledger').where('playerId', '==', playerId)),
        tx.get(db.collection('xp_post_rewards').where('userId', '==', playerId)),
      ]);
      history = tallyHistory(ledger, rewards);
    }
    const byDate = new Map(keys.keys.map((date, i) => {
      const snap = current[i];
      const historical = history?.days.get(date);
      // Prefer the journal during migration when the old projection is missing.
      const data = snap.exists ? snap.data() : (historical || {});
      if (!snap.exists && historical) {
        tx.set(snap.ref, { playerId, name: String(player.displayName || playerId).slice(0,64),
          dayKey: date, ...Object.fromEntries(Object.entries(historical).map(([k,v])=>[k,roundXp(v)])),
          updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      }
      return [date, readDay(date, data)];
    }));
    const lifetimeEarnedXp = history ? history.earned : roundXp(player.lifetimeXpEarned);
    const lifetimeSpentXp = history ? history.spent : roundXp(player.lifetimeXpSpent);
    const lifetimeBattleLostXp = history ? history.battleLost : roundXp(player.lifetimeBattleLostXp);
    const lifetimeSources = history ? history.sources : { ...emptySources(), ...player.lifetimeXpSources };
    if (history) tx.set(playerRef, {
      xpStatsVersion: 1, xpLifetimeVersion: 1, lifetimeXpEarned, lifetimeXpSpent, lifetimeBattleLostXp,
      lifetimeXpSources: lifetimeSources, lifetimeXpBackfilledAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    const days = keys.days.map(d => byDate.get(d));
    const month = keys.monthDays.map(d => byDate.get(d));
    const today = byDate.get(keys.today);
    return {
      playerId, todayKey: keys.today, monthKey: keys.month, periodDays: 30, calculatedAt: now,
      balanceXp: Math.max(0, roundXp(player.xp)), xpEnabled: isXpEnabled(player),
      dailyXp: today.xp, dailyEarnedXp: today.earned, dailyLostXp: today.battleLost,
      monthXp: sumDays(month, 'xp'), monthEarnedXp: sumDays(month, 'earned'), monthLostXp: sumDays(month, 'battleLost'),
      periodXp: sumDays(days, 'xp'), periodEarnedXp: sumDays(days, 'earned'), periodLostXp: sumDays(days, 'battleLost'),
      lifetimeEarnedXp, lifetimeSpentXp, lifetimeBattleLostXp, lifetimeSources, days,
    };
  });
}
module.exports = { dayKeysFor, readDay, tallyHistory, sumDays, readXpStatistics };
