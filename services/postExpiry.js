const DAY = 86400000;
function publicationTimes(now = Date.now()) {
  return { createdAt: now, expiresAt: now + DAY };
}
function live(post, now = Date.now()) {
  return post?.moderationStatus === 'approved' && Number.isSafeInteger(post.expiresAt) && post.expiresAt > now;
}

async function removeOwnedMedia(snap, request) {
  const post = snap.data();
  const key = post.mediaPath;
  if (post.mediaStorage === 'r2' && /^[a-zA-Z0-9_-]+$/.test(post.userId) &&
      /^[a-zA-Z0-9_-]+$/.test(snap.id) && typeof key === 'string' &&
      key.startsWith('posts/' + post.userId + '/' + snap.id + '/') &&
      /^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9]+)?$/.test(key.split('/').slice(3).join('/'))) {
    const result = await request('DELETE', key);
    if (!result.ok && result.status !== 404) throw new Error('R2_DELETE_FAILED');
  }
}

async function expirePost(db, snap, now, request) {
  const post = snap.data();
  if (!Number.isSafeInteger(post.expiresAt) || post.expiresAt > now ||
      !Number.isSafeInteger(post.createdAt) || post.createdAt <= 0 ||
      post.createdAt + DAY > now) return false;
  // Claim this version before touching storage. A concurrent publication wins
  // if it committed first. Failed cleanup remains eligible for the next run.
  const ref = snap.ref;
  if (post.moderationStatus !== 'expired') {
    await ref.update({ moderationStatus: 'expired' }, { lastUpdateTime: snap.updateTime });
  }
  await removeOwnedMedia(snap, request);
  // Profile counters, post_likes and XP/view receipts outlive the content.
  for (const query of [ref.collection('media'),
    db.collection('post_comments').where('postId', '==', snap.id),
    db.collection('post_comment_likes').where('postId', '==', snap.id)]) {
    for (;;) {
      const page = await query.limit(250).get();
      if (!page.size) break;
      const batch = db.batch();
      page.docs.forEach(doc => batch.delete(doc.ref));
      await batch.commit();
      if (page.size < 250) break;
    }
  }
  await ref.delete();
  return true;
}
module.exports = { publicationTimes, live, removeOwnedMedia, expirePost };
