const { z } = require('zod');
const { db, FieldValue, HttpsError, secureCallable } = require('./security');
const { readXpStatistics } = require('./xpStatsRead');
const schema = z.object({ userId: z.string().regex(/^\d{1,20}$/) }).strict();
exports.getXpStatistics = secureCallable('getXpStatistics', schema, ({ uid, payload }) =>
  readXpStatistics({
    db, FieldValue, uid, playerId: payload.userId,
    error: (status, code) => new HttpsError(status === 404 ? 'not-found' : 'permission-denied', code),
  }), { max: 20, windowMs: 60_000 });

const { bakuWeekKey } = require('./xpEngine');
const { readAllianceXpRanking } = require('./xpAllianceRanking');
exports.getAllianceXpRanking = secureCallable('getAllianceXpRanking', z.object({}).strict(), async () => {
  const weekKey = bakuWeekKey();
  return { weekKey, rows: await readAllianceXpRanking(db, weekKey) };
}, { max: 20, windowMs: 60_000 });
