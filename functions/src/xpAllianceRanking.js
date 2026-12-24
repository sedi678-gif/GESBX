'use strict';
const { bakuWeekKey, roundXp } = require('./xpEngine');

// Read the same weekly ledger projection for every viewer and use actual
// membership documents, never a handset-provided divisor.
async function readAllianceXpRanking(db, weekKey = bakuWeekKey()) {
  const entries = await db.collection('xp_leaderboard_weekly/' + weekKey + '/entries').get();
  if (!entries.size) return [];
  const docs = entries.docs.filter(doc => Number(doc.data().score) > 0);
  const refs = docs.map(doc => db.doc('alliances/' + doc.id));
  const alliances = refs.length ? await db.getAll(...refs) : [];
  return docs.flatMap((doc, i) => {
    const alliance = alliances[i];
    if (!alliance.exists) return [];
    const count = new Set((Array.isArray(alliance.data().members) ? alliance.data().members : []).map(String)).size;
    if (!count) return [];
    const row = doc.data();
    return [{ id: doc.id, name: String(alliance.data().name || row.name || doc.id),
      score: roundXp(Number(row.score) / count), rawScore: roundXp(row.score),
      earnedXp: roundXp(row.earnedXp), lostXp: roundXp(row.lostXp), activeUsers: count }];
  }).sort((a,b) => b.score-a.score || a.id.localeCompare(b.id)).map((row, i, all) => ({ ...row, rank: all.findIndex(item => item.score === row.score) + 1 }));
}
module.exports = { readAllianceXpRanking };
