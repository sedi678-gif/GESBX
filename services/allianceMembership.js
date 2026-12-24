'use strict';
const { ApiError } = require('./apiSecurity');

const PLAYER_ID = /^\d{1,20}$/;
const ALLIANCE_ID = /^[A-Za-z0-9_-]{1,128}$/;
const REQUEST_TTL = 7 * 24 * 60 * 60 * 1000;
const RETRY_DELAY = 24 * 60 * 60 * 1000;
const membersOf = alliance => [...new Set((Array.isArray(alliance.members) ? alliance.members : []).map(String))];
const isManager = (alliance, playerId) => String(alliance.leaderId) === playerId ||
  (membersOf(alliance).includes(playerId) && (Array.isArray(alliance.assistantLeaderIds) ? alliance.assistantLeaderIds : []).map(String).includes(playerId));
const fail = (status, code) => { throw new ApiError(status, code); };

async function readLinkedPlayer(db, tx, playerId, expectedUid) {
  const playerRef = db.doc('players/' + playerId);
  const [playerSnap, userSnap] = await Promise.all([tx.get(playerRef), tx.get(db.doc('users/' + playerId))]);
  if (!playerSnap.exists || !userSnap.exists) fail(404, 'ALLIANCE_PROFILE_NOT_FOUND');
  const player = playerSnap.data(), user = userSnap.data();
  const uid = String(player.firebaseUid || '');
  const verifiedAt = typeof player.identityVerifiedAt?.toMillis === 'function' ? player.identityVerifiedAt.toMillis() : Number(player.identityVerifiedAt);
  if (!uid || user.firebaseUid !== uid || (expectedUid && uid !== expectedUid) || !(verifiedAt > 0)) fail(403, 'PROFILE_LINK_MISMATCH');
  if (user.banned === true || user.frozen === true || player.banned === true || player.frozen === true) fail(403, 'ACCOUNT_RESTRICTED');
  return { player, user, uid, playerRef };
}

async function checkBlock(db, tx, a, b) {
  if (a === b) return;
  const snaps = await Promise.all([tx.get(db.doc('blocks/' + a + '_' + b)), tx.get(db.doc('blocks/' + b + '_' + a))]);
  if (snaps.some(snap => snap.exists && snap.data()?.removed !== true)) fail(403, 'USER_BLOCKED');
}

function validateMembershipPayload(operation, payload) {
  const valid = payload && typeof payload === 'object' && !Array.isArray(payload) &&
    typeof payload.userId === 'string' && PLAYER_ID.test(payload.userId) &&
    typeof payload.allianceId === 'string' && ALLIANCE_ID.test(payload.allianceId);
  if (!valid) fail(400, 'INVALID_MEMBERSHIP_REQUEST');
  if (operation === 'request') {
    if (Object.keys(payload).some(key => !['userId', 'allianceId'].includes(key))) fail(400, 'INVALID_MEMBERSHIP_REQUEST');
  } else if (operation === 'invite' || operation === 'respond') {
    if (typeof payload.playerId !== 'string' || !PLAYER_ID.test(payload.playerId)) fail(400, 'INVALID_MEMBERSHIP_REQUEST');
    if (operation === 'invite' && Object.keys(payload).some(key => !['userId', 'allianceId', 'playerId'].includes(key))) fail(400, 'INVALID_MEMBERSHIP_REQUEST');
    if (operation === 'respond' && (typeof payload.version !== 'string' || !/^\d{1,16}$/.test(payload.version) || !['accept', 'reject', 'cancel'].includes(payload.decision) || Object.keys(payload).some(key => !['userId','allianceId','playerId','decision','version'].includes(key)))) fail(400, 'INVALID_MEMBERSHIP_REQUEST');
  } else fail(400, 'INVALID_MEMBERSHIP_REQUEST');
}

/** All writes, capacity checks and membership grants run in one Firestore transaction. */
async function changeAllianceMembership({ db, uid, operation, payload, operationId, now = Date.now() }) {
  validateMembershipPayload(operation, payload);
  const { userId, allianceId } = payload;
  const playerId = operation === 'request' ? userId : payload.playerId;
  const allianceRef = db.doc('alliances/' + allianceId);
  const requestRef = db.doc('alliance_membership_requests/' + allianceId + '_' + playerId);
  const operationRef = db.doc('operation_ledger/' + require('node:crypto').createHash('sha256').update(uid + ':allianceMembership:' + operationId).digest('hex').slice(0, 48));
  return db.runTransaction(async tx => {
    const [actor, allianceSnap, requestSnap, opSnap] = await Promise.all([
      readLinkedPlayer(db, tx, userId, uid), tx.get(allianceRef), tx.get(requestRef), tx.get(operationRef),
    ]);
    const fingerprint = JSON.stringify([operation, userId, allianceId, playerId, payload.decision || '', payload.version || '']);
    if (opSnap.exists) {
      if (opSnap.data().fingerprint !== fingerprint) fail(409, 'MEMBERSHIP_OPERATION_MISMATCH');
      return opSnap.data().result;
    }
    if (!allianceSnap.exists) fail(404, 'ALLIANCE_NOT_FOUND');
    const alliance = allianceSnap.data(), members = membersOf(alliance);
    const previous = requestSnap.exists ? requestSnap.data() : null;
    const result = (value) => {
      tx.create(operationRef, { authUid: uid, action: 'allianceMembership', fingerprint, result: value, createdAt: now });
      return value;
    };

    if (operation === 'request' || operation === 'invite') {
      if (operation === 'invite' && (actor.player.allianceId !== allianceId || !members.includes(userId) || playerId === userId)) fail(403, 'ALLIANCE_INVITE_NOT_ALLOWED');
      const target = playerId === userId ? actor : await readLinkedPlayer(db, tx, playerId);
      if (target.player.allianceId || members.includes(playerId)) fail(409, 'ALLIANCE_ALREADY_MEMBER');
      if (members.length >= 50) fail(409, 'ALLIANCE_FULL');
      await checkBlock(db, tx, playerId, operation === 'invite' ? userId : String(alliance.leaderId));
      if (previous?.status === 'pending' && previous.expiresAt > now) return result({ status: 'pending', kind: previous.kind, alreadyPending: true });
      if (previous?.status === 'rejected' && now - Number(previous.respondedAt || 0) < RETRY_DELAY) fail(409, 'ALLIANCE_REQUEST_COOLDOWN');
      const kind = operation === 'request' ? 'request' : 'invite';
      tx.set(requestRef, {
        allianceId, allianceName: String(alliance.name || 'İttifaq'), playerId,
        playerName: String(target.player.displayName || target.user.name || playerId),
        createdBy: userId, createdByName: String(actor.player.displayName || actor.user.name || userId),
        kind, status: 'pending', createdAt: now, expiresAt: now + REQUEST_TTL,
      });
      return result({ status: 'pending', kind, alreadyPending: false });
    }

    if (!previous) fail(404, 'MEMBERSHIP_REQUEST_NOT_FOUND');
    if (String(previous.createdAt) !== payload.version) fail(409, 'MEMBERSHIP_REQUEST_EXPIRED');
    const invitation = previous.kind === 'invite';
    const mayRespond = invitation ? userId === playerId : actor.player.allianceId === allianceId && isManager(alliance, userId);
    const mayCancel = previous.createdBy === userId;
    if (payload.decision === 'cancel' ? !mayCancel : !mayRespond) fail(403, 'MEMBERSHIP_RESPONSE_NOT_ALLOWED');
    if (previous.status !== 'pending') {
      const requestedStatus = { accept: 'accepted', reject: 'rejected', cancel: 'cancelled' }[payload.decision];
      if (previous.status !== requestedStatus) fail(409, 'MEMBERSHIP_ALREADY_RESOLVED');
      return result({ status: previous.status, kind: previous.kind });
    }
    if (previous.expiresAt <= now) fail(409, 'MEMBERSHIP_REQUEST_EXPIRED');
    const status = { accept: 'accepted', reject: 'rejected', cancel: 'cancelled' }[payload.decision];
    if (status === 'accepted') {
      const target = playerId === userId ? actor : await readLinkedPlayer(db, tx, playerId);
      if (target.player.allianceId || members.includes(playerId)) fail(409, 'ALLIANCE_ALREADY_MEMBER');
      if (members.length >= 50) fail(409, 'ALLIANCE_FULL');
      // An invitation ceases to authorize membership when its sender leaves.
      if (invitation) {
        const inviter = await readLinkedPlayer(db, tx, previous.createdBy);
        if (inviter.player.allianceId !== allianceId || !members.includes(previous.createdBy)) fail(409, 'ALLIANCE_INVITE_NO_LONGER_VALID');
      }
      await checkBlock(db, tx, playerId, invitation ? previous.createdBy : userId);
      const updatedMembers = [...members, playerId];
      // Legacy castle score is independent of the XP ledger/weekly payout score.
      const score = (Number(alliance.score) || 50) + 15;
      tx.update(allianceRef, { members: updatedMembers, score });
      tx.set(db.doc('alliance_members/' + allianceId + '/members/' + target.uid), { playerId, createdAt: now });
      tx.update(target.playerRef, { allianceId, allianceName: String(alliance.name || ''), isLeader: false, score, updatedAt: now });
      tx.set(db.doc('public_players/' + playerId), { allianceId, allianceName: String(alliance.name || ''), isLeader: false, score, updatedAt: now }, { merge: true });
    }
    tx.update(requestRef, { status, respondedBy: userId, respondedAt: now });
    return result({ status, kind: previous.kind });
  });
}
module.exports = { changeAllianceMembership, validateMembershipPayload };
