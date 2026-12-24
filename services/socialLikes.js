const { live, removeOwnedMedia } = require('./postExpiry');
const { r2Request } = require('./r2Storage');
const { getUserPreferences, notificationAllowed } = require('./settingsPolicy');
const crypto = require('node:crypto');
const {
  ApiError,
  applyCors,
  getAdminAuth,
  getAdminFirestore,
  header,
  sendJson,
} = require('./apiSecurity');

const commentLikesCache = new Map();
const COMMENT_LIKES_CACHE_TTL_MS = 5_000;

module.exports = async function socialLikes(req, res) {
  if (applyCors(req, res, 'GET, POST, OPTIONS')) return;

  if (req.method === 'GET') {
    try {
      const match = header(req, 'authorization').match(/^Bearer\s+(.+)$/i);
      if (!match) throw new ApiError(401, 'AUTH_REQUIRED');
      let identity;
      try {
        identity = await getAdminAuth().verifyIdToken(match[1], true);
      } catch (error) {
        const code = error?.code || '';
        if (code === 'FIREBASE_SERVICE_ACCOUNT_MISSING'
          || code === 'FIREBASE_SERVICE_ACCOUNT_INVALID'
          || code === 'FIREBASE_SERVICE_ACCOUNT_PROJECT_MISMATCH') throw new ApiError(503, code);
        throw new ApiError(401, 'AUTH_TOKEN_INVALID');
      }
      const publicProfileId = String(req.query?.profileId || '').trim();
      if (!identity?.uid || (identity.firebase?.sign_in_provider === 'anonymous' && !publicProfileId)) {
        throw new ApiError(401, 'REGISTERED_ACCOUNT_REQUIRED');
      }
      const db = getAdminFirestore();
      if (publicProfileId) {
        // Comment records created by older app versions may store the Firebase
        // Auth UID in userId, while public profile documents use the generated
        // numeric profile ID. Resolve both forms so legacy authors still get
        // their actual profile avatar.
        // Numeric public profile IDs normally resolve directly. Only run the
        // legacy Firebase-UID fallback queries when both direct documents are
        // missing; doing all four reads on every profile lookup wasted quota.
        const [publicProfileSnap, playerProfileSnap] = await Promise.all([
          db.doc(`users/${publicProfileId}`).get(),
          db.doc(`players/${publicProfileId}`).get(),
        ]);
        let uidUserRaw = {};
        let uidPlayerRaw = {};
        let usersByUidSnap = null;
        let playersByUidSnap = null;
        if (!publicProfileSnap.exists && !playerProfileSnap.exists) {
          [usersByUidSnap, playersByUidSnap] = await Promise.all([
            db.collection('users').where('firebaseUid', '==', publicProfileId).limit(1).get(),
            db.collection('players').where('firebaseUid', '==', publicProfileId).limit(1).get(),
          ]);
          uidUserRaw = usersByUidSnap.empty ? {} : (usersByUidSnap.docs[0].data() || {});
          uidPlayerRaw = playersByUidSnap.empty ? {} : (playersByUidSnap.docs[0].data() || {});
        }
        if (!publicProfileSnap.exists && !playerProfileSnap.exists
          && (!usersByUidSnap || usersByUidSnap.empty) && (!playersByUidSnap || playersByUidSnap.empty)) {
          throw new ApiError(404, 'PROFILE_NOT_FOUND');
        }
        const raw = publicProfileSnap.exists ? (publicProfileSnap.data() || {}) : uidUserRaw;
        const playerRaw = playerProfileSnap.exists ? (playerProfileSnap.data() || {}) : uidPlayerRaw;
        const profile = {
          name: String(raw.name || uidUserRaw.name || playerRaw.name || uidPlayerRaw.name || ''),
          surname: String(raw.surname || uidUserRaw.surname || playerRaw.surname || uidPlayerRaw.surname || ''),
          handle: String(raw.handle || uidUserRaw.handle || playerRaw.handle || uidPlayerRaw.handle || ''),
          gender: String(raw.gender || uidUserRaw.gender || playerRaw.gender || uidPlayerRaw.gender || ''),
          avatar: String(raw.avatar || raw.photoURL || raw.photoUrl || uidUserRaw.avatar || uidUserRaw.photoURL || uidUserRaw.photoUrl || playerRaw.avatar || playerRaw.photoURL || playerRaw.photoUrl || playerRaw.userAvatar || uidPlayerRaw.avatar || uidPlayerRaw.photoURL || uidPlayerRaw.photoUrl || uidPlayerRaw.userAvatar || ''),
          region: String(raw.region || ''),
          bio: String(raw.bio || ''),
          bannerGradient: String(raw.bannerGradient || ''),
          bannerImage: String(raw.bannerImage || ''),
          vipTier: ['gold', 'platinum'].includes(raw.vipTier) ? raw.vipTier : 'none',
          vipExpiresAt: Number(raw.vipExpiresAt) || 0,
          equippedCosmetics: raw.equippedCosmetics || null,
          frozen: Boolean(raw.frozen),
          banned: Boolean(raw.banned),
          likesReceived: Math.max(0, Math.floor(Number(raw.likesReceived) || 0)),
          viewsReceived: Math.max(0, Math.floor(Number(raw.viewsReceived) || 0)),
        };
        return sendJson(res, 200, { profile });
      }

      const profileId = String(req.query?.userId || '').trim();
      const postId = String(req.query?.postId || '').trim();
      if (!profileId || !postId) throw new ApiError(400, 'LIKE_FIELDS_INVALID');
      const profile = await db.doc(`users/${profileId}`).get();
      if (!profile.exists || profile.data().firebaseUid !== identity.uid) {
        throw new ApiError(403, 'PROFILE_ACCOUNT_MISMATCH');
      }
      const cacheKey = profileId + ':' + postId;
      const cachedLikes = commentLikesCache.get(cacheKey);
      if (cachedLikes && cachedLikes.expiresAt > Date.now()) {
        return sendJson(res, 200, { likes: cachedLikes.value });
      }
      // Return an explicit zero-state for every comment. This prevents the
      // client from treating a missing map entry as an authoritative unlike
      // when a comment currently has no likes.
      const [commentsSnap, likesSnap] = await Promise.all([
        db.collection('post_comments').where('postId', '==', postId).limit(300).get(),
        db.collection('post_comment_likes').where('postId', '==', postId).limit(1500).get(),
      ]);
      const likes = {};
      commentsSnap.forEach((item) => {
        likes[item.id] = { count: 0, liked: false };
      });
      likesSnap.forEach((item) => {
        const data = item.data();
        const commentId = String(data.commentId || '');
        if (!commentId) return;
        const entry = likes[commentId] || { count: 0, liked: false };
        entry.count += 1;
        if (data.userId === profileId) entry.liked = true;
        likes[commentId] = entry;
      });
      if (commentLikesCache.size >= 200) {
        for (const [key, entry] of commentLikesCache) {
          if (entry.expiresAt <= Date.now() || commentLikesCache.size >= 150) commentLikesCache.delete(key);
        }
      }
      commentLikesCache.set(cacheKey, { value: likes, expiresAt: Date.now() + COMMENT_LIKES_CACHE_TTL_MS });
      return sendJson(res, 200, { likes });
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 500;
      const code = error instanceof ApiError ? error.code : 'SOCIAL_LIKE_FAILED';
      if (status >= 500) console.error('Social like read API failed:', error?.message || error);
      return sendJson(res, status, { error: code });
    }
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  }

  try {
    const match = header(req, 'authorization').match(/^Bearer\s+(.+)$/i);
    if (!match) throw new ApiError(401, 'AUTH_REQUIRED');

    let identity;
    try {
      identity = await getAdminAuth().verifyIdToken(match[1], true);
    } catch (error) {
      const code = error?.code || '';
      if (code === 'FIREBASE_SERVICE_ACCOUNT_MISSING'
        || code === 'FIREBASE_SERVICE_ACCOUNT_INVALID'
        || code === 'FIREBASE_SERVICE_ACCOUNT_PROJECT_MISMATCH') {
        throw new ApiError(503, code);
      }
      throw new ApiError(401, 'AUTH_TOKEN_INVALID');
    }
    if (!identity?.uid) {
      throw new ApiError(401, 'AUTH_REQUIRED');
    }
    // The exact users/{profileId}.firebaseUid ownership check below remains
    // mandatory, so anonymous sessions cannot act on another user's profile.

    const body = req.body || {};
    const profileId = String(body.userId || '').trim();
    const kind = String(body.kind || '');
    const targetId = String(body.targetId || '').trim();
    if (!profileId || !['post', 'comment', 'comment-create', 'post-delete', 'comment-edit', 'comment-delete', 'comment-report', 'comment-feature', 'likes-recount'].includes(kind)
      || (!['comment-create', 'likes-recount'].includes(kind) && !targetId)) {
      throw new ApiError(400, 'LIKE_FIELDS_INVALID');
    }

    const db = getAdminFirestore();
    const profile = await db.doc(`users/${profileId}`).get();
    if (!profile.exists || profile.data().firebaseUid !== identity.uid) {
      throw new ApiError(403, 'PROFILE_ACCOUNT_MISMATCH');
    }

    if (kind === 'likes-recount') {
      // Repair missing historical totals once, without replacing an older,
      // higher total or racing a live like/unlike transaction.
      const likesReceived = await db.runTransaction(async tx => {
        const user = await tx.get(profile.ref);
        const existing = Math.max(0, Number(user.data()?.likesReceived) || 0);
        if (user.data()?.likesHistoryChecked) return existing;
        const history = await tx.get(db.collection('post_likes').where('ownerId', '==', profileId).count());
        const total = Math.max(existing, history.data().count);
        tx.update(profile.ref, { likesReceived: total, likesHistoryChecked: true, likesReceivedUpdatedAt: Date.now() });
        return total;
      });
      return sendJson(res, 200, { likesReceived });
    }

    if (kind === 'post-delete') {
      const postRef = db.doc(`posts/${targetId}`);
      const postSnap = await postRef.get();
      if (!postSnap.exists) throw new ApiError(404, 'POST_NOT_FOUND');
      // Only authenticated super-admin profile ID 98 can delete another user's post.
      const isSuperAdmin = profileId === '98';
      if (String(postSnap.data().userId || '') !== profileId && !isSuperAdmin) {
        throw new ApiError(403, 'POST_OWNER_REQUIRED');
      }

      await removeOwnedMedia(postSnap, r2Request);
      const [commentsSnap, commentLikesSnap, mediaSnap] = await Promise.all([
        db.collection('post_comments').where('postId', '==', targetId).get(),
        db.collection('post_comment_likes').where('postId', '==', targetId).get(),
        postRef.collection('media').get(),
      ]);
      // Keep post_likes as durable engagement history. Profile likesReceived
      // is an account-level total and must not disappear when a 24h post expires
      // or its owner manually deletes the post.
      const refs = [
        ...commentsSnap.docs.map((item) => item.ref),
        ...commentLikesSnap.docs.map((item) => item.ref),
        ...mediaSnap.docs.map((item) => item.ref),
        postRef,
      ];
      for (let offset = 0; offset < refs.length; offset += 450) {
        const batch = db.batch();
        refs.slice(offset, offset + 450).forEach((ref) => batch.delete(ref));
        await batch.commit();
      }
      return sendJson(res, 200, { success: true });
    }

    if (kind === 'comment-feature') {
      const commentRef = db.doc(`post_comments/${targetId}`);
      const selected = body.selected === true || body.selected === 'true';
      await db.runTransaction(async (tx) => {
        const commentSnap = await tx.get(commentRef);
        if (!commentSnap.exists) throw new ApiError(404, 'COMMENT_NOT_FOUND');
        const comment = commentSnap.data() || {};
        if (comment.parentCommentId) throw new ApiError(400, 'COMMENT_FEATURE_ROOT_ONLY');
        const postRef = db.doc(`posts/${String(comment.postId || '')}`);
        const postSnap = await tx.get(postRef);
        if (!postSnap.exists) throw new ApiError(404, 'POST_NOT_FOUND');
        if (String(postSnap.data()?.userId || '') !== profileId) {
          throw new ApiError(403, 'POST_OWNER_REQUIRED');
        }
        tx.update(commentRef, { authorSelected: selected, authorSelectedAt: selected ? Date.now() : null });
      });
      return sendJson(res, 200, { success: true, selected });
    }

    if (kind === 'comment-edit' || kind === 'comment-delete') {
      const commentRef = db.doc(`post_comments/${targetId}`);
      const commentSnap = await commentRef.get();
      if (!commentSnap.exists) throw new ApiError(404, 'COMMENT_NOT_FOUND');
      if (String(commentSnap.data().userId || '') !== profileId) throw new ApiError(403, 'COMMENT_OWNER_REQUIRED');
      if (kind === 'comment-edit') {
        const text = String(body.text || '').trim();
        if (!text || text.length > 500) throw new ApiError(400, 'COMMENT_FIELDS_INVALID');
        await commentRef.update({ text, editedAt: Date.now() });
      } else {
        const [likesSnap, repliesSnap] = await Promise.all([
          db.collection('post_comment_likes').where('commentId', '==', targetId).get(),
          db.collection('post_comments').where('parentCommentId', '==', targetId).get(),
        ]);
        const refs = [...likesSnap.docs.map((item) => item.ref), ...repliesSnap.docs.map((item) => item.ref), commentRef];
        const batch = db.batch();
        refs.forEach((ref) => batch.delete(ref));
        await batch.commit();
      }
      return sendJson(res, 200, { success: true });
    }

    if (kind === 'comment-report') {
      const commentRef = db.doc(`post_comments/${targetId}`);
      const commentSnap = await commentRef.get();
      if (!commentSnap.exists) throw new ApiError(404, 'COMMENT_NOT_FOUND');
      const reason = String(body.reason || '').trim();
      if (!reason || reason.length > 500) throw new ApiError(400, 'REPORT_FIELDS_INVALID');
      await db.collection('reports').add({
        reporterId: profileId,
        targetUserId: String(commentSnap.data().userId || ''),
        targetPostId: String(commentSnap.data().postId || ''),
        targetCommentId: targetId,
        reason,
        type: 'comment',
        createdAt: Date.now(),
        status: 'pending',
      });
      return sendJson(res, 200, { success: true });
    }

    // Şərh və cavabları Admin SDK ilə yaz: mobil/web klientin Firestore
    // yazma icazəsi və köhnə sessiya uyğunsuzluğu şərh göndərilməsini bloklamasın.
    if (kind === 'comment-create') {
      const postId = String(body.postId || '').trim();
      const commentText = String(body.text || '').trim();
      const parentCommentId = String(body.parentCommentId || '').trim();
      if (!postId || !commentText || commentText.length > 500) {
        throw new ApiError(400, 'COMMENT_FIELDS_INVALID');
      }
      const postRef = db.doc(`posts/${postId}`);
      const parentRef = parentCommentId ? db.doc(`post_comments/${parentCommentId}`) : null;
      const commentRef = db.collection('post_comments').doc();
      const targetProfileId = await db.runTransaction(async (tx) => {
        const postSnap = await tx.get(postRef);
        if (!live(postSnap.data())) throw new ApiError(404, 'POST_NOT_FOUND');
        let notificationTarget = String(postSnap.data()?.userId || '');
        if (parentRef) {
          const parentSnap = await tx.get(parentRef);
          if (!parentSnap.exists || String(parentSnap.data().postId || '') !== postId) {
            throw new ApiError(404, 'PARENT_COMMENT_NOT_FOUND');
          }
          notificationTarget = String(parentSnap.data()?.userId || notificationTarget);
        }
        tx.create(commentRef, {
          postId,
          userId: profileId,
          userName: String(body.userName || profile.data().name || 'İstifadəçi').trim().slice(0, 100) || 'İstifadəçi',
          userAvatar: String(body.userAvatar || profile.data().avatar || '').slice(0, 2000),
          text: commentText,
          ...(parentCommentId ? { parentCommentId } : {}),
          createdAt: Date.now(),
        });
        return notificationTarget;
      });
      return sendJson(res, 200, { success: true, commentId: commentRef.id, targetProfileId });
    }

    if (kind === 'post') {
      const result = await db.runTransaction(async (tx) => {
        const postRef = db.doc(`posts/${targetId}`);
        const likeRef = db.doc(`post_likes/${targetId}_${profileId}`);
        const [postSnap, likeSnap] = await Promise.all([tx.get(postRef), tx.get(likeRef)]);
        if (!live(postSnap.data())) throw new ApiError(404, 'POST_NOT_FOUND');
        const post = postSnap.data() || {};
        const likes = Math.max(0, Number(post.likes) || 0);
        const ownerId = String(post.userId || '');
        if (!ownerId) throw new ApiError(400, 'POST_OWNER_MISSING');
        const ownerRef = db.doc(`users/${ownerId}`);
        const ownerSnap = await tx.get(ownerRef);
        const ownerLikes = Math.max(0, Number(ownerSnap.data()?.likesReceived) || 0);
        if (likeSnap.exists) {
          // İkinci toxunuş mövcud post bəyənməsini ləğv edir.
          tx.delete(likeRef);
          tx.update(ownerRef, { likesReceived: Math.max(0, ownerLikes - 1), likesReceivedUpdatedAt: Date.now() });
          const nextLikes = Math.max(0, likes - 1);
          tx.update(postRef, { likes: nextLikes });
          return { liked: false, likes: nextLikes, alreadyLiked: false };
        }

        tx.create(likeRef, {
          countedByApi: true,
          postId: targetId,
          userId: profileId,
          ownerId,
          createdAt: Date.now(),
        });
        tx.update(postRef, { likes: likes + 1, lastLikedBy: profileId });
        // Profilin ümumi bəyənmə sayı post silindikdə və 24 saat bitdikdə də qalır.
        tx.set(ownerRef, {
          likesReceived: ownerLikes + 1,
          likesReceivedUpdatedAt: Date.now(),
        }, { merge: true });
        return {
          liked: true, likes: likes + 1, alreadyLiked: false, ownerId,
          postExpiresAt: Number(post.expiresAt) || (Number(post.createdAt) ? Number(post.createdAt) + 24 * 60 * 60 * 1000 : 0),
          mediaType: post.mediaType === 'video' ? 'video' : 'image',
          mediaUrl: typeof post.mediaUrl === 'string' ? post.mediaUrl : '',
          thumbnailUrl: typeof post.thumbnailUrl === 'string' ? post.thumbnailUrl : '',
        };
      });

      // Bildiriş siyahısı bəyənmə əməliyyatının server tərəfində təsdiqlənmiş
      // nəticəsinə əsaslanır; ayrıca push sorğusu uğursuz olsa belə itmir.
      if (result.liked && result.ownerId && result.ownerId !== profileId) {
        const notificationEventId = `post_like_${targetId}_${profileId}_${Date.now()}`;
        const notificationId = crypto.createHash('sha256')
          .update(`${notificationEventId}:${profileId}:${result.ownerId}:like`)
          .digest('hex').slice(0, 40);
        const senderName = String(profile.data()?.name || 'İstifadəçi').trim().slice(0, 100) || 'İstifadəçi';
        try {
          if (notificationAllowed(await getUserPreferences(db, result.ownerId), 'like')) await db.doc(`user_notifications/${result.ownerId}/items/${notificationId}`).set({
            type: 'like',
            title: 'Yeni bəyənmə',
            body: `${senderName} paylaşımını bəyəndi.`,
            senderId: profileId,
            senderName,
            targetId,
            postId: targetId,
            postExpiresAt: Number(result.postExpiresAt) || 0,
            mediaType: result.mediaType === 'video' ? 'video' : 'image',
            // Keep only a compact remote preview URL in the notification.
            // Large inline data URLs must not be copied into Firestore documents.
            ...(result.mediaType === 'video'
              ? {
                  ...(typeof result.mediaUrl === 'string' && /^https?:\/\//i.test(result.mediaUrl) ? { mediaPreviewUrl: result.mediaUrl } : {}),
                  ...(typeof result.thumbnailUrl === 'string' && /^https?:\/\//i.test(result.thumbnailUrl) ? { mediaPosterUrl: result.thumbnailUrl } : {}),
                }
              : typeof result.mediaUrl === 'string' && /^https?:\/\//i.test(result.mediaUrl)
                ? { mediaPreviewUrl: result.mediaUrl }
                : typeof result.thumbnailUrl === 'string' && /^https?:\/\//i.test(result.thumbnailUrl)
                  ? { mediaPreviewUrl: result.thumbnailUrl }
                  : {}),
            route: '/notifications',
            eventId: notificationEventId,
            createdAt: Date.now(),
            read: false,
            pushSentAt: false,
          }, { merge: true });
          result.notificationEventId = notificationEventId;
        } catch (notificationError) {
          console.error('[Social Like] inbox notification write failed:', notificationError?.message || notificationError);
        }
      }
      return sendJson(res, 200, result);
    }

    const result = await db.runTransaction(async (tx) => {
      const commentRef = db.doc(`post_comments/${targetId}`);
      const likeRef = db.doc(`post_comment_likes/${targetId}_${profileId}`);
      const [commentSnap, likeSnap] = await Promise.all([tx.get(commentRef), tx.get(likeRef)]);
      if (!commentSnap.exists) throw new ApiError(404, 'COMMENT_NOT_FOUND');
      const comment = commentSnap.data() || {};
      const postRef = db.doc(`posts/${String(comment.postId || '')}`);
      const postSnap = await tx.get(postRef);
      if (!live(postSnap.data())) throw new ApiError(404, 'POST_NOT_FOUND');
      const isPostOwner = postSnap.exists && String(postSnap.data()?.userId || '') === profileId;
      const canFeature = isPostOwner && !comment.parentCommentId && String(comment.userId || '') !== profileId;

      if (likeSnap.exists) {
        tx.delete(likeRef);
        if (isPostOwner && !comment.parentCommentId) {
          tx.update(commentRef, { authorSelected: false, authorSelectedAt: null });
        }
        return { liked: false, postId: String(comment.postId || '') };
      }
      tx.create(likeRef, {
        commentId: targetId,
        postId: String(comment.postId || ''),
        userId: profileId,
        createdAt: Date.now(),
      });
      if (isPostOwner && !comment.parentCommentId) {
        tx.update(commentRef, {
          authorSelected: canFeature,
          authorSelectedAt: canFeature ? Date.now() : null,
        });
      }
      return { liked: true, postId: String(comment.postId || '') };
    });
    if (result.postId) commentLikesCache.delete(profileId + ':' + result.postId);
    // Firestore is the only source of truth for the shared comment-like count.
    const countSnap = await db.collection('post_comment_likes')
      .where('commentId', '==', targetId)
      .count()
      .get();
    return sendJson(res, 200, {
      liked: result.liked,
      count: Math.max(0, Number(countSnap.data().count) || 0),
    });
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const code = error instanceof ApiError ? error.code : 'SOCIAL_LIKE_FAILED';
    if (status >= 500) console.error('Social like API failed:', error?.message || error);
    return sendJson(res, status, { error: code });
  }
};
