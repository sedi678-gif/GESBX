const { getMessaging } = require('firebase-admin/messaging');
const { getAdminApp } = require('./firebaseAdmin');

const {
  ApiError,
  applyCors,
  getAdminAuth,
  getAdminFirestore,
  header,
  sendJson,
} = require('./apiSecurity');

const MESSAGE_TYPES = new Set(['text', 'audio', 'call', 'image', 'video', 'file', 'location']);
const ID_PATTERN = /^[A-Za-z0-9_-]{1,180}$/;

// Warm server instances reuse legacy chat profile metadata for five minutes.
const chatProfileCache = new Map();
const CHAT_PROFILE_CACHE_TTL_MS = 5 * 60 * 1000;

async function getChatProfile(db, profileId) {
  const now = Date.now();
  const cached = chatProfileCache.get(profileId);
  if (cached && cached.expiresAt > now) return cached.value;

  const refs = [db.doc(`users/${profileId}`), db.doc(`players/${profileId}`)];
  const [userSnap, playerSnap] = await db.getAll(...refs);
  const user = userSnap?.data() || {};
  const player = playerSnap?.data() || {};
  const value = {
    name: text(user.name || player.name, 100),
    handle: text(user.handle || player.handle, 80),
    avatar: profileAvatar(user) || profileAvatar(player),
  };

  if (chatProfileCache.size >= 500) {
    for (const [key, entry] of chatProfileCache) {
      if (entry.expiresAt <= now || chatProfileCache.size >= 400) chatProfileCache.delete(key);
    }
  }
  chatProfileCache.set(profileId, { value, expiresAt: now + CHAT_PROFILE_CACHE_TTL_MS });
  return value;
}

function text(value, max = 2000) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function messagePreview(message) {
  if (message.forwardedFrom) return `↪️ ${messagePreview({ ...message, forwardedFrom: null })}`;
  if (message.type === 'audio') return '🎤 Səs mesajı';
  if (message.type === 'image') return '📷 Şəkil';
  if (message.type === 'video') return '🎬 Video';
  if (message.type === 'file') return `📁 ${message.fileName || 'Fayl'}`;
  if (message.type === 'location') return '📍 Məkan';
  return text(message.text, 2000) || 'Mesaj';
}

function chatIdFor(a, b) {
  return [String(a), String(b)].sort().join('__');
}

async function authenticate(req, db, profileId) {
  const match = header(req, 'authorization').match(/^Bearer\s+(.+)$/i);
  if (!match) throw new ApiError(401, 'AUTH_REQUIRED');
  let identity;
  try {
    identity = await getAdminAuth().verifyIdToken(match[1], true);
  } catch {
    throw new ApiError(401, 'AUTH_TOKEN_INVALID');
  }
  if (!identity?.uid || identity.firebase?.sign_in_provider === 'anonymous') {
    throw new ApiError(401, 'REGISTERED_ACCOUNT_REQUIRED');
  }
  if (!/^\d{1,20}$/.test(profileId)) throw new ApiError(400, 'PROFILE_ID_INVALID');
  const profile = await db.doc(`users/${profileId}`).get();
  if (!profile.exists || profile.data()?.firebaseUid !== identity.uid) {
    throw new ApiError(403, 'PROFILE_ACCOUNT_MISMATCH');
  }
  if (profile.data()?.banned === true || profile.data()?.frozen === true) {
    throw new ApiError(403, 'ACCOUNT_RESTRICTED');
  }
  return identity;
}

function profileAvatar(data = {}) {
  const candidates = [data.avatar, data.photoURL, data.photoUrl, data.userAvatar,
    data.avatarUrl, data.profileImage, data.profilePhoto];
  const value = candidates.find((item) => typeof item === 'string' && item.trim()
    && !item.includes('photo-1535713875002-d1d0cf377fde')
    && !item.startsWith('data:image/svg+xml,'));
  return text(value, 1500);
}

function profileMeta(data = {}) {
  return {
    name: text(data.name, 100),
    handle: text(data.handle, 80),
    avatar: profileAvatar(data),
  };
}

async function requireChat(db, chatId, profileId) {
  if (!ID_PATTERN.test(chatId)) throw new ApiError(400, 'CHAT_ID_INVALID');
  const ref = db.doc(`private_chats/${chatId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new ApiError(404, 'CHAT_NOT_FOUND');
  const data = snap.data() || {};
  const participants = Array.isArray(data.participants) ? data.participants.map(String) : [];
  if (participants.length !== 2 || !participants.includes(profileId)) {
    throw new ApiError(403, 'CHAT_ACCESS_DENIED');
  }
  return { ref, data, participants };
}

async function ensureChatParticipantUids(db, chat, profileId, identity) {
  const current = Array.isArray(chat.data.participantUids)
    ? chat.data.participantUids.filter((uid) => typeof uid === 'string' && uid.trim())
    : [];
  if (identity?.uid && current.includes(identity.uid) && current.length >= 2) return;
  const otherId = chat.participants.find((id) => id !== profileId);
  if (!otherId || !identity?.uid) return;
  const otherProfile = await db.doc(`users/${otherId}`).get();
  const participantUids = [...new Set([
    identity.uid,
    otherProfile.data()?.firebaseUid,
  ].filter((uid) => typeof uid === 'string' && uid.trim()))];
  if (!participantUids.length) return;
  await chat.ref.set({ participantUids }, { merge: true });
}

async function updateChat(db, senderId, recipientId, meta, preview, at, existingData = {}) {
  const chatId = chatIdFor(senderId, recipientId);
  const participants = [String(senderId), String(recipientId)].sort();
  const oldMeta = existingData.participantMeta && typeof existingData.participantMeta === 'object'
    ? existingData.participantMeta : {};
  const sender = profileMeta({
    name: meta.senderName || oldMeta[senderId]?.name,
    handle: meta.senderHandle || oldMeta[senderId]?.handle,
    avatar: meta.senderAvatar || oldMeta[senderId]?.avatar,
  });
  const recipient = profileMeta({
    name: meta.recipientName || oldMeta[recipientId]?.name,
    handle: meta.recipientHandle || oldMeta[recipientId]?.handle,
    avatar: meta.recipientAvatar || oldMeta[recipientId]?.avatar,
  });
  const participantUids = [...new Set([
    ...(Array.isArray(existingData.participantUids) ? existingData.participantUids : []),
    meta.senderUid,
    meta.recipientUid,
  ].filter((uid) => typeof uid === 'string' && uid.trim()))];
  const data = {
    chatId,
    participants,
    ...(participantUids.length ? { participantUids } : {}),
    participantMeta: { ...oldMeta, [senderId]: sender, [recipientId]: recipient },
    hiddenBy: [],
    lastMessage: preview,
    lastMessageSenderId: String(existingData.lastMessageSenderId || ''),
    lastMessageAt: at,
    updatedAt: at,
  };
  await db.doc(`private_chats/${chatId}`).set(data, { merge: true });
  return chatId;
}

async function assertNotBlocked(db, senderId, recipientId) {
  const refs = [
    db.doc(`blocks/${senderId}_${recipientId}`),
    db.doc(`blocks/${recipientId}_${senderId}`),
  ];
  const snaps = await Promise.all(refs.map((ref) => ref.get()));
  if (snaps.some((snap) => snap.exists && snap.data()?.removed !== true)) {
    throw new ApiError(403, 'USER_BLOCKED');
  }
}

async function listChats(db, profileId) {
  // Chat documents are the preferred index, but older message records are
  // also sufficient to rebuild a missing conversation row without changing
  // or deleting any stored messages.
  const profileKey = String(profileId);
  const numericProfileId = Number(profileKey);
  const profileIdVariants = Number.isSafeInteger(numericProfileId)
    ? [profileKey, numericProfileId]
    : [profileKey];

  // Older records may contain numeric IDs while current writes use strings.
  // Query both representations and deduplicate documents by their Firestore ID.
  const chatSnapshots = await Promise.allSettled(profileIdVariants.map((value) =>
    db.collection('private_chats')
      .where('participants', 'array-contains', value)
      .limit(500)
      .get()
  ));
  const chatDocsById = new Map();
  chatSnapshots.forEach((outcome) => {
    if (outcome.status === 'fulfilled') {
      (outcome.value.docs || []).forEach((doc) => chatDocsById.set(doc.id, doc));
    } else {
      console.warn('[PrivateMessages] chat index lookup failed:', outcome.reason?.code || outcome.reason?.message || outcome.reason);
    }
  });
  const chatDocs = [...chatDocsById.values()];

  const unreadByChat = new Map();
  const unreadCountsByChat = new Map();
  const messageRowsById = new Map();
  // Newer chat documents maintain unreadCounts atomically when messages are
  // written/read. Trust that index for normal inbox loads instead of scanning
  // up to 2,000 message documents on every request. Scan only for absent or
  // incomplete legacy counters, then backfill both participants once.
  const needsLegacyMessageScan = chatDocs.length === 0 || chatDocs.some((doc) => {
    const data = doc.data() || {};
    const counts = data.unreadCounts;
    if (!counts || typeof counts !== 'object' || Array.isArray(counts)) return true;
    const participants = Array.isArray(data.participants) ? data.participants.map(String) : [];
    return participants.some((participantId) =>
      !Object.prototype.hasOwnProperty.call(counts, participantId)
    );
  });
  let messageResults = [];
  if (needsLegacyMessageScan) {
    const messageQueries = profileIdVariants.flatMap((value) => [
      db.collection('private_messages').where('recipientId', '==', value)
        .select('senderId', 'recipientId', 'chatId', 'readAt', 'createdAt', 'type', 'text', 'fileName', 'deliveredAt')
        .limit(500).get(),
      db.collection('private_messages').where('senderId', '==', value)
        .select('senderId', 'recipientId', 'chatId', 'readAt', 'createdAt', 'type', 'text', 'fileName', 'deliveredAt')
        .limit(500).get(),
    ]);
    messageResults = await Promise.allSettled(messageQueries);
    messageResults.forEach((outcome) => {
      if (outcome.status !== 'fulfilled') {
        console.warn('[PrivateMessages] message lookup failed:', outcome.reason?.code || outcome.reason?.message || outcome.reason);
        return;
      }
      (outcome.value.docs || []).forEach((doc) => messageRowsById.set(doc.id, doc.data() || {}));
    });
  }
  const messageRows = [...messageRowsById.values()];
  const successfulChatReads = chatSnapshots.filter((outcome) => outcome.status === 'fulfilled').length;
  const successfulMessageReads = messageResults.filter((outcome) => outcome.status === 'fulfilled').length;
  if (successfulChatReads === 0 && successfulMessageReads === 0) {
    const failure = [...chatSnapshots, ...messageResults].find((outcome) => outcome.status === 'rejected');
    throw failure?.reason || new Error('PRIVATE_MESSAGES_READ_FAILED');
  }
  messageRows.forEach((message) => {
    const recipientId = String(message.recipientId || '');
    if (!message.readAt && message.chatId && recipientId) {
      const chatKey = String(message.chatId);
      const counts = unreadCountsByChat.get(chatKey) || new Map();
      counts.set(recipientId, (counts.get(recipientId) || 0) + 1);
      unreadCountsByChat.set(chatKey, counts);
      if (recipientId === profileKey || Number(recipientId) === numericProfileId) {
        unreadByChat.set(chatKey, (unreadByChat.get(chatKey) || 0) + 1);
      }
    }
  });

  if (needsLegacyMessageScan && chatDocs.length && messageResults.length > 0
    && successfulMessageReads === messageResults.length) {
    const legacyDocs = chatDocs.filter((doc) => {
      const data = doc.data() || {};
      const counts = data.unreadCounts;
      if (!counts || typeof counts !== 'object' || Array.isArray(counts)) return true;
      const participants = Array.isArray(data.participants) ? data.participants.map(String) : [];
      return participants.some((participantId) =>
        !Object.prototype.hasOwnProperty.call(counts, participantId)
      );
    });
    // Backfill in bounded batches so old conversations stop triggering full
    // message-history scans on every inbox refresh. A failed backfill never
    // prevents the current inbox response from being returned.
    for (let offset = 0; offset < legacyDocs.length; offset += 450) {
      const batch = db.batch();
      legacyDocs.slice(offset, offset + 450).forEach((doc) => {
        const participants = Array.isArray(doc.data()?.participants)
          ? doc.data().participants.map(String) : [];
        const counts = unreadCountsByChat.get(doc.id) || new Map();
        batch.set(doc.ref, {
          unreadCounts: Object.fromEntries(participants.map((participantId) => [
            participantId,
            counts.get(participantId) || 0,
          ])),
        }, { merge: true });
      });
      try {
        await batch.commit();
      } catch (error) {
        console.warn('[PrivateMessages] legacy unread counter backfill failed:', error?.code || error?.message || error);
        break;
      }
    }
  }

  const result = [];
  const knownOtherIds = new Set();
  const hiddenOtherIds = new Set();
  chatDocs.forEach((doc) => {
    const data = doc.data() || {};
    const participants = Array.isArray(data.participants) ? data.participants.map(String) : [];
    const hiddenBy = Array.isArray(data.hiddenBy) ? data.hiddenBy.map(String) : [];
    const otherId = participants.find((id) => id !== String(profileId)) || '';
    if (!otherId) return;
    knownOtherIds.add(otherId);
    if (hiddenBy.includes(String(profileId))) {
      hiddenOtherIds.add(otherId);
      return;
    }
    const meta = data.participantMeta?.[otherId] || {};
    result.push({
      chatId: String(data.chatId || doc.id),
      otherUserId: otherId,
      otherUserName: text(meta.name, 100) || 'İstifadəçi',
      otherUserHandle: text(meta.handle, 80),
      otherUserAvatar: profileAvatar(meta),
      lastMessage: text(data.lastMessage, 2000),
      lastMessageSenderId: text(data.lastMessageSenderId, 20),
      lastMessageAt: Number(data.lastMessageAt) || 0,
      lastMessageDeliveredAt: Number(data.lastMessageDeliveredAt) || 0,
      lastMessageReadAt: Number(data.lastMessageReadAt) || 0,
      unreadCount: data.unreadCounts && typeof data.unreadCounts === 'object'
        && !Array.isArray(data.unreadCounts)
        && Object.prototype.hasOwnProperty.call(data.unreadCounts, profileKey)
        ? Math.max(0, Number(data.unreadCounts[profileKey]) || 0)
        : (unreadByChat.get(String(data.chatId || doc.id)) || 0),
      archived: Array.isArray(data.archivedBy) && data.archivedBy.map(String).includes(String(profileId)),
    });
  });

  // If a chat index document is missing, rebuild only its list entry from the
  // messages belonging to this account. Existing hidden/deleted chats remain hidden.
  const recovered = new Map();
  messageRows.forEach((message) => {
    const senderId = String(message.senderId || '');
    const recipientId = String(message.recipientId || '');
    const otherId = senderId === String(profileId) ? recipientId
      : recipientId === String(profileId) ? senderId : '';
    if (!/^\d{1,20}$/.test(otherId) || otherId === String(profileId) || knownOtherIds.has(otherId) || hiddenOtherIds.has(otherId)) return;
    const chatId = String(message.chatId || chatIdFor(profileId, otherId));
    const createdAt = Number(message.createdAt) || 0;
    const current = recovered.get(otherId);
    if (!current) {
      recovered.set(otherId, {
        chatId,
        otherUserId: otherId,
        otherUserName: 'İstifadəçi',
        otherUserHandle: '',
        otherUserAvatar: '',
        lastMessage: messagePreview(message),
        lastMessageSenderId: senderId,
        lastMessageAt: createdAt,
        lastMessageDeliveredAt: Number(message.deliveredAt) || 0,
        lastMessageReadAt: Number(message.readAt) || 0,
        unreadCount: unreadByChat.get(chatId) || 0,
        archived: false,
      });
    } else if (createdAt >= current.lastMessageAt) {
      current.chatId = chatId;
      current.lastMessage = messagePreview(message);
      current.lastMessageSenderId = senderId;
      current.lastMessageAt = createdAt;
      current.lastMessageDeliveredAt = Number(message.deliveredAt) || 0;
      current.lastMessageReadAt = Number(message.readAt) || 0;
      current.unreadCount = unreadByChat.get(chatId) || 0;
    }
  });
  result.push(...recovered.values());
  result.sort((a, b) => b.lastMessageAt - a.lastMessageAt);

  const needsLookup = result
    .filter((chat) => chat.otherUserName === 'İstifadəçi' || !chat.otherUserAvatar)
    .slice(0, 10);
  // Köhnə söhbətlərdə profil metadatası çatışmadıqda yalnız ən son 10 söhbəti
  // zənginləşdir. 40 söhbət üçün hər dəfə 80 Firestore sənədi oxumaq kvotanı
  // lazımsız artırır; qalan köhnə qeydlər təhlükəsiz placeholder ilə göstərilir.
  await Promise.allSettled(needsLookup.map(async (chat) => {
    try {
      const profile = await getChatProfile(db, chat.otherUserId);
      chat.otherUserName = chat.otherUserName !== 'İstifadəçi'
        ? chat.otherUserName
        : profile.name || 'İstifadəçi';
      chat.otherUserHandle = chat.otherUserHandle || profile.handle;
      chat.otherUserAvatar = chat.otherUserAvatar || profile.avatar;
    } catch (error) {
      console.warn('[PrivateMessages] chat profile lookup failed:', chat.otherUserId, error?.code || error?.message || error);
    }
  }));
  return result;
}

async function listMessages(db, chatId, participants = []) {
  const collection = db.collection('private_messages');
  let exactRows = [];
  try {
    // Əvvəlcə cari chatId üzrə standart tarixçəni oxu.
    const snap = await collection.where('chatId', '==', chatId)
      .orderBy('createdAt', 'desc').limit(500).get();
    exactRows = snap.docs;
  } catch (error) {
    // İndeks problemi olduqda sıralamasız sorğuya keç.
    console.warn('[PrivateMessages] ordered history query failed; using fallback:', error?.code || error?.message || error);
    try {
      const fallback = await collection.where('chatId', '==', chatId).get();
      exactRows = fallback.docs;
    } catch (fallbackError) {
      console.warn('[PrivateMessages] exact history fallback failed:', fallbackError?.code || fallbackError?.message || fallbackError);
    }
  }

  // Köhnə versiyalarda eyni iştirakçılarla yazılmış mesajların chatId-si
  // fərqli ola bilər. Cari chatId nəticələrini saxla və iştirakçı cütlüyünə
  // aid köhnə qeydləri də onlara birləşdir; başqa söhbətləri heç vaxt qatma.
  const rowsById = new Map(exactRows.map((doc) => [doc.id, doc]));
  if (participants.length === 2) {
    const variants = participants.map((id) => {
      const numeric = Number(id);
      return Number.isSafeInteger(numeric) ? [...new Set([String(id), numeric])] : [String(id)];
    });
    const queries = [
      ...variants[0].map((id) => collection.where('senderId', '==', id).get()),
      ...variants[1].map((id) => collection.where('recipientId', '==', id).get()),
      ...variants[1].map((id) => collection.where('senderId', '==', id).get()),
      ...variants[0].map((id) => collection.where('recipientId', '==', id).get()),
    ];
    const outcomes = await Promise.allSettled(queries);
    let successfulParticipantReads = 0;
    outcomes.forEach((outcome) => {
      if (outcome.status !== 'fulfilled') {
        console.warn('[PrivateMessages] participant history lookup failed:', outcome.reason?.code || outcome.reason?.message || outcome.reason);
        return;
      }
      successfulParticipantReads += 1;
      outcome.value.docs.forEach((doc) => {
        const data = doc.data() || {};
        const sender = String(data.senderId || '');
        const recipient = String(data.recipientId || '');
        const allowed = (sender === String(participants[0]) && recipient === String(participants[1]))
          || (sender === String(participants[1]) && recipient === String(participants[0]));
        if (allowed) rowsById.set(doc.id, doc);
      });
    });
    // Oxuma sorğularının hamısı uğursuz olubsa, bunu boş tarixçə kimi göstərmə.
    if (rowsById.size === 0 && successfulParticipantReads === 0) {
      throw new Error('PRIVATE_MESSAGE_HISTORY_READ_FAILED');
    }
  }
  const rows = [...rowsById.values()];

  return rows
    .map((doc) => ({ ...doc.data(), id: String(doc.data()?.id || doc.id), chatId }))
    .sort((a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0))
    .slice(-500);
}

async function sendMessagePush(db, message, meta) {
  try {
    const snapshot = await db.collection('push_devices')
      .where('profileId', '==', String(message.recipientId)).get();
    const devices = snapshot.docs.map((doc) => ({
      ref: doc.ref,
      token: doc.data()?.token,
      enabled: doc.data()?.enabled,
    })).filter((item) => item.enabled === true
      && typeof item.token === 'string' && item.token.length > 40);
    if (!devices.length) {
      console.warn('[Push] message has no registered recipient device:', message.recipientId);
      return;
    }
    const senderName = text(meta.senderName, 100) || 'İstifadəçi';
    const preview = messagePreview(message);
    const eventId = 'message_' + message.id;
    const notificationTitle = 'Yeni mesaj';
    const notificationBody = senderName + ': ' + preview;
    const result = await getMessaging(getAdminApp()).sendEachForMulticast({
      tokens: devices.map((item) => item.token),
      notification: { title: notificationTitle, body: notificationBody },
      data: {
        type: 'message',
        title: notificationTitle,
        body: notificationBody,
        senderId: String(message.senderId),
        senderName,
        route: '/messages',
        eventId,
        targetId: String(message.id),
        createdAt: String(message.createdAt || Date.now()),
      },
      android: {
        priority: 'high',
        ttl: 24 * 60 * 60 * 1000,
        notification: {
          channelId: 'gesbx_social_v2',
          priority: 'high',
          visibility: 'public',
          defaultSound: true,
          defaultVibrateTimings: true,
          tag: 'gesbx-message-' + message.id,
        },
      },
    });
    const stale = [];
    result.responses.forEach((response, index) => {
      if (!response.success && [
        'messaging/registration-token-not-registered',
        'messaging/invalid-registration-token',
      ].includes(response.error?.code)) stale.push(devices[index].ref.delete());
    });
    if (stale.length) await Promise.allSettled(stale);
    if (result.failureCount) {
      console.error('[Push] message FCM partial failure:', {
        recipientId: message.recipientId,
        successCount: result.successCount,
        failureCount: result.failureCount,
        errors: result.responses.filter((item) => !item.success)
          .map((item) => item.error?.code || 'UNKNOWN').slice(0, 5),
      });
    }
  } catch (error) {
    // The message is already safely stored. A push failure must not make the
    // sender retry the message and create duplicates.
    console.error('[Push] server-side message delivery failed:', error?.message || error);
  }
}

async function listCallHistory(db, profileId) {
  const numericId = Number(profileId);
  const idVariants = Number.isSafeInteger(numericId)
    ? [...new Set([String(profileId), numericId])]
    : [String(profileId)];
  const sessionsCollection = db.collection('call_sessions');
  const messagesCollection = db.collection('private_messages');
  const queries = [
    ...idVariants.flatMap((id) => [
      sessionsCollection.where('callerId', '==', id).get(),
      sessionsCollection.where('calleeId', '==', id).get(),
      messagesCollection.where('senderId', '==', id).get(),
      messagesCollection.where('recipientId', '==', id).get(),
    ]),
  ];
  const outcomes = await Promise.allSettled(queries);
  const sessions = new Map();
  const callMessages = new Map();
  let successfulReads = 0;
  outcomes.forEach((outcome) => {
    if (outcome.status !== 'fulfilled') {
      console.warn('[PrivateMessages] call history lookup failed:', outcome.reason?.code || outcome.reason?.message || outcome.reason);
      return;
    }
    successfulReads += 1;
    outcome.value.docs.forEach((doc) => {
      const data = doc.data() || {};
      if (data.callerId != null && data.calleeId != null) {
        const callerId = String(data.callerId);
        const calleeId = String(data.calleeId);
        if (callerId === String(profileId) || calleeId === String(profileId)) {
          sessions.set(doc.id, { ...data, documentId: doc.id });
        }
      } else if (data.type === 'call') {
        const senderId = String(data.senderId || '');
        const recipientId = String(data.recipientId || '');
        if (senderId === String(profileId) || recipientId === String(profileId)) {
          callMessages.set(doc.id, { ...data, documentId: doc.id });
        }
      }
    });
  });
  if (successfulReads === 0) throw new Error('CALL_HISTORY_READ_FAILED');
  return {
    sessions: [...sessions.values()],
    messages: [...callMessages.values()],
  };
}

async function handleGet(req, res, db, profileId, action, identity) {
  if (action === 'call-history') {
    return sendJson(res, 200, await listCallHistory(db, profileId));
  }
  if (action === 'chats') {
    return sendJson(res, 200, { chats: await listChats(db, profileId) });
  }
  if (action === 'messages') {
    const chatId = text(req.query?.chatId, 180);
    const chat = await requireChat(db, chatId, profileId);
    await ensureChatParticipantUids(db, chat, profileId, identity);
    return sendJson(res, 200, { messages: await listMessages(db, chatId, chat.participants) });
  }
  if (action === 'blocked') {
    const snap = await db.collection('blocks').where('blockerId', '==', profileId).get();
    const blockedIds = snap.docs
      .filter((doc) => doc.data()?.removed !== true)
      .map((doc) => String(doc.data()?.blockedId || ''))
      .filter(Boolean);
    return sendJson(res, 200, { blockedIds });
  }
  if (action === 'search-users') {
    const query = text(req.query?.q, 80).toLowerCase();
    if (query.length < 1) return sendJson(res, 200, { users: [] });
    const snap = await db.collection('users').limit(1500).get();
    const users = [];
    snap.forEach((doc) => {
      if (doc.id === profileId) return;
      const data = doc.data() || {};
      if (data.banned === true || data.frozen === true) return;
      const name = text(data.name, 100);
      const surname = text(data.surname, 100);
      const handle = text(data.handle, 80);
      if (![name, surname, handle, doc.id].join(' ').toLowerCase().includes(query)) return;
      users.push({
        id: doc.id, name, surname, handle,
        avatar: profileAvatar(data),
        region: text(data.region, 80),
        gender: text(data.gender, 40),
      });
    });
    return sendJson(res, 200, { users: users.slice(0, 30) });
  }
  throw new ApiError(400, 'MESSAGE_ACTION_INVALID');
}

async function handlePost(req, res, db, profileId, action, identity) {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (action === 'ensure-chat' || action === 'send') {
    const senderId = text(body.senderId, 20);
    const recipientId = text(body.recipientId, 20);
    if (senderId !== profileId || !/^\d{1,20}$/.test(recipientId) || recipientId === senderId) {
      throw new ApiError(403, 'CHAT_PARTICIPANTS_INVALID');
    }
    // Recipient availability and both block directions are independent reads:
    // run them together to avoid serial Firestore round trips on every message.
    const [recipientSnap] = await Promise.all([
      db.doc(`users/${recipientId}`).get(),
      assertNotBlocked(db, senderId, recipientId),
    ]);
    if (!recipientSnap.exists || recipientSnap.data()?.banned === true || recipientSnap.data()?.frozen === true) {
      throw new ApiError(404, 'RECIPIENT_NOT_AVAILABLE');
    }
    const chatId = chatIdFor(senderId, recipientId);
    const chatRef = db.doc(`private_chats/${chatId}`);
    const existing = await chatRef.get();
    if (existing.exists) {
      const participants = (existing.data()?.participants || []).map(String);
      if (participants.length !== 2 || !participants.includes(senderId) || !participants.includes(recipientId)) {
        throw new ApiError(403, 'CHAT_PARTICIPANTS_INVALID');
      }
    }
    const now = Date.now();
    const meta = {
      senderName: text(body.senderName, 100),
      senderHandle: text(body.senderHandle, 80),
      senderAvatar: text(body.senderAvatar, 1500),
      recipientName: text(body.recipientName, 100),
      recipientHandle: text(body.recipientHandle, 80),
      recipientAvatar: text(body.recipientAvatar, 1500),
      senderUid: String(identity?.uid || ''),
      recipientUid: String(recipientSnap.data()?.firebaseUid || ''),
    };
    if (action === 'ensure-chat') {
      const previous = existing.exists ? existing.data() : {};
      await updateChat(db, senderId, recipientId, meta,
        text(body.lastMessage, 2000) || text(previous.lastMessage, 2000) || 'Yeni söhbət',
        Number(body.lastMessageAt) || Number(previous.lastMessageAt) || now,
        previous);
      return sendJson(res, 200, { chatId, created: !existing.exists });
    }

    const input = body.message && typeof body.message === 'object' ? body.message : {};
    const type = String(input.type || 'text');
    if (!MESSAGE_TYPES.has(type)) throw new ApiError(400, 'MESSAGE_TYPE_INVALID');
    const id = text(input.id, 180);
    if (id && !ID_PATTERN.test(id)) throw new ApiError(400, 'MESSAGE_ID_INVALID');
    const messageRef = id ? db.doc(`private_messages/${id}`) : db.collection('private_messages').doc();
    const messageId = messageRef.id;
    const message = {
      id: messageId,
      chatId,
      senderId,
      recipientId,
      type,
      createdAt: Number(input.createdAt) || now,
    };
    for (const field of ['text', 'audioUrl', 'mediaUrl', 'mediaMime', 'fileName', 'callStatus']) {
      if (typeof input[field] === 'string' && input[field].length <= (field === 'text' ? 2000 : 900000)) {
        message[field] = input[field];
      }
    }
    if (Number.isFinite(Number(input.audioDurationMs))) message.audioDurationMs = Math.max(0, Math.min(600000, Number(input.audioDurationMs)));
    if (Array.isArray(input.audioWaveform)) {
      message.audioWaveform = input.audioWaveform
        .slice(0, 36)
        .map((value) => Math.max(5, Math.min(100, Math.round(Number(value) || 5))));
    }
    if (Number.isFinite(Number(input.locationLat)) && Number(input.locationLat) >= -90 && Number(input.locationLat) <= 90) message.locationLat = Number(input.locationLat);
    if (Number.isFinite(Number(input.locationLng)) && Number(input.locationLng) >= -180 && Number(input.locationLng) <= 180) message.locationLng = Number(input.locationLng);
    if (['voice', 'video'].includes(input.callType)) message.callType = input.callType;
    if (input.replyTo && typeof input.replyTo === 'object') {
      const replyId = text(input.replyTo.id, 180);
      if (replyId && ID_PATTERN.test(replyId)) {
        const replySnap = await db.doc(`private_messages/${replyId}`).get();
        if (replySnap.exists && replySnap.data()?.chatId === chatId) {
          const reply = replySnap.data() || {};
          message.replyTo = {
            id: replyId,
            senderId: text(reply.senderId, 20),
            type: MESSAGE_TYPES.has(reply.type) ? reply.type : 'text',
            text: text(reply.text, 500),
          };
        }
      }
    }
    if (input.forwardedFrom && typeof input.forwardedFrom === 'object') {
      message.forwardedFrom = {
        senderId: text(input.forwardedFrom.senderId, 20),
        senderName: text(input.forwardedFrom.senderName, 100),
      };
    }
    // Mobil şəbəkədə cavab itərsə klient eyni message ID ilə sorğunu təkrar edir.
    // Mövcud mesajı yenidən yaratmağa çalışmaq əvəzinə əvvəlki nəticəni qaytar.
    const savedResult = await db.runTransaction(async (transaction) => {
      const [savedSnap, freshChatSnap] = await Promise.all([transaction.get(messageRef), transaction.get(chatRef)]);
      if (savedSnap.exists) {
        const saved = savedSnap.data() || {};
        if (String(saved.chatId || '') !== chatId || String(saved.senderId || '') !== senderId) throw new ApiError(409, 'MESSAGE_ID_CONFLICT');
        return { message: { ...saved, id: messageId }, created: false };
      }
      const freshChat = freshChatSnap.exists ? (freshChatSnap.data() || {}) : {};
      const previousMeta = freshChat.participantMeta && typeof freshChat.participantMeta === 'object' ? freshChat.participantMeta : {};
      const senderMeta = previousMeta[senderId] || {}, recipientMeta = previousMeta[recipientId] || {};
      const unreadCounts = freshChat.unreadCounts && typeof freshChat.unreadCounts === 'object' ? { ...freshChat.unreadCounts } : {};
      unreadCounts[recipientId] = Math.max(0, Number(unreadCounts[recipientId]) || 0) + 1;
      transaction.set(chatRef, {
        chatId, participants: [senderId, recipientId].sort(),
        participantUids: [...new Set([identity?.uid, recipientSnap.data()?.firebaseUid]
          .filter((uid) => typeof uid === 'string' && uid.trim()))],
        participantMeta: {
          ...previousMeta,
          [senderId]: profileMeta({ name: meta.senderName || senderMeta.name, handle: meta.senderHandle || senderMeta.handle, avatar: meta.senderAvatar || senderMeta.avatar }),
          [recipientId]: profileMeta({ name: meta.recipientName || recipientMeta.name, handle: meta.recipientHandle || recipientMeta.handle, avatar: meta.recipientAvatar || recipientMeta.avatar }),
        },
        unreadCounts, lastMessage: messagePreview(message), lastMessageSenderId: senderId, lastMessageId: message.id, lastMessageAt: message.createdAt, lastMessageDeliveredAt: 0, lastMessageReadAt: 0, updatedAt: now,
      }, { merge: true });
      transaction.create(messageRef, message);
      return { message, created: true };
    });
    if (savedResult.created && savedResult.message.type !== 'call') {
      // Mesaj Firestore-a yazılıb: göndərənə cavabı FCM-in tamamlanmasına bağlama.
      // Push ayrıca arxa planda göndərilir ki, FCM gecikməsi söhbəti ləngitməsin.
      await sendMessagePush(db, savedResult.message, meta);
    }
    return sendJson(res, 200, { message: savedResult.message });
  }

  if (action === 'delete-chat') {
    const chatId = text(body.chatId, 180);
    const chat = await requireChat(db, chatId, profileId);
    const hiddenBy = Array.isArray(chat.data.hiddenBy) ? chat.data.hiddenBy.map(String) : [];
    await chat.ref.set({
      hiddenBy: [...new Set([...hiddenBy, profileId])],
      updatedAt: Date.now(),
    }, { merge: true });
    return sendJson(res, 200, { success: true });
  }

  if (action === 'archive-chat' || action === 'unarchive-chat') {
    const chatId = text(body.chatId, 180);
    const chat = await requireChat(db, chatId, profileId);
    const archivedBy = Array.isArray(chat.data.archivedBy) ? chat.data.archivedBy.map(String) : [];
    const next = action === 'archive-chat'
      ? [...new Set([...archivedBy, profileId])]
      : archivedBy.filter((id) => id !== profileId);
    await chat.ref.set({ archivedBy: next, updatedAt: Date.now() }, { merge: true });
    return sendJson(res, 200, { archived: action === 'archive-chat' });
  }

  if (action === 'pin') {
    const messageId = text(body.messageId, 180);
    const chatId = text(body.chatId, 180);
    if (!ID_PATTERN.test(messageId)) throw new ApiError(400, 'MESSAGE_ID_INVALID');
    await requireChat(db, chatId, profileId);
    const ref = db.doc(`private_messages/${messageId}`);
    const pinnedBy = await db.runTransaction(async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists || snap.data()?.chatId !== chatId) throw new ApiError(404, 'MESSAGE_NOT_FOUND');
      const current = Array.isArray(snap.data()?.pinnedBy) ? snap.data().pinnedBy.map(String) : [];
      const next = current.includes(profileId)
        ? current.filter((id) => id !== profileId)
        : [...current, profileId];
      transaction.update(ref, { pinnedBy: next, pinnedAt: next.length ? Date.now() : null });
      return next;
    });
    return sendJson(res, 200, { pinnedBy });
  }

  if (action === 'react') {
    const messageId = text(body.messageId, 180);
    const chatId = text(body.chatId, 180);
    const emoji = text(body.emoji, 8);
    const allowed = new Set(['❤️', '👍', '👎', '😂', '😮', '😢', '🙏', '🔥', '🎉']);
    if (!ID_PATTERN.test(messageId) || !allowed.has(emoji)) {
      throw new ApiError(400, 'MESSAGE_REACTION_INVALID');
    }
    await requireChat(db, chatId, profileId);
    const ref = db.doc(`private_messages/${messageId}`);
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.chatId !== chatId) {
      throw new ApiError(404, 'MESSAGE_NOT_FOUND');
    }
    const reactions = await db.runTransaction(async (transaction) => {
      const fresh = await transaction.get(ref);
      if (!fresh.exists || fresh.data()?.chatId !== chatId) {
        throw new ApiError(404, 'MESSAGE_NOT_FOUND');
      }
      const current = fresh.data()?.reactions && typeof fresh.data().reactions === 'object'
        ? fresh.data().reactions : {};
      const alreadySelected = Array.isArray(current[emoji])
        && current[emoji].map(String).includes(profileId);
      const next = {};
      // Bir istifadəçinin bir mesaja yalnız bir reaksiyası ola bilər.
      // Eyni emoji yenidən seçilərsə reaksiya silinir, başqa emoji seçilərsə dəyişdirilir.
      for (const [existingEmoji, existingUsers] of Object.entries(current)) {
        if (!Array.isArray(existingUsers)) continue;
        const remaining = existingUsers.map(String).filter((id) => id !== profileId);
        if (remaining.length) next[existingEmoji] = remaining;
      }
      if (!alreadySelected) {
        const selectedUsers = Array.isArray(next[emoji]) ? next[emoji] : [];
        next[emoji] = [...selectedUsers, profileId];
      }
      transaction.update(ref, { reactions: next });
      return next;
    });
    return sendJson(res, 200, { reactions });
  }

  if (action === 'forward') {
    const sourceMessageId = text(body.messageId, 180);
    const targetUserId = text(body.targetUserId, 20);
    if (!ID_PATTERN.test(sourceMessageId) || !/^\d{1,20}$/.test(targetUserId) || targetUserId === profileId) {
      throw new ApiError(400, 'MESSAGE_FORWARD_INVALID');
    }
    const sourceRef = db.doc(`private_messages/${sourceMessageId}`);
    const sourceSnap = await sourceRef.get();
    if (!sourceSnap.exists) throw new ApiError(404, 'MESSAGE_NOT_FOUND');
    const source = sourceSnap.data() || {};
    await requireChat(db, String(source.chatId || ''), profileId);
    if (!MESSAGE_TYPES.has(source.type) || source.type === 'call') {
      throw new ApiError(400, 'MESSAGE_TYPE_CANNOT_FORWARD');
    }
    const targetSnap = await db.doc(`users/${targetUserId}`).get();
    if (!targetSnap.exists || targetSnap.data()?.banned === true || targetSnap.data()?.frozen === true) {
      throw new ApiError(404, 'RECIPIENT_NOT_AVAILABLE');
    }
    await assertNotBlocked(db, profileId, targetUserId);
    const target = targetSnap.data() || {};
    const now = Date.now();
    const chatId = chatIdFor(profileId, targetUserId);
    const chatRef = db.doc(`private_chats/${chatId}`);
    const chatSnap = await chatRef.get();
    const existing = chatSnap.exists ? chatSnap.data() || {} : {};
    const oldMeta = existing.participantMeta && typeof existing.participantMeta === 'object'
      ? existing.participantMeta : {};
    const senderMeta = profileMeta(body.senderMeta || {});
    const recipientMeta = profileMeta({
      name: target.name,
      handle: target.handle,
      avatar: target.avatar || target.photoURL || target.photoUrl,
    });
    const forwarded = {
      id: db.collection('private_messages').doc().id,
      chatId,
      senderId: profileId,
      recipientId: targetUserId,
      type: source.type,
      createdAt: now,
      forwardedFrom: {
        senderId: text(source.senderId, 20),
        senderName: text(body.forwardedFromName, 100) || 'İstifadəçi',
      },
    };
    for (const field of ['text', 'audioUrl', 'audioDurationMs', 'mediaUrl', 'mediaMime', 'fileName', 'locationLat', 'locationLng']) {
      if (source[field] !== undefined) forwarded[field] = source[field];
    }
    const batch = db.batch();
    batch.set(chatRef, {
      chatId,
      participants: [profileId, targetUserId].sort(),
      participantMeta: {
        ...oldMeta,
        [profileId]: senderMeta,
        [targetUserId]: recipientMeta,
      },
      lastMessage: messagePreview(forwarded),
      lastMessageSenderId: profileId,
      lastMessageId: forwarded.id,
      lastMessageAt: now,
      lastMessageDeliveredAt: 0,
      lastMessageReadAt: 0,
      updatedAt: now,
    }, { merge: true });
    batch.create(db.doc(`private_messages/${forwarded.id}`), forwarded);
    await batch.commit();
    // Forwarded messages are new messages too: notify every registered device
    // for the recipient using the same server-side FCM path as normal messages.
    await sendMessagePush(db, forwarded, { senderName: senderMeta.name });
    return sendJson(res, 200, { message: forwarded });
  }

  if (action === 'block' || action === 'unblock') {
    const targetUserId = text(body.targetUserId, 20);
    if (!/^\d{1,20}$/.test(targetUserId) || targetUserId === profileId) {
      throw new ApiError(400, 'BLOCK_TARGET_INVALID');
    }
    const target = await db.doc(`users/${targetUserId}`).get();
    if (!target.exists) throw new ApiError(404, 'USER_NOT_FOUND');
    await db.doc(`blocks/${profileId}_${targetUserId}`).set({
      blockerId: profileId,
      blockedId: targetUserId,
      createdAt: Date.now(),
      removed: action === 'unblock',
    });
    return sendJson(res, 200, { success: true });
  }

  if (action === 'report') {
    const targetUserId = text(body.targetUserId, 20);
    const reason = text(body.reason, 1000);
    if (!/^\d{1,20}$/.test(targetUserId) || targetUserId === profileId || !reason) {
      throw new ApiError(400, 'REPORT_FIELDS_INVALID');
    }
    await db.collection('reports').add({
      reporterId: profileId,
      targetUserId,
      reason,
      type: 'message',
      createdAt: Date.now(),
      status: 'pending',
    });
    return sendJson(res, 200, { success: true });
  }

  if (action === 'edit') {
    const messageId = text(body.messageId, 180);
    const nextText = text(body.text, 2000);
    if (!ID_PATTERN.test(messageId) || !nextText) throw new ApiError(400, 'MESSAGE_EDIT_INVALID');
    const ref = db.doc(`private_messages/${messageId}`);
    const snap = await ref.get();
    if (!snap.exists) throw new ApiError(404, 'MESSAGE_NOT_FOUND');
    const old = snap.data();
    if (old.senderId !== profileId) throw new ApiError(403, 'MESSAGE_OWNER_REQUIRED');
    await requireChat(db, String(old.chatId), profileId);
    const editedAt = Date.now();
    await ref.update({ text: nextText, editedAt });
    const latest = await listMessages(db, String(old.chatId));
    const newest = latest[latest.length - 1];
    if (newest?.id === messageId) {
      await db.doc(`private_chats/${old.chatId}`).set({
        lastMessage: messagePreview({ ...old, text: nextText }),
        lastMessageId: old.id,
        lastMessageAt: Number(old.createdAt) || editedAt,
        updatedAt: editedAt,
      }, { merge: true });
    }
    return sendJson(res, 200, { success: true, editedAt });
  }

  if (action === 'delete') {
    const messageId = text(body.messageId, 180);
    const chatId = text(body.chatId, 180);
    await requireChat(db, chatId, profileId);
    const ref = db.doc(`private_messages/${messageId}`);
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.chatId !== chatId) throw new ApiError(404, 'MESSAGE_NOT_FOUND');
    await ref.delete();
    await refreshPreview(db, chatId);
    return sendJson(res, 200, { success: true });
  }

  if (action === 'clear') {
    const chatId = text(body.chatId, 180);
    await requireChat(db, chatId, profileId);
    const snap = await db.collection('private_messages').where('chatId', '==', chatId).get();
    for (let offset = 0; offset < snap.docs.length; offset += 450) {
      const batch = db.batch();
      snap.docs.slice(offset, offset + 450).forEach((doc) => batch.delete(doc.ref));
      await batch.commit();
    }
    await db.doc(`private_chats/${chatId}`).set({ lastMessage: '', lastMessageSenderId: '', lastMessageId: '', lastMessageAt: 0, lastMessageDeliveredAt: 0, lastMessageReadAt: 0, updatedAt: Date.now() }, { merge: true });
    return sendJson(res, 200, { success: true });
  }

  if (action === 'status-bulk') {
    const chatId = text(body.chatId, 180);
    const messageIds = Array.isArray(body.messageIds)
      ? [...new Set(body.messageIds.map((id) => text(id, 180)).filter((id) => ID_PATTERN.test(id)))].slice(0, 100)
      : [];
    if (!messageIds.length && !(Number(body.readAt) > 0)) return sendJson(res, 200, { updated: 0 });
    await requireChat(db, chatId, profileId);
    const refs = messageIds.map((id) => db.doc(`private_messages/${id}`));
    const snaps = await Promise.all(refs.map((ref) => ref.get()));
    const now = Date.now();
    const patch = {};
    if (Number(body.deliveredAt) > 0) patch.deliveredAt = Number(body.deliveredAt);
    if (Number(body.readAt) > 0) {
      patch.readAt = Number(body.readAt);
      patch.deliveredAt = patch.deliveredAt || now;
    }
    const batch = db.batch();
    let updated = 0;
    snaps.forEach((snap) => {
      if (!snap.exists || snap.data()?.chatId !== chatId || snap.data()?.recipientId !== profileId) return;
      const current = snap.data() || {};
      const next = {};
      if (patch.deliveredAt && !current.deliveredAt) next.deliveredAt = patch.deliveredAt;
      if (patch.readAt && !current.readAt) next.readAt = patch.readAt;
      if (Object.keys(next).length) {
        batch.update(snap.ref, next);
        updated += 1;
      }
    });
    const chatRef = db.doc(`private_chats/${chatId}`);
    if (updated) await batch.commit();
    const latestSnap = await chatRef.get();
    const latestData = latestSnap.exists ? (latestSnap.data() || {}) : {};
    if (messageIds.includes(String(latestData.lastMessageId || ''))) {
      const latestMessage = snaps.find((snap) => snap.exists && String(snap.id) === String(latestData.lastMessageId))?.data() || {};
      if (latestMessage.senderId !== profileId) {
        const statusPatch = { updatedAt: now };
        if (Number(body.deliveredAt) > 0 || Number(body.readAt) > 0) statusPatch.lastMessageDeliveredAt = Number(latestMessage.deliveredAt) || patch.deliveredAt || now;
        if (Number(body.readAt) > 0) statusPatch.lastMessageReadAt = Number(latestMessage.readAt) || patch.readAt || now;
        await chatRef.set(statusPatch, { merge: true });
      }
    }
    if (Number(body.readAt) > 0 && updated > 0) {
      // Do not scan the entire message history on every read receipt. New chats
      // maintain unreadCounts transactionally when a message is created/read.
      // Only legacy chats without a counter need a one-time backfill.
      const initialChat = await chatRef.get();
      const initialCounts = initialChat.exists && initialChat.data()?.unreadCounts
        && typeof initialChat.data().unreadCounts === 'object'
        && !Array.isArray(initialChat.data().unreadCounts)
        ? initialChat.data().unreadCounts : {};
      const hasCounter = Object.prototype.hasOwnProperty.call(initialCounts, String(profileId));
      let legacyUnread = null;
      if (!hasCounter) {
        const received = await db.collection('private_messages').where('chatId', '==', chatId).get();
        legacyUnread = received.docs.reduce((count, doc) => {
          const message = doc.data() || {};
          return count + (String(message.recipientId || '') === String(profileId) && !message.readAt ? 1 : 0);
        }, 0);
      }
      await db.runTransaction(async (transaction) => {
        const freshChat = await transaction.get(chatRef);
        const freshData = freshChat.exists ? (freshChat.data() || {}) : {};
        const freshCounts = freshData.unreadCounts && typeof freshData.unreadCounts === 'object'
          && !Array.isArray(freshData.unreadCounts) ? freshData.unreadCounts : {};
        const current = Math.max(0, Number(freshCounts[String(profileId)]) || 0);
        const next = Object.prototype.hasOwnProperty.call(freshCounts, String(profileId))
          ? Math.max(0, current - updated)
          : Math.max(0, Number(legacyUnread) || 0);
        transaction.set(chatRef, {
          unreadCounts: { [profileId]: next },
          updatedAt: now,
        }, { merge: true });
      });
    }
    return sendJson(res, 200, { updated });
  }

  if (action === 'status') {
    const messageId = text(body.messageId, 180);
    const ref = db.doc(`private_messages/${messageId}`);
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.recipientId !== profileId) throw new ApiError(403, 'MESSAGE_STATUS_DENIED');
    await requireChat(db, String(snap.data().chatId), profileId);
    const patch = {};
    if (Number(body.deliveredAt) > 0) patch.deliveredAt = Number(body.deliveredAt);
    if (Number(body.readAt) > 0) {
      patch.readAt = Number(body.readAt);
      patch.deliveredAt = patch.deliveredAt || Number(body.deliveredAt) || Date.now();
    }
    if (Object.keys(patch).length) {
      await ref.update(patch);
      const message = { ...snap.data(), ...patch };
      const chatRef = db.doc(`private_chats/${String(message.chatId)}`);
      const chatSnap = await chatRef.get();
      const chatData = chatSnap.exists ? (chatSnap.data() || {}) : {};
      if (String(chatData.lastMessageId || '') === messageId && message.senderId !== profileId) {
        const statusPatch = { updatedAt: Date.now() };
        if (message.deliveredAt) statusPatch.lastMessageDeliveredAt = Number(message.deliveredAt) || 0;
        if (message.readAt) statusPatch.lastMessageReadAt = Number(message.readAt) || 0;
        await chatRef.set(statusPatch, { merge: true });
      }
    }
    return sendJson(res, 200, { success: true });
  }

  throw new ApiError(400, 'MESSAGE_ACTION_INVALID');
}

async function refreshPreview(db, chatId) {
  const messages = await listMessages(db, chatId);
  const latest = messages[messages.length - 1];
  await db.doc(`private_chats/${chatId}`).set({
    lastMessage: latest ? messagePreview(latest) : '',
    lastMessageSenderId: latest ? String(latest.senderId || '') : '',
    lastMessageId: latest ? String(latest.id || '') : '',
    lastMessageAt: latest ? Number(latest.createdAt) || 0 : 0,
    lastMessageDeliveredAt: Number(latest?.deliveredAt) || 0,
    lastMessageReadAt: Number(latest?.readAt) || 0,
    updatedAt: Date.now(),
  }, { merge: true });
}

module.exports = async function privateMessages(req, res) {
  if (applyCors(req, res, 'GET, POST, OPTIONS')) return;
  const action = String(req.query?.action || '');
  const profileId = text(req.method === 'GET' ? req.query?.profileId : req.body?.profileId, 20);
  try {
    const db = getAdminFirestore();
    if (req.method === 'GET') {
      const identity = await authenticate(req, db, profileId);
      return await handleGet(req, res, db, profileId, action, identity);
    }
    if (req.method === 'POST') {
      const identity = await authenticate(req, db, profileId);
      return await handlePost(req, res, db, profileId, action, identity);
    }
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 500;
    const code = error instanceof ApiError ? error.code : 'PRIVATE_MESSAGES_FAILED';
    if (status >= 500) console.error('[PrivateMessages API]', error);
    return sendJson(res, status, { error: code });
  }
};
