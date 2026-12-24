'use strict';
const { createHash } = require('node:crypto');
const SCALE = 10000;

// A provider report is not cash. Only a reconciled, received AZN payment
// can release earnings. This version deliberately ignores old "ready" reports.
function isReceivedReport(report, now = Date.now()) {
  const receivedAt = Number(report?.receivedAt);
  return report?.status === 'received' && report.schemaVersion === 2
    && report.currency === 'AZN' && typeof report.paymentReference === 'string'
    && report.paymentReference.trim().length >= 4
    && Number.isFinite(receivedAt) && receivedAt > 0 && receivedAt <= now
    && typeof report.totalRevenueAmount === 'number'
    && Number.isFinite(report.totalRevenueAmount) && report.totalRevenueAmount >= 0;
}

// The existing AZN wallet stores whole manat. Preserve all fractional
// earnings privately until they add up to a whole manat, rather than rounding away money.
function splitCredit(balance, remainder, amountUnits) {
  if (![balance, remainder, amountUnits].every(n => Number.isSafeInteger(n) && n >= 0)
      || remainder >= SCALE || !Number.isSafeInteger(remainder + amountUnits)) throw new Error('Invalid wallet units');
  const total = remainder + amountUnits;
  const next = balance + Math.floor(total / SCALE);
  if (!Number.isSafeInteger(next)) throw new Error('Wallet limit exceeded');
  return { balance: next, remainder: total % SCALE, released: next - balance };
}

async function creditAdWallet({ db, FieldValue, playerId, authUid, source, amountUnits, legacyRef }) {
  const ledgerId = createHash('sha256').update('ad-v2:' + source + ':' + playerId).digest('hex');
  const ledger = db.doc('wallet_ledger/' + ledgerId);
  const player = db.doc('players/' + playerId);
  const user = db.doc('users/' + playerId);
  const remainder = db.doc('ad_wallet_remainders/' + playerId);
  return db.runTransaction(async tx => {
    const [entry, p, u, r, legacy] = await Promise.all([
      tx.get(ledger), tx.get(player), tx.get(user), tx.get(remainder),
      legacyRef ? tx.get(legacyRef) : Promise.resolve(null),
    ]);
    if (entry.exists) {
      if (entry.data().amountUnits !== amountUnits || entry.data().authUid !== authUid) throw new Error('Ad wallet payout changed');
      return amountUnits;
    }
    if (legacy?.exists) throw new Error('Legacy payout exists; reconcile manually before retrying');
    if (!p.exists || !u.exists || !authUid || p.data().firebaseUid !== authUid
        || u.data().firebaseUid !== authUid || !p.data().identityVerifiedAt) throw new Error('Unverified wallet owner');
    if (p.data().banned || u.data().banned || p.data().frozen || u.data().frozen) throw new Error('Restricted wallet owner');
    if (r.exists && r.data().authUid !== authUid) throw new Error('Wallet remainder owner mismatch');
    const next = splitCredit(Number(p.data().manat ?? p.data().coins ?? 0), Number(r.data()?.units ?? 0), amountUnits);
    tx.set(player, { manat: next.balance, coins: next.balance, updatedAt: Date.now() }, { merge: true });
    tx.set(remainder, { authUid, units: next.remainder, updatedAt: FieldValue.serverTimestamp() });
    tx.create(ledger, { playerId, authUid, type: 'ad_revenue_credit', currency: 'AZN',
      source, amount: amountUnits / SCALE, amountUnits, releasedManat: next.released,
      balanceAfter: next.balance, createdAt: FieldValue.serverTimestamp() });
    return amountUnits;
  });
}
module.exports = { isReceivedReport, splitCredit, creditAdWallet };
