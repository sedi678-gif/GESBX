'use strict';
const { ApiError } = require('./apiSecurity');

// Called only after validating the Play verdict over the entire request body.
// Read both locks before any writes. Firestore retries concurrent claims.
async function claimDevice(tx, db, identity) {
  const { uid, deviceHash, installationHash } = identity;
  if (!uid || ![deviceHash, installationHash].every(value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value))) {
    throw new ApiError(403, 'DEVICE_PROOF_REQUIRED');
  }
  const refs = [db.doc('account_device_locks/android_' + deviceHash), db.doc('account_device_locks/install_' + installationHash)];
  const snaps = await Promise.all(refs.map(ref => tx.get(ref)));
  if (snaps.some(snap => snap.exists && snap.data().uid !== uid)) throw new ApiError(409, 'DEVICE_ALREADY_BOUND');
  snaps.forEach((snap, i) => {
    if (!snap.exists) tx.create(refs[i], { uid, createdAt: Date.now() });
  });
}
module.exports = { claimDevice };
