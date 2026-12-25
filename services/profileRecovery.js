'use strict';
const { ApiError } = require('./apiSecurity');
const isNumeric = id => /^\d{1,20}$/.test(String(id));

// This operation is read-only. A profile can only be returned for the
// authenticated Firebase UID; missing or conflicting records must never
// cause a new profile to be allocated.
async function readOwnProfile(db, uid) {
  const users = await db.collection('users').where('firebaseUid', '==', uid).limit(3).get();
  const records = users.docs.filter(doc => isNumeric(doc.id));
  if (records.length > 1) throw new ApiError(409, 'PROFILE_ID_MISMATCH');
  if (records.length === 0) {
    const players = await db.collection('players').where('firebaseUid', '==', uid).limit(3).get();
    if (!players.empty || !users.empty) throw new ApiError(409, 'PROFILE_REPAIR_REQUIRED');
    return { status: 'missing' };
  }
  const record = records[0];
  const data = record.data();
  if (data.firebaseUid !== uid) throw new ApiError(403, 'PROFILE_OWNER_MISMATCH');
  if (data.banned === true) throw new ApiError(403, 'ACCOUNT_RESTRICTED');
  const privateProfile = await db.doc('private_user_profiles/' + uid).get();
  const privateData = privateProfile.exists ? privateProfile.data() : {};
  const profile = { id: record.id, firebaseUid: uid };
  for (const field of ['name','surname','handle','gender','avatar','bannerImage','bannerGradient','bio','allianceName','role','displayName']) {
    if (typeof data[field] === 'string') profile[field] = data[field];
  }
  profile.birthDate = typeof privateData.birthDate === 'string' ? privateData.birthDate : (typeof data.birthDate === 'string' ? data.birthDate : '');
  if (typeof data.createdAt === 'number') profile.createdAt = data.createdAt;
  return { status: 'found', profile };
}
module.exports = { readOwnProfile };
