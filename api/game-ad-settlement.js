const { timingSafeEqual } = require('node:crypto');
const { getAdminFirestore, FieldValue } = require('../services/firebaseAdmin');
const { isReceivedReport } = require('../functions/src/adWalletCredit');
const { weekDayKeys, createGameAdPools, bakuDayKey, addDays, weekKeyForDay } = require('../functions/src/gameAdPools');
module.exports = async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  const received = Buffer.from(String(req.headers.authorization || ''));
  const expected = Buffer.from('Bearer ' + (secret || ''));
  if (req.method !== 'GET') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  if (!secret || received.length !== expected.length || !timingSafeEqual(received, expected)) return res.status(401).json({ error: 'UNAUTHORIZED' });
  try {
    const db = getAdminFirestore();
    const pools = createGameAdPools(db, FieldValue);
    const today = bakuDayKey();
    const yesterday = addDays(today, -1);
    await pools.captureDay(yesterday);
    const configRef = db.doc('game_xp_snapshots/config_v2');
    const startDay = await db.runTransaction(async tx => {
      const snap = await tx.get(configRef);
      if (snap.exists) return snap.data().startDay;
      tx.create(configRef, { startDay: today, createdAt: FieldValue.serverTimestamp() });
      return today;
    });
    const closedWeek = addDays(weekKeyForDay(today), -7);
    // Only freeze the completed week close; never reconstruct a roster months later.
    if (today === weekKeyForDay(today) && closedWeek >= startDay) await pools.captureWeek(closedWeek);
    const reports = await db.collection('game_ad_revenue').where('status', '==', 'received').get();
    for (const report of reports.docs.filter(doc => isReceivedReport(doc.data()) && doc.id >= startDay && doc.id < today).sort((a,b)=>a.id.localeCompare(b.id)).slice(0,5)) {
      // A missed cron must not leave a received day waiting forever.
      await pools.captureDay(report.id);
      const result = await pools.settleDailyGamePlayerPool(report.id);
      if (result.status === 'processed' || result.status === 'already_processed') {
        await report.ref.set({status: 'settled', settledAt: FieldValue.serverTimestamp()}, {merge:true});
      }
    }
    const pending = await db.collection('weekly_alliance_pool').where('status', '==', 'open').get();
    let remaining = 4;
    for (const week of pending.docs.filter(doc=>doc.data().schemaVersion === 2 && doc.id <= closedWeek && doc.id >= startDay).sort((a,b) => a.id.localeCompare(b.id))) {
      if (!remaining) break;
      if (!(await db.doc('game_xp_snapshots/weekly_' + week.id).get()).exists) continue;
      const days = weekDayKeys(week.id);
      const logs = await db.getAll(...days.map(day => db.doc('game_ad_pool_logs/daily_' + day)));
      if (logs.every(log=>log.exists && log.data().status === 'processed' && log.data().schemaVersion === 2)) {
        await pools.settleWeeklyGameAlliancePool(week.id);
        remaining--;
      }
    }
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error('[game-ad-settlement]', error?.message || error);
    return res.status(500).json({ error: 'SETTLEMENT_RETRY_REQUIRED' });
  }
};
