'use strict';
const { createHash } = require('node:crypto');
const { bakuDayKey } = require('../functions/src/xpEngine');
const digest = key => createHash('sha256').update(key).digest('hex').slice(0,48);
const viewId = (viewer, post) => digest(JSON.stringify(['view-v2', String(viewer), String(post)]));

// Both API paths read the same markers inside their Firestore transaction.
// A view may precede XP eligibility (Reels), so the two markers stay independent.
async function readView(tx, db, uid, viewer, post, now) {
  const id = viewId(viewer, post);
  const ref = db.doc('post_view_dedup/' + id);
  const rewardRef = db.doc('xp_view_rewards/' + id);
  const [seen, paid] = await Promise.all([tx.get(ref), tx.get(rewardRef)]);
  const reward = paid.exists ? paid.data() : {};
  let counted = seen.exists;
  let rewarded = paid.exists;
  // Old posts live for 24 hours and may straddle Baku midnight.
  if (!rewarded && now < Date.parse('2026-12-27T00:00:00+04:00')) {
    const old = await Promise.all([now, now-86400000].map(async time => {
      const key = digest([uid,viewer,post,bakuDayKey(time)].join(':'));
      return Promise.all([tx.get(db.doc('social_counter_events/view-created-' + key)),
        tx.get(db.doc('xp_view_rewards/' + key))]);
    }));
    counted ||= old.some(([event]) => event.exists);
    rewarded ||= old.some(([,reward]) => reward.exists);
  }
  // A profile open can spend the XP entitlement before a qualified Reel.
  // Legacy receipts without source information stay closed.
  const canVerifyCreator = !rewarded || (paid.exists && reward.source !== 'reel'
    && !reward.creatorVerified && reward.mediaType === 'video');
  return {id, ref, rewardRef, counted, rewarded, canVerifyCreator, marked:seen.exists};
}

function countOnce(tx, db, FieldValue, state, viewerId, postId, ownerId, now) {
  if (state.marked) return;
  tx.create(state.ref, {viewerId, postId, ownerId, createdAt:FieldValue.serverTimestamp()});
  if (state.counted) return;
  tx.update(db.doc('posts/' + postId), { views:FieldValue.increment(1), lastViewMarker:state.id });
  tx.update(db.doc('users/' + ownerId), { viewsReceived:FieldValue.increment(1), updatedAt:now });
}
module.exports = {viewId, readView, countOnce};
