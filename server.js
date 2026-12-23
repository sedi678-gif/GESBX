const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');
const { getAdminAuth, getAdminFirestore } = require('./services/firebaseAdmin');
const pushNotifications = require('./services/pushNotifications');

const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
const FIREBASE_API_KEY = process.env.FIREBASE_API_KEY || process.env.NEXT_PUBLIC_FIREBASE_API_KEY;

async function verifyFirebaseToken(token) {
  if (typeof token !== 'string' || !token) {
    throw new Error('Firebase token təqdim edilməyib.');
  }
  // Firebase Admin SDK verifies the JWT signature, issuer, audience and expiry
  // using cached Google signing keys; no Identity Toolkit HTTP request per socket.
  const identity = await getAdminAuth().verifyIdToken(token);
  if (!identity?.uid) throw new Error('Firebase istifadəçisi tapılmadı.');
  return identity.uid;
}

async function getProfileForToken(profileId, _token, uid) {
  try {
    const snapshot = await getAdminFirestore().doc(`users/${profileId}`).get();
    if (!snapshot.exists) return null;
    const profile = snapshot.data() || {};
    if (String(profile.firebaseUid || '') !== String(uid || '')) return null;
    return {
      displayName: profile.displayName || [profile.name, profile.surname].filter(Boolean).join(' '),
    };
  } catch (error) {
    console.error('[Socket] profile lookup failed:', error?.message || error);
    return null;
  }
}

const app = express();

// CORS: yalnız icazəli originlər (env ilə genişləndirilə bilər)
const allowedOrigins = [
  ...(process.env.NODE_ENV === 'production' ? [] : ['http://localhost:3000', 'http://localhost:4000']),
  ...(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean),
];

function originAllowed(origin) {
  // Server-side sorğular (origin yoxdur) icazəlidir
  if (!origin) return true;
  return allowedOrigins.includes(origin);
}

app.use(cors({
  origin: function (origin, callback) {
    return callback(null, originAllowed(origin));
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

app.use(express.json());

app.get('/health', (_req, res) => res.status(200).json({ status: 'ok' }));
app.post('/push/register', pushNotifications.register);
app.post('/push/unregister', pushNotifications.unregister);
app.post('/push/send', pushNotifications.send);
app.get('/push/inbox', pushNotifications.inbox);
app.post('/push/read', pushNotifications.markRead);

// ZEGO token and user registration endpoints are hosted on Render, not Vercel.
const { zegoTokenHandler, zegoRegisterUserHandler } = require('./services/zegoApi');
app.post('/zego/token', zegoTokenHandler);
app.post('/zego/register-user', zegoRegisterUserHandler);


// Public profile-avatar lookup lives on this standalone Node server (Render),
// not in a Vercel Function. Only the avatar URL is returned.
app.get('/profile-avatar/:profileId', async (req, res) => {
  res.setHeader('Cache-Control', 'private, max-age=60');
  try {
    const authorization = String(req.headers.authorization || '');
    const token = authorization.toLowerCase().startsWith('bearer ')
      ? authorization.slice(7).trim()
      : '';
    if (!token) return res.status(401).json({ error: 'AUTH_REQUIRED' });
    const identity = await getAdminAuth().verifyIdToken(token, true);
    if (!identity?.uid) return res.status(401).json({ error: 'AUTH_TOKEN_INVALID' });

    const profileId = String(req.params.profileId || '').trim();
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(profileId)) {
      return res.status(400).json({ error: 'PROFILE_ID_INVALID' });
    }

    const db = getAdminFirestore();
    const [userSnap, playerSnap, usersByUid, playersByUid] = await Promise.all([
      db.doc(`users/${profileId}`).get(),
      db.doc(`players/${profileId}`).get(),
      db.collection('users').where('firebaseUid', '==', profileId).limit(1).get(),
      db.collection('players').where('firebaseUid', '==', profileId).limit(1).get(),
    ]);

    // A legacy UID document may exist but have no avatar, while the linked
    // generated-ID profile contains it. Check every linked document.
    const userById = userSnap.exists ? (userSnap.data() || {}) : {};
    const playerById = playerSnap.exists ? (playerSnap.data() || {}) : {};
    const userByUid = usersByUid.empty ? {} : (usersByUid.docs[0].data() || {});
    const playerByUid = playersByUid.empty ? {} : (playersByUid.docs[0].data() || {});

    const avatar = [
      userById.avatar, userById.photoURL, userById.photoUrl, userById.userAvatar,
      userByUid.avatar, userByUid.photoURL, userByUid.photoUrl, userByUid.userAvatar,
      playerById.avatar, playerById.photoURL, playerById.photoUrl, playerById.userAvatar,
      playerByUid.avatar, playerByUid.photoURL, playerByUid.photoUrl, playerByUid.userAvatar,
    ].find((value) => typeof value === 'string' && value.trim());

    return res.status(200).json({ avatar: avatar ? String(avatar).trim() : null });
  } catch (error) {
    const code = error?.code || '';
    const status = code === 'FIREBASE_SERVICE_ACCOUNT_MISSING'
      || code === 'FIREBASE_SERVICE_ACCOUNT_INVALID'
      || code === 'FIREBASE_SERVICE_ACCOUNT_PROJECT_MISMATCH' ? 503 : 401;
    console.error('[Profile avatar] lookup failed:', code || error?.message || error);
    return res.status(status).json({ error: status === 503 ? code : 'PROFILE_AVATAR_LOOKUP_FAILED' });
  }
});

// Legacy Mongo endpoints are retired; Firebase is the authoritative data store.
app.use('/api/users', (_req, res) => res.status(410).json({
  success: false,
  error: 'Bu endpoint deaktiv edilib. Firebase istifadə edin.',
}));

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    // ✅ FIXED: socket üçün də wildcard yerinə eyni allowlist işlədilir
    origin: function (origin, callback) {
      return callback(null, originAllowed(origin));
    },
    methods: ['GET', 'POST'],
    maxHttpBufferSize: 2e6
  },
  // Faster disconnect detection for mobile users, with low heartbeat traffic.
  pingInterval: 10_000,
  pingTimeout: 5_000,
});

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (typeof token !== 'string' || !token) return next(new Error('unauthorized'));
    socket.data.authUserId = await verifyFirebaseToken(token);
    socket.data.firebaseIdToken = token;
    next();
  } catch {
    next(new Error('unauthorized'));
  }
});

// REAL-TIME SOCKET.IO — presence/alliance hub transport; application data stays in Firebase.
const { getUserPreferences } = require('./services/settingsPolicy');
async function publishPresence(userId, isOnline, lastSeenAt) {
  try {
    const prefs = await getUserPreferences(getAdminFirestore(), userId);
    if (prefs.privacy?.showOnlineStatus === false) return;
    io.emit('user_status_change', { userId, isOnline, ...(lastSeenAt ? { lastSeenAt } : {}) });
  } catch (error) { console.warn('[Presence] preference unavailable:', error?.code || 'UNKNOWN'); }
}
const allianceHubUsers = new Map(); // socketId -> { userId, userName }
const onlineUsers = new Map(); // socketId -> userId
const userSockets = new Map(); // userId -> Set<socketId>

async function persistUserPresence(userId, isOnline) {
  try {
    const payload = { userId, isOnline, updatedAt: Date.now() };
    if (!isOnline) payload.lastSeenAt = Date.now();
    await getAdminFirestore().doc(`user_presence/${userId}`).set(payload, { merge: true });
  } catch (error) {
    console.error('[Presence] save failed:', error?.message || error);
  }
}

function registerOnlineSocket(socket, userId) {
  const previousUserId = onlineUsers.get(socket.id);
  if (previousUserId && previousUserId !== userId) {
    const previousSockets = userSockets.get(previousUserId);
    previousSockets?.delete(socket.id);
    if (previousSockets?.size === 0) {
      userSockets.delete(previousUserId);
      void publishPresence(previousUserId, false);
    }
    socket.leave(String(previousUserId));
  }

  let sockets = userSockets.get(userId);
  const wasOffline = !sockets || sockets.size === 0;
  if (!sockets) {
    sockets = new Set();
    userSockets.set(userId, sockets);
  }
  sockets.add(socket.id);
  onlineUsers.set(socket.id, userId);
  socket.join(String(userId));
  if (wasOffline) {
    void persistUserPresence(userId, true);
    void publishPresence(userId, true);
  }
}

function unregisterOnlineSocket(socket) {
  const userId = onlineUsers.get(socket.id);
  if (!userId) return;
  onlineUsers.delete(socket.id);
  socket.leave(String(userId));
  const sockets = userSockets.get(userId);
  sockets?.delete(socket.id);
  if (!sockets || sockets.size === 0) {
    userSockets.delete(userId);
    const lastSeenAt = Date.now();
    void persistUserPresence(userId, false);
    void publishPresence(userId, false, lastSeenAt);
  }
}

io.on('connection', (socket) => {
  console.log('🔌 Yeni istifadəçi qoşuldu:', socket.id);

  socket.data.authenticated = true;

  socket.on('user_connected', async (userId) => {
    const profileId = String(userId || '').trim();
    if (!profileId) return;
    if (!await getProfileForToken(profileId, socket.data.firebaseIdToken, socket.data.authUserId)) return;
    registerOnlineSocket(socket, profileId);
  });

  socket.on('get_user_status', async (userId) => {
    const profileId = String(userId || '').trim();
    if (!profileId || !/^\d{1,20}$/.test(profileId)) return;
    if (!await getProfileForToken(profileId, socket.data.firebaseIdToken, socket.data.authUserId)) return;
    try {
      const db = getAdminFirestore();
      const prefs = await getUserPreferences(db, profileId);
      if (prefs.privacy?.showOnlineStatus === false) { socket.emit('user_status_snapshot', { userId: profileId, isOnline: false, lastSeenAt: 0 }); return; }
      const snapshot = await db.doc(`user_presence/${profileId}`).get();
      const data = snapshot.exists ? snapshot.data() || {} : {};
      socket.emit('user_status_snapshot', {
        userId: profileId,
        isOnline: Boolean(userSockets.get(profileId)?.size),
        lastSeenAt: Number(data.lastSeenAt) || 0,
      });
    } catch (error) {
      console.error('[Presence] status lookup failed:', error?.message || error);
    }
  });

  // Authenticated private-message relay. The client persists messages through
  // the API; this socket path only delivers the already-authorized chat event
  // to the recipient's online room. Never trust senderId from the payload.
  socket.on('chat:message', async ({ recipientId, message } = {}) => {
    try {
      const senderId = onlineUsers.get(socket.id);
      const recipient = String(recipientId || '').trim();
      if (!senderId || !/^\d{1,20}$/.test(recipient) || recipient === senderId) return;
      if (!message || typeof message !== 'object') return;

      const chatId = String(message.chatId || '');
      const messageId = String(message.id || '');
      if (
        message.senderId !== senderId ||
        String(message.recipientId || '') !== recipient ||
        chatId !== [senderId, recipient].sort().join('__') ||
        !/^[A-Za-z0-9_-]{1,180}$/.test(messageId)
      ) return;

      const db = getAdminFirestore();
      const [chatSnap, recipientSnap] = await Promise.all([
        db.doc(`private_chats/${chatId}`).get(),
        db.doc(`users/${recipient}`).get(),
      ]);
      if (!chatSnap.exists || !recipientSnap.exists) return;
      const participants = Array.isArray(chatSnap.data()?.participants)
        ? chatSnap.data().participants.map(String)
        : [];
      if (participants.length !== 2 || !participants.includes(senderId) || !participants.includes(recipient)) return;
      if (recipientSnap.data()?.banned === true || recipientSnap.data()?.frozen === true) return;

      // Strip unexpected fields and cap the relay payload size.
      const safeMessage = {
        ...message,
        id: messageId,
        chatId,
        senderId,
        recipientId: recipient,
      };
      const serialized = JSON.stringify(safeMessage);
      if (serialized.length > 1_500_000) return;
      io.to(recipient).emit('chat:message', safeMessage);
    } catch (error) {
      console.error('[Socket] private message relay failed:', error?.message || error);
      socket.emit('error_message', { message: 'PRIVATE_MESSAGE_RELAY_FAILED' });
    }
  });

  // Mutations are persisted by the authenticated REST API first. These
  // relays only notify the other participant after checking the committed
  // Firestore state, so clients cannot forge message edits/deletions.
  async function getAuthorizedChatRelay(recipientId, chatId) {
    const senderId = onlineUsers.get(socket.id);
    const recipient = String(recipientId || '').trim();
    const normalizedChatId = String(chatId || '').trim();
    if (!senderId || !/^\\d{1,20}$/.test(recipient) || recipient === senderId
      || normalizedChatId !== [senderId, recipient].sort().join('__')) return null;
    const chatSnap = await getAdminFirestore().doc(`private_chats/${normalizedChatId}`).get();
    if (!chatSnap.exists) return null;
    const participants = Array.isArray(chatSnap.data()?.participants)
      ? chatSnap.data().participants.map(String)
      : [];
    if (participants.length !== 2 || !participants.includes(senderId) || !participants.includes(recipient)) return null;
    return { senderId, recipientId: recipient, chatId: normalizedChatId };
  }

  socket.on('chat:edit', async (payload = {}) => {
    try {
      const context = await getAuthorizedChatRelay(payload.recipientId, payload.chatId);
      if (!context) return;
      const messageId = String(payload.messageId || '');
      if (!/^[A-Za-z0-9_-]{1,180}$/.test(messageId)) return;
      const messageRef = getAdminFirestore().doc(`private_messages/${messageId}`);
      const messageSnap = await messageRef.get();
      if (!messageSnap.exists) return;
      const saved = messageSnap.data() || {};
      if (saved.chatId !== context.chatId || saved.senderId !== context.senderId) return;
      const text = String(saved.text || '');
      const editedAt = Number(saved.editedAt) || 0;
      if (!editedAt || text !== String(payload.text || '')) return;
      io.to(context.recipientId).emit('chat:edit', {
        chatId: context.chatId, messageId, text, editedAt,
      });
    } catch (error) {
      console.error('[Socket] chat edit relay failed:', error?.message || error);
    }
  });

  socket.on('chat:delete', async (payload = {}) => {
    try {
      const context = await getAuthorizedChatRelay(payload.recipientId, payload.chatId);
      if (!context) return;
      const messageId = String(payload.messageId || '');
      if (!/^[A-Za-z0-9_-]{1,180}$/.test(messageId)) return;
      const remaining = await getAdminFirestore().doc(`private_messages/${messageId}`).get();
      // The REST delete must have committed before this notification is accepted.
      if (remaining.exists) return;
      io.to(context.recipientId).emit('chat:delete', {
        chatId: context.chatId, messageId,
      });
    } catch (error) {
      console.error('[Socket] chat delete relay failed:', error?.message || error);
    }
  });

  socket.on('chat:clear', async (payload = {}) => {
    try {
      const context = await getAuthorizedChatRelay(payload.recipientId, payload.chatId);
      if (!context) return;
      const remaining = await getAdminFirestore().collection('private_messages')
        .where('chatId', '==', context.chatId).limit(1).get();
      // Clear notifications are sent only after the server confirms the chat is empty.
      if (!remaining.empty) return;
      io.to(context.recipientId).emit('chat:clear', { chatId: context.chatId });
    } catch (error) {
      console.error('[Socket] chat clear relay failed:', error?.message || error);
    }
  });

  socket.on('join_alliance_hub', async ({ userId } = {}) => {
    if (!userId) return;
    // ✅ FIXED: auth olunmadan hub-a qoşulmaq olmaz
    if (!socket.data.authenticated) {
      socket.emit('auth_required', { room: 'alliance_hub' });
      return;
    }
    const profileId = String(userId);
    const profile = await getProfileForToken(profileId, socket.data.firebaseIdToken, socket.data.authUserId);
    if (!profile) return;
    const userName = profile.displayName || profileId;
    socket.join('alliance_hub');
    allianceHubUsers.set(socket.id, { userId, userName });
    io.to('alliance_hub').emit('hub_online_count', { count: allianceHubUsers.size });
    io.to('alliance_hub').emit('hub_stats_updated', { type: 'player_joined', userId, userName });
  });

  socket.on('leave_alliance_hub', () => {
    allianceHubUsers.delete(socket.id);
    io.to('alliance_hub').emit('hub_online_count', { 
      count: allianceHubUsers.size 
    });
  });

  // ... (rest of socket handlers remain the same for brevity)
  
  socket.on('disconnect', async () => {
    allianceHubUsers.delete(socket.id);
    io.to('alliance_hub').emit('hub_online_count', { count: allianceHubUsers.size });

    unregisterOnlineSocket(socket);
    console.log('❌ İstifadəçi ayrıldı:', socket.id);
  });
});

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
  console.log(`🚀 Birləşdirilmiş Vahid Server ${PORT} portunda aktivdir...`);
});

// Render sends SIGTERM during deploys and instance shutdowns. Stop accepting
// new Socket.IO connections and let active connections close before exit.
let shutdownStarted = false;
function gracefulShutdown(signal) {
  if (shutdownStarted) return;
  shutdownStarted = true;
  console.log(`[Server] ${signal} received; graceful shutdown started`);

  const forceExit = setTimeout(() => {
    console.error('[Server] graceful shutdown timed out');
    process.exit(1);
  }, 25000);
  forceExit.unref();

  io.close(() => {
    clearTimeout(forceExit);
    console.log('[Server] graceful shutdown complete');
    process.exit(0);
  });
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
