const { z } = require('zod');
const { FieldValue } = require('firebase-admin/firestore');
const { db, HttpsError, secureCallable } = require('./security');

// Destructive operations are centralized in the account-lifecycle API. Old
// clients must use that endpoint so funds and recent-auth checks cannot be bypassed.
async function deleteOwnAccount() {
  throw new HttpsError('failed-precondition', 'Hesabı silmək üçün tətbiqi yeniləyin və Ayarlar bölməsindən istifadə edin.');
}

async function setOwnFreezeStatus({ uid, payload }) {
  const profiles = await db.collection('users').where('firebaseUid', '==', uid).limit(2).get();
  if (profiles.size !== 1) throw new HttpsError('not-found', 'İstifadəçi profili tapılmadı.');
  const profile = profiles.docs[0];
  if (profile.id === '98') throw new HttpsError('permission-denied', 'Admin hesabı dondurula bilməz.');
  const data = profile.data() || {};
  if (data.banned || (data.frozen && data.frozenBy !== 'self') || data.deletionPending) throw new HttpsError('permission-denied', 'Hesab məhdudlaşdırılıb.');
  const now = Date.now();
  const batch = db.batch();
  batch.set(profile.ref, {
    frozen: payload.frozen,
    frozenAt: payload.frozen ? now : null,
    ...(payload.frozen ? { frozenBy: 'self' } : { frozenBy: FieldValue.delete(), unfrozenAt: now }),
    updatedAt: now,
  }, { merge: true });
  batch.set(db.doc(`players/${profile.id}`), { frozen: payload.frozen, updatedAt: now }, { merge: true });
  await batch.commit();
  return { frozen: payload.frozen };
}

exports.setOwnFreezeStatus = secureCallable(
  'setOwnFreezeStatus', z.object({ frozen: z.boolean() }).strict(), setOwnFreezeStatus,
  { max: 5, windowMs: 60_000 },
);

exports.deleteOwnAccount = secureCallable(
  'deleteOwnAccount', z.object({}).strict(), deleteOwnAccount, { max: 3, windowMs: 60_000 },
);
