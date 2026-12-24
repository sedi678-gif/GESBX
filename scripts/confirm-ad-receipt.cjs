// Run ONLY with authorized Firebase Admin credentials after reconciling
// the provider's actual bank receipt, separately for each advertising pool.
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { isReceivedReport } = require('../functions/src/adWalletCredit');
const { bakuDayKey } = require('../functions/src/gameAdPools');
async function main() {
  const [kind, period, amountText, reference, receivedDate, confirm] = process.argv.slice(2);
  const day = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  const month = /^\d{4}-(0[1-9]|1[0-2])$/;
  if (!['game','shorts'].includes(kind) || !(kind === 'game' ? day : month).test(period || '') || confirm !== '--confirm') {
    throw new Error('Usage: node scripts/confirm-ad-receipt.cjs game|shorts YYYY-MM[-DD] amountAZN paymentReference receivedISO --confirm');
  }
  if (!/^\d+(\.\d{1,4})?$/.test(amountText || '')) throw new Error('Invalid AZN amount');
  if (kind === 'game' ? period >= bakuDayKey() : period >= bakuDayKey().slice(0,7)) throw new Error('Period still open');
  const report = { schemaVersion:2, status:'received', currency:'AZN', totalRevenueAmount:Number(amountText),
    paymentReference:reference, receivedAt:Date.parse(receivedDate) };
  if (!isReceivedReport(report)) throw new Error('Receipt not valid or not yet received');
  initializeApp({ credential:applicationDefault(), projectId:'gesbx-c4312' });
  const db = getFirestore();
  const ref = db.doc((kind === 'game' ? 'game_ad_revenue/' : 'creator_ad_revenue/') + period);
  await db.runTransaction(async tx => {
    const old = await tx.get(ref);
    if (old.exists && ['received','settled','ready'].includes(old.data().status)) throw new Error('Existing report; reconcile manually, never overwrite a payment');
    if (kind === 'game') {
      const [snapshot, config] = await Promise.all([tx.get(db.doc('game_xp_snapshots/daily_' + period)), tx.get(db.doc('game_xp_snapshots/config_v2'))]);
      if (!snapshot.exists || !config.exists || period < config.data().startDay) throw new Error('No eligible frozen XP snapshot for this day');
    }
    tx.set(ref, {...report, confirmedAt:FieldValue.serverTimestamp()}, {merge:true});
  });
  console.log('Provider receipt confirmed. Scheduled settlement will verify and release approved earnings.');
}
main().catch(error=>{ console.error(error.message); process.exitCode=1; });
