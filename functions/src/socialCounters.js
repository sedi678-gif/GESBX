const crypto = require('node:crypto');
const { onDocumentCreated, onDocumentDeleted } = require('firebase-functions/v2/firestore');
const { getFirestore } = require('firebase-admin/firestore');
const { FieldValue, operationDocId, writeXpLedger, storedXp } = require('./security');
const { calculateViewXp, isXpEnabled, bakuDayKey } = require('./xpEngine');

const db = getFirestore();

async function applyCounterEvent(eventId, userId, field, delta) {
  if (typeof userId !== 'string' || !userId || !['likesReceived', 'viewsReceived'].includes(field)) return;
  const eventRef = db.doc(`social_counter_events/${eventId}`);
  const userRef = db.doc(`users/${userId}`);
  await db.runTransaction(async (tx) => {
    const event = await tx.get(eventRef);
    if (event.exists) return;
    const user = await tx.get(userRef);
    if (user.exists) {
      const current = Math.max(0, Math.floor(Number(user.data()[field]) || 0));
      tx.update(userRef, { [field]: Math.max(0, current + delta), updatedAt: Date.now() });
    }
    tx.create(eventRef, { userId, field, delta, createdAt: Date.now() });
  });
}

const onLikeCreated = onDocumentCreated('post_likes/{likeId}', async (event) => {
  const like = event.data?.data();
  if (!like || like.countedByApi || typeof like.postId !== 'string') return;
  const post = await db.doc(`posts/${like.postId}`).get();
  if (!post.exists) return;
  await applyCounterEvent(`like-created-${event.id}`, post.data().userId, 'likesReceived', 1);
});

const onLikeDeleted = onDocumentDeleted('post_likes/{likeId}', async (event) => {
  const like = event.data?.data();
  if (!like || like.countedByApi || typeof like.postId !== 'string') return;
  let ownerId = like.ownerId;
  if (!ownerId) {
    const post = await db.doc(`posts/${like.postId}`).get();
    ownerId = post.exists ? post.data().userId : null;
  }
  await applyCounterEvent(`like-deleted-${event.id}`, ownerId, 'likesReceived', -1);
});

async function applyPostViewCount(dedupeId, postId, ownerId, dayKey) {
  const dedupeRef = db.doc('post_view_dedup/' + dedupeId);
  const postRef = db.doc('posts/' + postId);
  await db.runTransaction(async (tx) => {
    const [dedupeSnap, postSnap] = await Promise.all([tx.get(dedupeRef), tx.get(postRef)]);
    if (dedupeSnap.exists || !postSnap.exists) return;
    if (String(postSnap.data()?.userId || '') !== String(ownerId || '')) return;
    tx.create(dedupeRef, { postId, ownerId, dayKey, createdAt: FieldValue.serverTimestamp() });
    const views = Math.max(0, Math.floor(Number(postSnap.data()?.views) || 0));
    tx.update(postRef, { views: views + 1, lastViewMarker: dedupeId });
  });
}

async function awardPostViewXp(event, view) {
  const viewerUid = String(event.params.viewerAuthUid || '');
  const viewerId = String(view.viewerId || '');
  const postId = String(view.postId || '');
  if (!viewerUid || !/^\d{1,20}$/.test(viewerId) || !postId || viewerId === String(view.ownerId || '')) return;

  const eventTime = Date.parse(event.time || '');
  const now = Number.isFinite(eventTime) && eventTime > 0 ? eventTime : Date.now();
  const dayKey = bakuDayKey(now);
  const dedupeId = crypto.createHash('sha256').update(`${viewerUid}:${viewerId}:${postId}:${dayKey}`).digest('hex').slice(0, 48);
  const dedupeRef = db.doc('post_view_dedup/' + dedupeId);
  const rewardRef = db.doc('xp_view_rewards/' + dedupeId);
  const playerRef = db.doc('players/' + viewerId);
  const userRef = db.doc('users/' + viewerId);
  const postRef = db.doc('posts/' + postId);
  const counterRef = db.doc('xp_view_counters/' + viewerId + '_' + dayKey);
  const operationId = 'post_image_view_' + dedupeId;
  const ledgerRef = db.doc('xp_ledger/' + operationDocId(viewerUid, operationId));

  await db.runTransaction(async (tx) => {
    const [dedupeSnap, rewardSnap, playerSnap, userSnap, postSnap, counterSnap, ledgerSnap] = await Promise.all([
      tx.get(dedupeRef), tx.get(rewardRef), tx.get(playerRef), tx.get(userRef), tx.get(postRef), tx.get(counterRef), tx.get(ledgerRef),
    ]);
    if (dedupeSnap.exists || rewardSnap.exists || ledgerSnap.exists) return;
    if (!playerSnap.exists || !userSnap.exists || !postSnap.exists) return;
    const player = playerSnap.data() || {};
    const user = userSnap.data() || {};
    const post = postSnap.data() || {};
    if (player.firebaseUid !== viewerUid || user.firebaseUid !== viewerUid
      || player.frozen === true || player.banned === true
      || user.frozen === true || user.banned === true
      || !player.identityVerifiedAt
      || String(post.userId || '') !== String(view.ownerId || '')
      || post.moderationStatus !== 'approved' || post.mediaType !== 'image'
      || view.rewardEligible === false) return;

    const counter = counterSnap.exists ? counterSnap.data() || {} : {};
    const viewNumber = Math.max(0, Math.trunc(Number(counter.viewsCount) || 0)) + 1;
    const xpEnabled = isXpEnabled(player);
    const award = xpEnabled ? calculateViewXp(viewNumber) : 0;
    const xpAfter = storedXp(player) + award;
    const nextDailyXp = Math.round(((Number(counter.earnedXp) || 0) + award) * 10) / 10;
    const result = { xp: award, dailyViews: viewNumber, dailyXp: nextDailyXp, dayKey, mediaType: post.mediaType };

    tx.create(dedupeRef, { viewerId, viewerUid, postId, dayKey, createdAt: FieldValue.serverTimestamp() });
    tx.create(rewardRef, {
      viewerId, viewerUid, postId, ownerId: String(view.ownerId),
      dayKey, viewNumber, amount: award, reason: xpEnabled ? (award > 0 ? (post.mediaType === 'image' ? 'image_view' : 'video_view') : 'daily_view_cap') : 'xp_mode_disabled',
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.set(counterRef, {
      playerId: viewerId, dayKey, viewsCount: viewNumber,
      earnedXp: nextDailyXp, updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    if (award > 0) tx.update(playerRef, { updatedAt: now });
    writeXpLedger(tx, ledgerRef, {
      uid: viewerUid, playerId: viewerId,
      name: player.displayName || player.username || player.name || viewerId,
      allianceId: player.allianceId || '',
      allianceName: player.allianceName || '',
      operationId, type: 'image_view', amount: award,
      xpAfter, source: postId, result, now,
    });
  });
}

const onPostViewCreated = onDocumentCreated(
  { document: 'post_views/{viewerAuthUid}/views/{viewId}', retry: true },
  async (event) => {
  const view = event.data?.data();
  if (!view || view.viewerAuthUid !== event.params.viewerAuthUid) return;
  const eventTime = Date.parse(event.time || '');
  const eventDayKey = bakuDayKey(Number.isFinite(eventTime) && eventTime > 0 ? eventTime : Date.now());
  const dedupeId = crypto.createHash('sha256').update(`${event.params.viewerAuthUid}:${String(view.viewerId || '')}:${String(view.postId || '')}:${eventDayKey}`).digest('hex').slice(0, 48);
  await applyCounterEvent(`view-created-${dedupeId}`, view.ownerId, 'viewsReceived', 1);
  await applyPostViewCount(dedupeId, String(view.postId || ''), String(view.ownerId || ''), eventDayKey);
  await awardPostViewXp(event, view);
  },
);

module.exports = { onLikeCreated, onLikeDeleted, onPostViewCreated, applyCounterEvent };
