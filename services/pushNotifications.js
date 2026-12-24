const { getUserPreferences, notificationAllowed } = require('./settingsPolicy');
const crypto = require('node:crypto');
const { getMessaging } = require('firebase-admin/messaging');
const { getAdminApp, getAdminAuth, getAdminFirestore } = require('./firebaseAdmin');

const inboxCache = new Map();
const INBOX_CACHE_TTL_MS = 30_000;
// Short-lived warm-instance caches reduce repeated Firestore reads on the
// call path. Cache misses still use Firestore; this is not a quota bypass.
const profileCache = new Map();
const PUSH_CACHE_TTL_MS = 15_000;

function readCache(cache, key) {
  const entry = cache.get(key);
  if (!entry || entry.expiresAt <= Date.now()) {
    cache.delete(key);
    return undefined;
  }
  return entry.value;
}

function writeCache(cache, key, value) {
  if (cache.size > 1500) {
    const now = Date.now();
    for (const [cacheKey, entry] of cache) {
      if (entry.expiresAt <= now) cache.delete(cacheKey);
    }
    while (cache.size > 1500) cache.delete(cache.keys().next().value);
  }
  cache.set(key, { value, expiresAt: Date.now() + PUSH_CACHE_TTL_MS });
}

async function getCachedUserProfile(db, profileId) {
  const cached = readCache(profileCache, profileId);
  if (cached !== undefined) return cached;
  const snap = await db.doc(`users/${profileId}`).get();
  const profile = { exists: snap.exists, data: snap.exists ? snap.data() || {} : null };
  writeCache(profileCache, profileId, profile);
  return profile;
}

async function getPushDevices(db, profileId) {
  const snap = await db.collection('push_devices').where('profileId', '==', profileId).get();
  const devices = snap.docs.map((doc) => ({
    ref: doc.ref,
    token: doc.data()?.token,
    enabled: doc.data()?.enabled === true,
  }));
  return devices;
}

const EVENT_TYPES = new Set(['follow', 'like', 'comment', 'comment_like', 'message', 'call']);
const ROUTES = {
  follow: '/notifications',
  like: '/notifications',
  comment: '/notifications',
  comment_like: '/notifications',
  message: '/messages',
  call: '/messages',
};
const clean = (value, max = 180) => String(value || '').trim().slice(0, max);
const tokenId = (token) => crypto.createHash('sha256').update(token).digest('hex');

async function authenticate(req) {
  const match = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  try { return await getAdminAuth().verifyIdToken(match[1], true); }
  catch (error) {
    console.warn('[Push] authentication failed:', error?.code || 'UNKNOWN');
    return null;
  }
}

async function register(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  try {
    const identity = await authenticate(req);
    if (!identity?.uid) {
      return res.status(401).json({ error: 'AUTH_REQUIRED' });
    }
    const profileId = clean(req.body?.profileId, 20);
    const token = clean(req.body?.token, 4096);
    const platform = clean(req.body?.platform, 20) || 'android';
    const notificationsEnabled = req.body?.notificationsEnabled !== false;
    if (!/^\d{1,20}$/.test(profileId) || token.length < 40 || !['android', 'ios'].includes(platform)) {
      return res.status(400).json({ error: 'PUSH_REGISTRATION_INVALID' });
    }
    const db = getAdminFirestore();
    const profile = await db.doc(`users/${profileId}`).get();
    if (!profile.exists || String(profile.data()?.firebaseUid || '') !== identity.uid || profile.data()?.banned === true || profile.data()?.frozen === true) {
      console.warn('[Push] registration profile ownership mismatch', { profileId });
      return res.status(403).json({ error: 'PROFILE_ACCOUNT_MISMATCH' });
    }
    await db.doc(`push_devices/${tokenId(token)}`).set({
      profileId, firebaseUid: identity.uid, token, platform, enabled: notificationsEnabled,
      notificationsEnabled, updatedAt: Date.now(), lastSeenAt: Date.now(),
    }, { merge: true });
    console.info('[Push] device token registered:', { profileId, platform });
    return res.status(200).json({ registered: true, notificationsEnabled });
  } catch (error) {
    console.error('[Push] token registration failed:', error?.message || error);
    if (Number(error?.code) === 8 || error?.code === 'RESOURCE_EXHAUSTED') {
      return res.status(503).json({ error: 'FIRESTORE_QUOTA_EXCEEDED' });
    }
    return res.status(500).json({ error: 'PUSH_REGISTRATION_FAILED' });
  }
}

async function unregister(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  try {
    const identity = await authenticate(req);
    if (!identity?.uid) return res.status(401).json({ error: 'AUTH_REQUIRED' });
    const token = clean(req.body?.token, 4096);
    if (token.length < 40) return res.status(400).json({ error: 'PUSH_REGISTRATION_INVALID' });
    const db = getAdminFirestore();
    const ref = db.doc(`push_devices/${tokenId(token)}`);
    await db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      if (snap.exists && snap.data()?.firebaseUid === identity.uid) tx.delete(ref);
    });
    return res.status(200).json({ unregistered: true });
  } catch (error) {
    console.error('[Push] unregister failed:', error?.code || 'UNKNOWN');
    return res.status(500).json({ error: 'PUSH_UNREGISTER_FAILED' });
  }
}

async function send(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  try {
    const identity = await authenticate(req);
    if (!identity?.uid) {
      return res.status(401).json({ error: 'AUTH_REQUIRED' });
    }
    const senderId = clean(req.body?.senderId, 20);
    const targetId = clean(req.body?.targetProfileId, 20);
    const type = clean(req.body?.type, 20);
    const eventId = clean(req.body?.eventId, 160) || crypto.randomUUID();
    if (!/^\d{1,20}$/.test(senderId) || !/^\d{1,20}$/.test(targetId)
      || senderId === targetId || !EVENT_TYPES.has(type)) {
      return res.status(400).json({ error: 'PUSH_EVENT_INVALID' });
    }

    const db = getAdminFirestore();
    const [senderProfile, targetProfile] = await Promise.all([
      getCachedUserProfile(db, senderId),
      getCachedUserProfile(db, targetId),
    ]);
    if (!senderProfile.exists || String(senderProfile.data?.firebaseUid || '') !== identity.uid) {
      return res.status(403).json({ error: 'SENDER_PROFILE_MISMATCH' });
    }
    if (senderProfile.data?.banned === true || senderProfile.data?.frozen === true) {
      return res.status(403).json({ error: 'SENDER_NOT_AVAILABLE' });
    }
    if (!targetProfile.exists || targetProfile.data?.banned === true || targetProfile.data?.frozen === true) {
      return res.status(404).json({ error: 'RECIPIENT_NOT_AVAILABLE' });
    }

    if (type === 'call' || type === 'message') {
      const blockRefs = [db.doc(`blocks/${senderId}_${targetId}`), db.doc(`blocks/${targetId}_${senderId}`)];
      const blocks = await db.getAll(...blockRefs);
      if (blocks.some(block => block.exists && block.data()?.removed !== true)) return res.status(200).json({ sent: false, suppressed: true });
    }
    if (type !== 'call' && !notificationAllowed(await getUserPreferences(db, targetId), type)) return res.status(200).json({ sent: false, suppressed: true });
    const body = req.body || {};
    const targetRef = clean(body.targetId, 180);
    if (type === 'follow') {
      const follow = await db.doc(`follows/${senderId}_${targetId}`).get();
      if (!follow.exists) return res.status(403).json({ error: 'FOLLOW_EVENT_NOT_FOUND' });
    } else if (type === 'like') {
      const like = await db.doc(`post_likes/${targetRef}_${senderId}`).get();
      if (!like.exists || String(like.data()?.ownerId || '') !== targetId) {
        return res.status(403).json({ error: 'LIKE_EVENT_NOT_FOUND' });
      }
    } else if (type === 'comment') {
      const comment = await db.doc(`post_comments/${targetRef}`).get();
      const post = await db.doc(`posts/${clean(body.postId, 180)}`).get();
      const parentId = comment.exists ? clean(comment.data()?.parentCommentId, 180) : '';
      const parent = parentId ? await db.doc(`post_comments/${parentId}`).get() : null;
      const recipientOwnsThread = post.exists && String(post.data()?.userId || '') === targetId;
      const recipientOwnsParent = Boolean(parent?.exists && String(parent.data()?.userId || '') === targetId);
      if (!comment.exists || !post.exists || String(comment.data()?.userId || '') !== senderId
        || String(comment.data()?.postId || '') !== clean(body.postId, 180)
        || (!recipientOwnsThread && !recipientOwnsParent)) {
        return res.status(403).json({ error: 'COMMENT_EVENT_NOT_FOUND' });
      }
    } else if (type === 'comment_like') {
      const comment = await db.doc(`post_comments/${targetRef}`).get();
      const like = await db.doc(`post_comment_likes/${targetRef}_${senderId}`).get();
      if (!comment.exists || !like.exists
        || String(comment.data()?.userId || '') !== targetId
        || String(comment.data()?.postId || '') !== clean(body.postId, 180)) {
        return res.status(403).json({ error: 'COMMENT_LIKE_EVENT_NOT_FOUND' });
      }
    } else if (type === 'message') {
      const message = await db.doc(`private_messages/${targetRef}`).get();
      if (!message.exists || String(message.data()?.senderId || '') !== senderId
        || String(message.data()?.recipientId || '') !== targetId) {
        return res.status(403).json({ error: 'MESSAGE_EVENT_NOT_FOUND' });
      }
    } else if (type === 'call') {
      if (!targetRef || targetRef.length > 180) {
        return res.status(400).json({ error: 'CALL_EVENT_INVALID' });
      }
      // ZIM is the authoritative call signal. Do not read call_sessions here:
      // the session write is deliberately best-effort and Firestore quota or
      // replication latency must not prevent the independent FCM wake-up.
    }
    const senderName = clean(senderProfile.data?.name || body.senderName, 100) || 'İstifadəçi';
    const title = clean(body.title, 120) || ({
      follow: 'Yeni izləyici', like: 'Yeni bəyənmə', comment: 'Yeni rəy', comment_like: 'Rəyinə bəyənmə',
      message: 'Yeni mesaj', call: body.callType === 'video' ? 'Gələn video zəng' : 'Gələn səsli zəng',
    })[type];
    const message = clean(body.body, 240) || ({
      follow: `${senderName} səni izləməyə başladı.`,
      like: `${senderName} paylaşımını bəyəndi.`,
      comment: `${senderName} paylaşımına rəy yazdı.`,
      comment_like: `${senderName} rəyini bəyəndi.`,
      message: `${senderName} sənə mesaj göndərdi.`,
      call: `${senderName} sənə zəng edir.`,
    })[type];
    // Open the exact destination when a system notification is tapped.
    const route = type === 'message'
      ? `/messages?user=${encodeURIComponent(senderId)}&messageId=${encodeURIComponent(targetRef)}`
      : type === 'call'
        ? `/messages?user=${encodeURIComponent(senderId)}`
        : type === 'like'
          ? `/profile?post=${encodeURIComponent(clean(body.postId, 180) || targetRef)}`
          : type === 'comment' || type === 'comment_like'
            ? `/profile?post=${encodeURIComponent(clean(body.postId, 180))}&comments=1`
            : ROUTES[type];
    // Call alerts are transient. The ZIM invitation owns call state; persisting
    // a call row in the social notification inbox adds Firestore reads/writes
    // without being consumed by that inbox. Keep idempotent persistence for
    // social/message notifications only.
    const isIncomingCall = type === 'call';
    const notificationId = crypto.createHash('sha256').update(`${eventId}:${senderId}:${targetId}:${type}`).digest('hex').slice(0, 40);
    const notificationRef = isIncomingCall ? null : db.doc(`user_notifications/${targetId}/items/${notificationId}`);
    const existing = notificationRef ? await notificationRef.get() : null;
    if (existing?.exists && existing.data()?.pushSentAt === true) {
      return res.status(200).json({ sent: false, duplicate: true });
    }

    const data = {
      type, title, body: message, senderId, senderName,
      route, eventId, createdAt: Date.now(), read: false, pushSentAt: false,
      ...(clean(body.targetId, 180) ? { targetId: clean(body.targetId, 180) } : {}),
      ...(['like', 'comment', 'comment_like'].includes(type) && clean(body.postId, 180) ? { postId: clean(body.postId, 180) } : {}),
      ...(clean(body.callType, 12) ? { callType: clean(body.callType, 12) } : {}),
    };
    if (notificationRef && !existing?.exists) {
      await notificationRef.create(data);
      inboxCache.delete(targetId);
    }

    const devices = await getPushDevices(db, targetId);
    const tokens = devices
      .filter((item) => item.enabled === true && typeof item.token === 'string' && item.token.length > 40);
    if (!tokens.length) {
      const hasAnyDevice = devices.length > 0;
      console.warn(hasAnyDevice
        ? '[Push] recipient device exists but Android notifications are disabled:'
        : '[Push] no registered Android/iOS device for recipient:',
        { recipientId: targetId, type, registeredDevices: devices.length });
      return res.status(200).json({
        sent: false,
        saved: !isIncomingCall,
        reason: hasAnyDevice ? 'NOTIFICATIONS_DISABLED' : 'NO_REGISTERED_DEVICE',
      });
    }

    const messaging = getMessaging(getAdminApp());
    const response = await messaging.sendEachForMulticast({
      tokens: tokens.map((item) => item.token),
      // Keep the data payload for the native GESBX service and deep-link metadata.
      data: Object.fromEntries(Object.entries(data).map(([key, value]) => [key, String(value)])),
      android: {
        priority: 'high',
        ttl: isIncomingCall ? 180_000 : 24 * 60 * 60 * 1000,
        // Include a system-rendered notification fallback for calls as well.
        // Android displays notification+data payloads while the app is backgrounded;
        // the native service still renders the richer Answer/Decline notification
        // while the app is foregrounded. The call channel is kept separate.
        // Calls are data-only so FirebaseMessagingService.onMessageReceived
        // runs while the app is backgrounded/killed and can post the native
        // full-screen notification with Answer/Decline actions. A combined
        // notification+data message is intercepted by Android's system tray.
        ...(!isIncomingCall ? {
          notification: {
            title,
            body: message,
            channelId: 'gesbx_social_v2',
            priority: 'high',
            visibility: 'public',
            sound: 'default',
            defaultSound: true,
            defaultVibrateTimings: true,
            tag: `gesbx-${type}-${eventId}`,
            clickAction: 'az.gesbx.app.OPEN_NOTIFICATION',
          },
        } : {}),
      },
      // Keep visible social alerts on iOS; Android uses channel-specific notification fallback.
      ...(!isIncomingCall ? {
        apns: {
          payload: {
            aps: {
              alert: { title, body: message },
              sound: 'default',
            },
          },
        },
      } : {}),
    });
    const stale = [];
    response.responses.forEach((result, index) => {
      if (!result.success && ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(result.error?.code)) {
        stale.push(tokens[index].ref.delete());
      }
    });
    if (response.failureCount) {
      console.warn('[Push] FCM delivery errors:', { type, successCount: response.successCount,
        failureCount: response.failureCount, codes: [...new Set(response.responses.filter(item => !item.success).map(item => item.error?.code || 'UNKNOWN'))] });
    }
    if (stale.length) {
      await Promise.allSettled(stale);
    }
    if (response.successCount > 0 && notificationRef) {
      // FCM already accepted this notification; do not report it as unsent if bookkeeping fails.
      try { await notificationRef.set({ pushSentAt: true, pushSentAtAt: Date.now() }, { merge: true }); }
      catch (error) { console.warn('[Push] delivery status write failed:', error?.code || 'UNKNOWN'); }
    }
    return res.status(200).json({ sent: response.successCount > 0, saved: !isIncomingCall, devices: tokens.length, successCount: response.successCount, ...(response.successCount === 0 ? { reason: 'FCM_DELIVERY_FAILED' } : {}) });
  } catch (error) {
    console.error('[Push] send failed:', error?.message || error);
    if (Number(error?.code) === 8 || error?.code === 'RESOURCE_EXHAUSTED') {
      return res.status(503).json({ error: 'FIRESTORE_QUOTA_EXCEEDED' });
    }
    return res.status(500).json({ error: 'PUSH_SEND_FAILED' });
  }
}


async function inbox(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  try {
    const identity = await authenticate(req);
    if (!identity?.uid) {
      return res.status(401).json({ error: 'AUTH_REQUIRED' });
    }
    const profileId = clean(req.query?.profileId, 20);
    if (!/^\d{1,20}$/.test(profileId)) return res.status(400).json({ error: 'PROFILE_ID_INVALID' });
    const db = getAdminFirestore();
    const profile = await getCachedUserProfile(db, profileId);
    if (!profile.exists || String(profile.data?.firebaseUid || '') !== identity.uid) {
      return res.status(403).json({ error: 'PROFILE_ACCOUNT_MISMATCH' });
    }
    const cached = inboxCache.get(profileId);
    if (cached && cached.expiresAt > Date.now()) {
      return res.status(200).json({ notifications: cached.notifications });
    }
    const snapshot = await db.collection(`user_notifications/${profileId}/items`)
      .orderBy('createdAt', 'desc').limit(100).get();
    const socialTypes = new Set(['follow', 'like', 'comment', 'comment_like', 'referral_reward']);
    const notifications = snapshot.docs
      .filter((item) => socialTypes.has(String(item.data()?.type || '')))
      .slice(0, 75)
      .map((item) => ({ id: item.id, ...item.data() }));
    if (inboxCache.size >= 300) {
      for (const [key, entry] of inboxCache) {
        if (entry.expiresAt <= Date.now() || inboxCache.size >= 250) inboxCache.delete(key);
      }
    }
    inboxCache.set(profileId, { notifications, expiresAt: Date.now() + INBOX_CACHE_TTL_MS });
    return res.status(200).json({ notifications });
  } catch (error) {
    console.error('[Push] inbox load failed:', error?.message || error);
    if (Number(error?.code) === 8 || error?.code === 'RESOURCE_EXHAUSTED') {
      return res.status(503).json({ error: 'FIRESTORE_QUOTA_EXCEEDED' });
    }
    return res.status(500).json({ error: 'PUSH_INBOX_FAILED' });
  }
}

async function markRead(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  try {
    const identity = await authenticate(req);
    if (!identity?.uid) {
      return res.status(401).json({ error: 'AUTH_REQUIRED' });
    }
    const profileId = clean(req.body?.profileId, 20);
    const ids = Array.isArray(req.body?.notificationIds)
      ? [...new Set(req.body.notificationIds.map((id) => clean(id, 64)).filter(Boolean))].slice(0, 75)
      : [];
    if (!/^\d{1,20}$/.test(profileId) || !ids.length) {
      return res.status(400).json({ error: 'NOTIFICATION_IDS_INVALID' });
    }
    const db = getAdminFirestore();
    const profile = await db.doc(`users/${profileId}`).get();
    if (!profile.exists || String(profile.data()?.firebaseUid || '') !== identity.uid) {
      return res.status(403).json({ error: 'PROFILE_ACCOUNT_MISMATCH' });
    }
    const batch = db.batch();
    ids.forEach((id) => batch.update(db.doc(`user_notifications/${profileId}/items/${id}`), { read: true }));
    await batch.commit();
    inboxCache.delete(profileId);
    return res.status(200).json({ updated: ids.length });
  } catch (error) {
    console.error('[Push] mark-read failed:', error?.message || error);
    return res.status(500).json({ error: 'PUSH_MARK_READ_FAILED' });
  }
}

module.exports = { register, unregister, send, inbox, markRead };
