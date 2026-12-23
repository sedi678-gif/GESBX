const crypto = require('node:crypto');
const { z } = require('zod');
let onDocumentCreated;
try {
  ({ onDocumentCreated } = require('firebase-functions/v2/firestore'));
} catch {
  // The Vercel fallback uses the transaction handlers directly; document
  // triggers remain deployed and active only in the Firebase Functions runtime.
  onDocumentCreated = (_options, _handler) => null;
}
const { getMessaging } = require('firebase-admin/messaging');
const { INVITE_RESPONSE_MS, inviteIsPending, inviteRecipientMatches } = require('./soloArenaInvitePolicy');
const { isXpEnabled } = require('./xpEngine');
const {
  OFFLINE_DEFENDER_COOLDOWN_MS,
  offlineDefenderCooldownDocumentId,
  isOfflineDefenderCooldownActive,
} = require('./offlineDefenderCooldown');
const {
  db,
  HttpsError,
  secureCallable,
  getOwnedPlayer,
  FieldValue,
} = require('./security');

const queueSchema = z.object({ userId: z.string().regex(/^\d{1,20}$/) }).strict();
const offlineListSchema = queueSchema;
const offlineStartSchema = z.object({
  userId: z.string().regex(/^\d{1,20}$/),
  opponentPlayerId: z.string().regex(/^\d{1,20}$/),
}).strict();
const inviteActionSchema = z.object({
  userId: z.string().regex(/^\d{1,20}$/),
  inviteId: z.string().regex(/^[A-Za-z0-9_-]{10,180}$/),
}).strict();
const QUEUE_FRESH_MS = 45_000;
const MAX_QUEUE_SCAN = 12;
const MAX_ONLINE_SCAN = 12;
const MAX_OFFLINE_SCAN = 12;
const PRESENCE_STALE_MS = 45_000;
const ENERGY = 35;
const MAX_DEFENSE_SEQUENCE = 11;
// Temporary test window: disable repeat-attack cooldown until public launch.
const ATTACK_COOLDOWN_MS = 0;
const ARENA_CARD_IDS = ['sehrbaz', '2x', 'qaya', 'casus', 'duman', 'joker', 'guzgu', 'tikanli', 'ogru', 'felaket', 'qutb'];
const DEFAULT_DEFENSE_LOADOUT = ['ogru', 'felaket', 'qutb', 'guzgu', 'duman'];
const ARENA_CARD_COSTS = { sehrbaz: 5, '2x': 5, qaya: 5, casus: 5, duman: 4, joker: 4, guzgu: 4, tikanli: 4, ogru: 3, felaket: 3, qutb: 3 };
const TURN_MS = 10_000;

function displayName(player, playerId) {
  return String(player?.displayName || player?.username || player?.name || `Oyunçu ${playerId}`)
    .trim()
    .slice(0, 32);
}

function arenaEffects() {
  return {
    pendingDoubleFor: null,
    pendingHideNext: false,
    frozenUntil: { home: 0, away: 0 },
    lastPlay: null,
    lastCounterOk: false,
    countered: null,
    forcedReplay: null,
    slave: null,
    clickEvent: null,
    spyReveal: {},
    jokerMimic: null,
    chain: [],
    lastSummary: '',
    lastEvents: [],
  };
}

function activeShields(player, now) {
  return Array.isArray(player?.activeShields)
    ? player.activeShields.filter((item) => Number(item?.expiresAt) > now)
    : [];
}

function cooldownRef(attackerId, targetId) {
  return db.doc(`solo_arena_attack_cooldowns/${attackerId}_${targetId}`);
}

// Offline protection is defender-wide: one successful attack blocks every
// other attacker for three hours, not just the attacker who created the match.
function offlineDefenderCooldownRef(targetId) {
  return db.doc(`solo_arena_defender_cooldowns/${offlineDefenderCooldownDocumentId(targetId)}`);
}

function cooldownActive(snapshot, now) {
  void snapshot;
  void now;
  return false;
}

function timestampMillis(value) {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  return Number(value) || 0;
}

function identityVerified(player) {
  return timestampMillis(player?.identityVerifiedAt) > 0;
}

function sharesAlliance(first, second) {
  const firstId = String(first?.allianceId || '').trim();
  const secondId = String(second?.allianceId || '').trim();
  return Boolean(firstId && secondId && firstId === secondId);
}

function hasPositiveXp(player) {
  return Number(player?.xp || 0) > 0;
}

function presenceIsOnline(snapshot, now) {
  if (!snapshot?.exists) return false;
  const data = snapshot.data() || {};
  const updatedAt = timestampMillis(data.updatedAt);
  return data.isOnline === true && updatedAt > 0 && now - updatedAt < PRESENCE_STALE_MS;
}

async function hasSuitableOnlineOpponent(tx, own, now) {
  const presenceSnap = await tx.get(
    db.collection('app_presence').where('isOnline', '==', true).limit(MAX_ONLINE_SCAN)
  );
  const docs = presenceSnap.docs.filter((doc) =>
    doc.id !== own.playerId
    && presenceIsOnline(doc, now)
    && typeof doc.data()?.firebaseUid === 'string'
  );
  if (!docs.length) return false;

  const playerSnaps = await Promise.all(docs.map((doc) => tx.get(db.doc(`players/${doc.id}`))));
  const userSnaps = await Promise.all(docs.map((doc) => tx.get(db.doc(`users/${doc.id}`))));
  const cooldownSnaps = await Promise.all(docs.map((doc) => tx.get(cooldownRef(own.playerId, doc.id))));
  const ticketSnaps = await Promise.all(docs.map((doc) => tx.get(db.doc(`solo_arena_queue/${doc.data().firebaseUid}`))));
  const matchSnaps = await Promise.all(docs.map((doc, index) => {
    const ticket = ticketSnaps[index].exists ? ticketSnaps[index].data() : null;
    const matchId = ticket?.state === 'matched' ? String(ticket.matchId || '') : '';
    return matchId ? tx.get(db.doc(`arena_matches/${matchId}`)) : Promise.resolve(null);
  }));

  return docs.some((doc, index) => {
    const playerSnap = playerSnaps[index];
    const userSnap = userSnaps[index];
    if (!playerSnap.exists || !userSnap.exists) return false;
    const player = playerSnap.data();
    const user = userSnap.data();
    const candidateUid = String(doc.data()?.firebaseUid || '');
    const ticket = ticketSnaps[index].exists ? ticketSnaps[index].data() : null;
    const activeMatch = matchSnaps[index];
    const hasActiveMatch = Boolean(activeMatch?.exists && activeMatch.data().status !== 'closed');
    return !hasActiveMatch
      && player.firebaseUid === candidateUid
      && user.firebaseUid === candidateUid
      && player.banned !== true && player.frozen !== true
      && user.banned !== true && user.frozen !== true
      && identityVerified(player)
      && isXpEnabled(player)
      && hasPositiveXp(player)
      && !sharesAlliance(own.player, player)
      && activeShields(player, now).length === 0
      && !cooldownActive(cooldownSnaps[index], now)
      && !(ticket?.state === 'matched' && hasActiveMatch);
  });
}

function arenaDefenseLoadout(player, playerId, matchId) {
  const stored = Array.isArray(player?.arenaDefenseLoadout)
    ? player.arenaDefenseLoadout
    : Array.isArray(player?.defenseLoadout) ? player.defenseLoadout : [];
  const sequence = [];
  const counts = new Map();
  let energyCost = 0;
  for (const raw of stored) {
    const id = String(raw || '').trim();
    if (!ARENA_CARD_IDS.includes(id)) continue;
    const nextCount = (counts.get(id) || 0) + 1;
    const nextEnergy = energyCost + (ARENA_CARD_COSTS[id] || 0);
    if (nextCount > 3 || sequence.length >= MAX_DEFENSE_SEQUENCE || nextEnergy > ENERGY) continue;
    counts.set(id, nextCount);
    sequence.push(id);
    energyCost = nextEnergy;
  }
  if (!sequence.length) sequence.push(...DEFAULT_DEFENSE_LOADOUT);
  const uniqueCards = [...new Set(sequence)];
  return {
    sequence,
    loadout: {
      playerId,
      matchId,
      cards: uniqueCards.map((cardId) => ({ cardId, maxUses: 3, used: 0, remaining: 3 })),
    },
  };
}

function makeMatch({ matchId, home, away, now, offlineOpponent = false }) {
  const offlineDefense = offlineOpponent ? arenaDefenseLoadout(away.player, away.playerId, matchId) : null;
  const homePlayerIds = [home.playerId, null, null, null, null];
  const awayPlayerIds = [away.playerId, null, null, null, null];
  const playerState = (playerId, side) => ({
    playerId,
    role: 'LIDER',
    side,
    slotIndex: 0,
    energy: ENERGY,
    maxEnergy: ENERGY,
  });
  return {
    matchId,
    status: 'active',
    phase: 'loadout',
    createdBy: home.playerId,
    homePlayerIds,
    awayPlayerIds,
    participantIds: [...new Set([home.playerId, away.playerId, home.uid, away.uid])],
    players: {
      [home.playerId]: playerState(home.playerId, 'home'),
      [away.playerId]: playerState(away.playerId, 'away'),
    },
    displayNames: {
      [home.playerId]: displayName(home.player, home.playerId),
      [away.playerId]: displayName(away.player, away.playerId),
    },
    currentTurn: home.playerId,
    turnSide: 'home',
    turnSlotIndex: 0,
    turnIndex: 0,
    turnSeq: 0,
    turnStartedAt: now,
    turnExpiresAt: now + TURN_MS,
    turnDuration: TURN_MS,
    lastActionId: null,
    lastActionTurnSeq: -1,
    loadouts: offlineOpponent ? { [away.playerId]: offlineDefense.loadout } : {},
    offlineDefenseSequence: offlineOpponent ? offlineDefense.sequence : [],
    usedActionIds: {},
    gameMode: '1v1',
    homeAllianceId: String(home.player?.allianceId || ''),
    awayAllianceId: String(away.player?.allianceId || ''),
    reaction: null,
    result: null,
    sideScores: { home: 0, away: 0 },
    scoreHistory: [],
    effects: arenaEffects(),
    energyStart: ENERGY,
    energyMax: ENERGY,
    schemaVersion: 1,
    matchType: 'solo_random',
    xpSettlementVersion: 2,
    offlineOpponentId: offlineOpponent ? away.playerId : null,
    createdAt: now,
    updatedAt: now,
  };
}

function writeAllianceLiveArenaChatNotices(tx, match, now) {
  const homeId = String(match.homePlayerIds?.find(Boolean) || '');
  const awayId = String(match.awayPlayerIds?.find(Boolean) || '');
  const sides = [
    {
      allianceId: String(match.homeAllianceId || ''),
      playerId: homeId,
      fighterName: String(match.displayNames?.[homeId] || 'Oyunçu'),
      opponentName: String(match.displayNames?.[awayId] || 'Rəqib'),
    },
    {
      allianceId: String(match.awayAllianceId || ''),
      playerId: awayId,
      fighterName: String(match.displayNames?.[awayId] || 'Oyunçu'),
      opponentName: String(match.displayNames?.[homeId] || 'Rəqib'),
    },
  ];
  const notifiedAlliances = new Set();
  for (const side of sides) {
    if (!side.allianceId || !side.playerId || notifiedAlliances.has(side.allianceId)) continue;
    notifiedAlliances.add(side.allianceId);
    const messageId = `live_arena_${side.allianceId}_${match.matchId}`;
    const marker = `[[LIVE_ARENA_WATCH|${match.matchId}|${side.playerId}]]`;
    tx.create(db.doc(`alliance_chat/${messageId}`), {
      allianceId: side.allianceId,
      userId: side.playerId,
      user: 'Sistem',
      text: `⚔️ ${side.fighterName} ${side.opponentName} ilə 1v1 döyüşünə başladı. Canlı izləyə bilərsən. ${marker}`,
      time: new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      createdAt: now,
    });
  }
}

function incomingInviteRef(targetUid) {
  return db.doc(`solo_arena_incoming/${targetUid}`);
}

async function createInvitePush(invite) {
  try {
    const inviteRef = db.doc(`solo_arena_invites/${invite.inviteId}`);
    const shouldSend = await db.runTransaction(async (tx) => {
      const current = await tx.get(inviteRef);
      if (!current.exists || current.data()?.status !== 'pending' || current.data()?.pushAttemptedAt) return false;
      tx.update(inviteRef, { pushAttemptedAt: Date.now() });
      return true;
    });
    if (!shouldSend) return;
    const devices = await db.collection('push_devices')
      .where('profileId', '==', String(invite.targetPlayerId))
      .get();
    const tokens = devices.docs
      .filter((doc) => doc.data()?.enabled === true && typeof doc.data()?.token === 'string' && doc.data().token.length > 40)
      .map((doc) => doc.data().token);
    if (!tokens.length) {
      console.warn('[SoloArena] incoming invite has no enabled push device:', invite.targetPlayerId);
      return;
    }
    const title = '1v1 döyüş dəvəti';
    const body = `${String(invite.inviterName || 'Oyunçu')} səni XP döyüşünə çağırır. 7 saniyə ərzində cavab ver.`;
    const result = await getMessaging().sendEachForMulticast({
      tokens,
      // Android receives a data-only high-priority message so GesbxMessagingService
      // can build the notification with its /alliance deep link while the app is closed.
      data: {
        type: 'arena_invite',
        title,
        body,
        inviteId: String(invite.inviteId),
        eventId: String(invite.inviteId),
        senderId: String(invite.inviterPlayerId),
        senderName: String(invite.inviterName || 'Oyunçu'),
        route: '/alliance',
        expiresAt: String(invite.expiresAt),
      },
      android: {
        priority: 'high',
        ttl: INVITE_RESPONSE_MS,
      },
      apns: {
        headers: {
          'apns-push-type': 'alert',
          'apns-priority': '10',
          'apns-expiration': String(Math.floor(invite.expiresAt / 1000)),
        },
        payload: { aps: { alert: { title, body }, sound: 'default' } },
      },
    });
    const stale = [];
    result.responses.forEach((response, index) => {
      if (!response.success && ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token'].includes(response.error?.code)) {
        const token = tokens[index];
        const docId = crypto.createHash('sha256').update(token).digest('hex');
        stale.push(db.doc(`push_devices/${docId}`).delete());
      }
    });
    if (stale.length) await Promise.allSettled(stale);
    if (result.failureCount) console.warn('[SoloArena] invite push partial failure:', result.failureCount);
  } catch (error) {
    console.error('[SoloArena] invite push failed:', error?.message || error);
  }
}

async function createInviteMatchTx(tx, invite, { offlineOpponent, now }) {
  const matchRef = db.collection('arena_matches').doc();
  const inviterPlayerRef = db.doc(`players/${invite.inviterPlayerId}`);
  const targetPlayerRef = db.doc(`players/${invite.targetPlayerId}`);
  const inviterUserRef = db.doc(`users/${invite.inviterPlayerId}`);
  const targetUserRef = db.doc(`users/${invite.targetPlayerId}`);
  const inviterTicketRef = db.doc(`solo_arena_queue/${invite.inviterUid}`);
  const targetTicketRef = db.doc(`solo_arena_queue/${invite.targetUid}`);
  const inviteRef = db.doc(`solo_arena_invites/${invite.inviteId}`);
  const incomingRef = incomingInviteRef(invite.targetUid);
  const pairCooldownRef = cooldownRef(invite.inviterPlayerId, invite.targetPlayerId);
  const defenderCooldownRef = offlineDefenderCooldownRef(invite.targetPlayerId);
  const [inviterPlayerSnap, targetPlayerSnap, inviterUserSnap, targetUserSnap, inviterTicketSnap, targetTicketSnap, pairCooldownSnap, defenderCooldownSnap] = await Promise.all([
    tx.get(inviterPlayerRef), tx.get(targetPlayerRef), tx.get(inviterUserRef), tx.get(targetUserRef),
    tx.get(inviterTicketRef), tx.get(targetTicketRef), tx.get(pairCooldownRef), tx.get(defenderCooldownRef),
  ]);
  const targetTicketData = targetTicketSnap.exists ? targetTicketSnap.data() : null;
  const targetPreviousMatchId = targetTicketData?.state === 'matched' ? String(targetTicketData.matchId || '') : '';
  const targetPreviousMatchSnap = targetPreviousMatchId
    ? await tx.get(db.doc(`arena_matches/${targetPreviousMatchId}`))
    : null;
  const targetHasActiveMatch = Boolean(targetPreviousMatchSnap?.exists && targetPreviousMatchSnap.data().status !== 'closed');
  const inviterPlayer = inviterPlayerSnap.exists ? inviterPlayerSnap.data() : null;
  const targetPlayer = targetPlayerSnap.exists ? targetPlayerSnap.data() : null;
  const inviterUser = inviterUserSnap.exists ? inviterUserSnap.data() : null;
  const targetUser = targetUserSnap.exists ? targetUserSnap.data() : null;
  const inviterTicket = inviterTicketSnap.exists ? inviterTicketSnap.data() : null;
  const targetTicket = targetTicketSnap.exists ? targetTicketSnap.data() : null;
  const valid = inviterPlayer && targetPlayer && inviterUser && targetUser
    && inviterPlayer.firebaseUid === invite.inviterUid && inviterUser.firebaseUid === invite.inviterUid
    && targetPlayer.firebaseUid === invite.targetUid && targetUser.firebaseUid === invite.targetUid
    && inviterPlayer.banned !== true && inviterPlayer.frozen !== true
    && targetPlayer.banned !== true && targetPlayer.frozen !== true
    && inviterUser.banned !== true && inviterUser.frozen !== true
    && targetUser.banned !== true && targetUser.frozen !== true
    && identityVerified(inviterPlayer) && identityVerified(targetPlayer)
    && isXpEnabled(inviterPlayer) && isXpEnabled(targetPlayer)
    && hasPositiveXp(inviterPlayer) && hasPositiveXp(targetPlayer)
    && !sharesAlliance(inviterPlayer, targetPlayer)
    && activeShields(targetPlayer, now).length === 0
    && !cooldownActive(pairCooldownSnap, now)
    && !isOfflineDefenderCooldownActive(defenderCooldownSnap.exists ? defenderCooldownSnap.data() : null, now)
    && inviterTicket?.state === 'invite_pending'
    && inviterTicket?.inviteId === invite.inviteId
    && targetTicket?.state !== 'invite_pending'
    && !targetHasActiveMatch;
  if (!valid) {
    tx.update(inviteRef, { status: 'cancelled', resolvedAt: now, resolutionReason: 'eligibility_changed' });
    tx.delete(incomingRef);
    if (inviterTicket?.state === 'invite_pending' && inviterTicket.inviteId === invite.inviteId) {
      tx.set(inviterTicketRef, { state: 'waiting', inviteId: null, opponentName: null, updatedAt: now }, { merge: true });
    }
    return null;
  }
  const home = { uid: invite.inviterUid, playerId: invite.inviterPlayerId, player: inviterPlayer };
  const away = { uid: invite.targetUid, playerId: invite.targetPlayerId, player: targetPlayer };
  const match = makeMatch({ matchId: matchRef.id, home, away, now, offlineOpponent });
  if (activeShields(inviterPlayer, now).length > 0) {
    tx.update(inviterPlayerRef, { activeShields: [], updatedAt: now });
  }
  tx.create(matchRef, match);
  writeAllianceLiveArenaChatNotices(tx, match, now);
  tx.create(db.doc(`solo_arena_matches/${matchRef.id}`), {
    matchId: matchRef.id,
    playerIds: [home.playerId, away.playerId],
    authUids: [home.uid, away.uid],
    offlineOpponentId: offlineOpponent ? away.playerId : null,
    createdAt: FieldValue.serverTimestamp(),
  });
  tx.set(cooldownRef(home.playerId, away.playerId), {
    attackerPlayerId: home.playerId,
    targetPlayerId: away.playerId,
    matchId: matchRef.id,
    cooldownUntil: now + ATTACK_COOLDOWN_MS,
    createdAt: now,
  });
  tx.set(db.doc(`solo_arena_queue/${invite.inviterUid}`), {
    state: 'matched', playerId: home.playerId, playerName: displayName(inviterPlayer, home.playerId),
    matchId: matchRef.id, inviteId: null, opponentName: displayName(targetPlayer, away.playerId),
    updatedAt: now,
  }, { merge: true });
  if (!offlineOpponent) {
    tx.set(targetTicketRef, {
      state: 'matched', playerId: away.playerId, playerName: displayName(targetPlayer, away.playerId),
      matchId: matchRef.id, inviteId: null, opponentName: displayName(inviterPlayer, home.playerId), updatedAt: now,
    }, { merge: true });
  }
  tx.update(inviteRef, {
    status: offlineOpponent ? 'expired_ai' : 'accepted',
    matchId: matchRef.id,
    resolvedAt: now,
    updatedAt: now,
  });
  tx.delete(incomingRef);
  return { matchId: matchRef.id, opponentName: displayName(targetPlayer, away.playerId) };
}

function matchedResult(ticket, matchId) {
  return {
    state: 'matched',
    matchId,
    opponentName: String(ticket.opponentName || '').slice(0, 32),
  };
}

async function queueSoloArenaMatch({ uid, payload, allowInvites = true }) {
  const now = Date.now();
  let stage = 'initialize';
  const ownTicketRef = db.doc(`solo_arena_queue/${uid}`);
  const matchRef = db.collection('arena_matches').doc();
  try {
    return await db.runTransaction(async (tx) => {
    stage = 'load-own-player';
    const own = await getOwnedPlayer(uid, payload.userId, tx);
    stage = 'read-own-queue-ticket';
    const ownTicketSnap = await tx.get(ownTicketRef);
    const ownTicket = ownTicketSnap.exists ? ownTicketSnap.data() : null;
    if (ownTicket?.state === 'matched' && ownTicket.matchId) {
      const previousMatchSnap = await tx.get(db.doc(`arena_matches/${ownTicket.matchId}`));
      if (previousMatchSnap.exists && previousMatchSnap.data().status !== 'closed') {
        return matchedResult(ownTicket, ownTicket.matchId);
      }
    }
    const incomingSnap = await tx.get(incomingInviteRef(uid));
    if (incomingSnap.exists && inviteIsPending(incomingSnap.data(), now)) {
      throw new HttpsError('failed-precondition', 'Əvvəl gələn 1v1 dəvətinə cavab ver.');
    }
    if (ownTicket?.state === 'invite_pending' && ownTicket.inviteId) {
      const pendingInviteSnap = await tx.get(db.doc(`solo_arena_invites/${ownTicket.inviteId}`));
      if (pendingInviteSnap.exists && inviteIsPending(pendingInviteSnap.data(), now)) {
        return {
          state: 'invite_pending',
          inviteId: ownTicket.inviteId,
          opponentName: String(ownTicket.opponentName || ''),
          expiresAt: Number(pendingInviteSnap.data().expiresAt) || now,
        };
      }
    }

    // A player who starts an attack gives up any currently active protection shield.
    const ownHasActiveShield = activeShields(own.player, now).length > 0;

    // First preference: a different player who is actively searching right now.
    // Fresh waiting tickets are scanned first; the matching composite index is declared in firestore.indexes.json.
    stage = 'scan-active-queue';
    const waitingQuery = db.collection('solo_arena_queue')
      .where('state', '==', 'waiting')
      .orderBy('updatedAt', 'desc')
      .limit(MAX_QUEUE_SCAN);
    const waitingSnap = await tx.get(waitingQuery);
    const candidates = waitingSnap.docs.filter((doc) => {
      if (doc.id === uid) return false;
      const ticket = doc.data();
      return Number(ticket.updatedAt) >= now - QUEUE_FRESH_MS
        && /^\d{1,20}$/.test(String(ticket.playerId || ''));
    });
    stage = 'verify-active-candidates';
    const candidatePlayerSnaps = await Promise.all(
      candidates.map((doc) => tx.get(db.doc(`players/${doc.data().playerId}`)))
    );
    const candidateUserSnaps = await Promise.all(
      candidates.map((doc) => tx.get(db.doc(`users/${doc.data().playerId}`)))
    );
    const candidatePresenceSnaps = await Promise.all(candidates.map((doc) =>
      tx.get(db.doc(`app_presence/${doc.data().playerId}`))
    ));
    const activeCooldownSnaps = await Promise.all(candidates.map((doc) =>
      tx.get(cooldownRef(own.playerId, String(doc.data().playerId)))
    ));

    const activeEligible = [];
    const ineligibleRefs = [];
    candidates.forEach((ticketSnap, index) => {
      const ticket = ticketSnap.data();
      const playerSnap = candidatePlayerSnaps[index];
      const userSnap = candidateUserSnaps[index];
      const presenceSnap = candidatePresenceSnaps[index];
      if (!playerSnap.exists || !userSnap.exists || !presenceIsOnline(presenceSnap, now)) {
        ineligibleRefs.push(ticketSnap.ref);
        return;
      }
      const player = playerSnap.data();
      const user = userSnap.data();
      if (
        player.firebaseUid !== ticketSnap.id
        || user.firebaseUid !== ticketSnap.id
        || player.banned === true
        || player.frozen === true
        || user.banned === true
        || user.frozen === true
        || !identityVerified(player)
        || !isXpEnabled(player)
        || !hasPositiveXp(player)
        || sharesAlliance(own.player, player)
        || activeShields(player, now).length > 0
        || cooldownActive(activeCooldownSnaps[index], now)
      ) {
        ineligibleRefs.push(ticketSnap.ref);
        return;
      }
      activeEligible.push({
        ref: ticketSnap.ref,
        uid: ticketSnap.id,
        playerId: String(ticket.playerId),
        player,
        ticket,
      });
    });

    let opponent = activeEligible.length
      ? activeEligible[crypto.randomInt(activeEligible.length)]
      : null;

    // Tier 2: an online user who is in the app but did not open matchmaking.
    // Offline profiles are deliberately not auto-matched; they are shown as
    // recommendations and require an explicit attack tap.
    if (!opponent && allowInvites) {
      stage = 'scan-online-presence';
      const presenceQuery = db.collection('app_presence').where('isOnline', '==', true).limit(MAX_ONLINE_SCAN);
      const presenceSnap = await tx.get(presenceQuery);
      const activeQueueIds = new Set(candidates.map((doc) => String(doc.data().playerId)));
      const onlineDocs = presenceSnap.docs.filter((doc) =>
        doc.id !== own.playerId
        && !activeQueueIds.has(doc.id)
        && presenceIsOnline(doc, now)
        && typeof doc.data()?.firebaseUid === 'string'
      );
      const onlinePlayerSnaps = await Promise.all(onlineDocs.map((doc) => tx.get(db.doc(`players/${doc.id}`))));
      const onlineUserSnaps = await Promise.all(onlineDocs.map((doc) => tx.get(db.doc(`users/${doc.id}`))));
      const onlineCooldownSnaps = await Promise.all(onlineDocs.map((doc) => tx.get(cooldownRef(own.playerId, doc.id))));
      const onlineTicketSnaps = await Promise.all(onlineDocs.map((doc) => tx.get(db.doc(`solo_arena_queue/${doc.data().firebaseUid}`))));
      const onlineInviteLockSnaps = await Promise.all(onlineDocs.map((doc) => tx.get(incomingInviteRef(String(doc.data().firebaseUid || '')))));
      const onlineActiveMatchSnaps = await Promise.all(onlineDocs.map((doc, index) => {
        const ticket = onlineTicketSnaps[index].exists ? onlineTicketSnaps[index].data() : null;
        const activeMatchId = ticket?.state === 'matched' ? String(ticket.matchId || '') : '';
        return activeMatchId ? tx.get(db.doc(`arena_matches/${activeMatchId}`)) : Promise.resolve(null);
      }));
      const onlineEligible = [];
      onlineDocs.forEach((presenceDoc, index) => {
        const playerSnap = onlinePlayerSnaps[index];
        const userSnap = onlineUserSnaps[index];
        if (!playerSnap.exists || !userSnap.exists) return;
        const player = playerSnap.data();
        const user = userSnap.data();
        const uidForPlayer = String(presenceDoc.data()?.firebaseUid || '');
        const existingTicket = onlineTicketSnaps[index].exists ? onlineTicketSnaps[index].data() : null;
        const existingMatch = onlineActiveMatchSnaps[index];
        const inviteLock = onlineInviteLockSnaps[index].exists ? onlineInviteLockSnaps[index].data() : null;
        const hasPendingInvite = inviteIsPending(inviteLock, now);
        const hasOutgoingInvite = existingTicket?.state === 'invite_pending' && Boolean(existingTicket.inviteId);
        const hasActiveMatch = Boolean(existingTicket?.state === 'matched' && existingMatch?.exists && existingMatch.data().status !== 'closed');
        const hasFreshSearch = Boolean(existingTicket?.state === 'waiting' && Number(existingTicket.updatedAt) >= now - QUEUE_FRESH_MS);
        if (hasPendingInvite || hasOutgoingInvite || hasActiveMatch || hasFreshSearch || 
          !uidForPlayer
          || player.firebaseUid !== uidForPlayer
          || user.firebaseUid !== uidForPlayer
          || player.banned === true || player.frozen === true
          || user.banned === true || user.frozen === true
          || !identityVerified(player)
          || !isXpEnabled(player)
          || !hasPositiveXp(player)
          || sharesAlliance(own.player, player)
          || activeShields(player, now).length > 0
          || cooldownActive(onlineCooldownSnaps[index], now)
        ) return;
        onlineEligible.push({
          ref: db.doc(`solo_arena_queue/${uidForPlayer}`),
          uid: uidForPlayer,
          playerId: presenceDoc.id,
          player,
          ticket: null,
          offline: false,
        });
      });
      if (onlineEligible.length) {
        const selected = onlineEligible[crypto.randomInt(onlineEligible.length)];
        const inviteRef = db.collection('solo_arena_invites').doc();
        const expiresAt = now + INVITE_RESPONSE_MS;
        const invite = {
          inviteId: inviteRef.id,
          status: 'pending',
          inviterUid: uid,
          inviterPlayerId: own.playerId,
          inviterName: displayName(own.player, own.playerId),
          targetUid: selected.uid,
          targetPlayerId: selected.playerId,
          targetName: displayName(selected.player, selected.playerId),
          createdAt: now,
          expiresAt,
          updatedAt: now,
        };
        tx.create(inviteRef, invite);
        tx.set(incomingInviteRef(selected.uid), {
          inviteId: inviteRef.id,
          status: 'pending',
          inviterPlayerId: own.playerId,
          inviterName: invite.inviterName,
          targetPlayerId: selected.playerId,
          targetUid: selected.uid,
          expiresAt,
          updatedAt: now,
        });
        tx.set(ownTicketRef, {
          state: 'invite_pending',
          playerId: own.playerId,
          playerName: invite.inviterName,
          inviteId: inviteRef.id,
          matchId: null,
          opponentName: invite.targetName,
          createdAt: ownTicket?.state === 'waiting' ? Number(ownTicket.createdAt) || now : now,
          updatedAt: now,
        });
        return {
          state: 'invite_pending',
          inviteId: inviteRef.id,
          opponentName: invite.targetName,
          expiresAt,
        };
      }
    }

    if (!opponent) {
      stage = 'write-waiting-ticket';
      ineligibleRefs.forEach((ref) => tx.update(ref, { state: 'ineligible', updatedAt: now }));
      tx.set(ownTicketRef, {
        state: 'waiting',
        playerId: own.playerId,
        playerName: displayName(own.player, own.playerId),
        matchId: null,
        opponentName: null,
        createdAt: ownTicket?.state === 'waiting' ? Number(ownTicket.createdAt) || now : now,
        updatedAt: now,
      });
      return { state: 'waiting' };
    }

    stage = 'create-match';
    ineligibleRefs.forEach((ref) => tx.update(ref, { state: 'ineligible', updatedAt: now }));
    const home = { uid, playerId: own.playerId, player: own.player };
    const away = { uid: opponent.uid, playerId: opponent.playerId, player: opponent.player };
    const match = makeMatch({
      matchId: matchRef.id,
      home,
      away,
      now,
      offlineOpponent: opponent.offline === true,
    });
    const cooldownUntil = now + ATTACK_COOLDOWN_MS;
    if (ownHasActiveShield) tx.update(own.playerRef, { activeShields: [], updatedAt: now });
    tx.create(matchRef, match);
    writeAllianceLiveArenaChatNotices(tx, match, now);
    tx.create(db.doc(`solo_arena_matches/${matchRef.id}`), {
      matchId: matchRef.id,
      playerIds: [home.playerId, away.playerId],
      authUids: [home.uid, away.uid],
      offlineOpponentId: opponent.offline ? away.playerId : null,
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.set(cooldownRef(home.playerId, away.playerId), {
      attackerPlayerId: home.playerId,
      targetPlayerId: away.playerId,
      matchId: matchRef.id,
      cooldownUntil,
      createdAt: now,
    });
    tx.set(ownTicketRef, {
      state: 'matched',
      playerId: own.playerId,
      playerName: displayName(own.player, own.playerId),
      matchId: matchRef.id,
      opponentName: displayName(opponent.player, opponent.playerId),
      createdAt: ownTicket?.state === 'waiting' ? Number(ownTicket.createdAt) || now : now,
      updatedAt: now,
    });
    if (opponent.ref) {
      tx.set(opponent.ref, {
        state: 'matched',
        playerId: opponent.playerId,
        playerName: displayName(opponent.player, opponent.playerId),
        matchId: matchRef.id,
        opponentName: displayName(own.player, own.playerId),
        createdAt: opponent.ticket?.createdAt || now,
        updatedAt: now,
      }, { merge: true });
    }
    return {
      state: 'matched',
      matchId: matchRef.id,
      opponentName: displayName(opponent.player, opponent.playerId),
    };
    });
  } catch (error) {
    console.error('queueSoloArenaMatch failed', {
      uid,
      userId: payload?.userId || null,
      stage,
      errorCode: error?.code || null,
      errorMessage: error?.message || String(error),
      stack: error?.stack || null,
    });
    if (error?.code === 8 || error?.code === 'resource-exhausted') {
      throw new HttpsError('resource-exhausted', '1v1 döyüş axtarışı hazırda verilənlər bazası limitinə çatıb. Bir az sonra yenidən cəhd edin.');
    }
    throw error;
  }
}

async function listAllianceArenaMatches({ uid, payload }) {
  return db.runTransaction(async (tx) => {
    const own = await getOwnedPlayer(uid, payload.userId, tx);
    const allianceId = String(own.player.allianceId || '');
    if (!allianceId) return [];
    const snapshot = await tx.get(db.collection('arena_matches')
      .where('status', '==', 'active')
      .limit(30));
    const rows = [];
    for (const doc of snapshot.docs) {
      const match = doc.data() || {};
      if (match.gameMode !== '1v1' || match.status !== 'active' || match.offlineOpponentId) continue;
      const homeId = Array.isArray(match.homePlayerIds) ? String(match.homePlayerIds.find(Boolean) || '') : '';
      const awayId = Array.isArray(match.awayPlayerIds) ? String(match.awayPlayerIds.find(Boolean) || '') : '';
      const homeInAlliance = String(match.homeAllianceId || '') === allianceId;
      const awayInAlliance = String(match.awayAllianceId || '') === allianceId;
      if (!homeId || !awayId || (!homeInAlliance && !awayInAlliance)) continue;
      const homeName = String(match.displayNames?.[homeId] || `Oyunçu ${homeId}`).slice(0, 32);
      const awayName = String(match.displayNames?.[awayId] || `Oyunçu ${awayId}`).slice(0, 32);
      if (homeInAlliance && homeId !== own.playerId) rows.push({
        matchId: doc.id, voiceOwnerPlayerId: homeId, fighterName: homeName,
        opponentName: awayName, side: 'home', allianceId,
        createdAt: Number(match.createdAt) || 0,
      });
      if (awayInAlliance && awayId !== own.playerId) rows.push({
        matchId: doc.id, voiceOwnerPlayerId: awayId, fighterName: awayName,
        opponentName: homeName, side: 'away', allianceId,
        createdAt: Number(match.createdAt) || 0,
      });
    }
    return rows.sort((a, b) => b.createdAt - a.createdAt).slice(0, 12);
  });
}

async function listOfflineSoloArenaOpponents({ uid, payload }) {
  const now = Date.now();
  return db.runTransaction(async (tx) => {
    const own = await getOwnedPlayer(uid, payload.userId, tx);
    const publicSnap = await tx.get(db.collection('public_players').orderBy('score', 'desc').limit(MAX_OFFLINE_SCAN));
    const candidates = publicSnap.docs.filter((doc) => doc.id !== own.playerId && /^\d{1,20}$/.test(doc.id));
    const playerSnaps = await Promise.all(candidates.map((doc) => tx.get(db.doc(`players/${doc.id}`))));
    const userSnaps = await Promise.all(candidates.map((doc) => tx.get(db.doc(`users/${doc.id}`))));
    const presenceSnaps = await Promise.all(candidates.map((doc) => tx.get(db.doc(`app_presence/${doc.id}`))));
    const cooldownSnaps = await Promise.all(candidates.map((doc) => tx.get(offlineDefenderCooldownRef(doc.id))));
    const ticketSnaps = await Promise.all(candidates.map((doc, index) => {
      const player = playerSnaps[index].exists ? playerSnaps[index].data() : null;
      const candidateUid = String(player?.firebaseUid || '');
      return candidateUid ? tx.get(db.doc(`solo_arena_queue/${candidateUid}`)) : Promise.resolve(null);
    }));
    const activeMatchSnaps = await Promise.all(candidates.map((doc, index) => {
      const ticket = ticketSnaps[index]?.exists ? ticketSnaps[index].data() : null;
      const activeMatchId = ticket?.state === 'matched' ? String(ticket.matchId || '') : '';
      return activeMatchId ? tx.get(db.doc(`arena_matches/${activeMatchId}`)) : Promise.resolve(null);
    }));
    const results = [];
    candidates.forEach((candidate, index) => {
      const playerSnap = playerSnaps[index];
      const userSnap = userSnaps[index];
      if (!playerSnap.exists || !userSnap.exists || presenceIsOnline(presenceSnaps[index], now)) return;
      const ticket = ticketSnaps[index]?.exists ? ticketSnaps[index].data() : null;
      const activeMatch = activeMatchSnaps[index];
      if ((ticket?.state === 'waiting' && Number(ticket.updatedAt) >= now - QUEUE_FRESH_MS)
        || (ticket?.state === 'matched' && activeMatch?.exists && activeMatch.data().status !== 'closed')) return;
      const player = playerSnap.data();
      const user = userSnap.data();
      if (
        !player.firebaseUid || user.firebaseUid !== player.firebaseUid
        || player.banned === true || player.frozen === true
        || user.banned === true || user.frozen === true
        || !identityVerified(player)
        || !isXpEnabled(player)
        || !hasPositiveXp(player)
        || sharesAlliance(own.player, player)
        || activeShields(player, now).length > 0
        || cooldownActive(cooldownSnaps[index], now)
      ) return;
      const projection = candidate.data();
      results.push({
        playerId: candidate.id,
        displayName: String(projection.displayName || displayName(player, candidate.id)).slice(0, 80),
        avatar: String(projection.avatar || ''),
        score: Math.max(0, Math.trunc(Number(projection.score) || 0)),
        hasDefenseLoadout: (() => {
          const stored = Array.isArray(player.arenaDefenseLoadout) ? player.arenaDefenseLoadout : player.defenseLoadout;
          const valid = Array.isArray(stored) ? stored.filter((id) => ARENA_CARD_IDS.includes(String(id))) : [];
          return valid.length >= 1 && valid.length <= MAX_DEFENSE_SEQUENCE;
        })(),
      });
    });
    return results.slice(0, 12);
  });
}

async function startOfflineSoloArenaMatch({ uid, payload }) {
  const now = Date.now();
  const ownTicketRef = db.doc(`solo_arena_queue/${uid}`);
  const matchRef = db.collection('arena_matches').doc();
  return db.runTransaction(async (tx) => {
    const own = await getOwnedPlayer(uid, payload.userId, tx);
    const targetId = payload.opponentPlayerId;
    if (targetId === own.playerId) throw new HttpsError('invalid-argument', 'Öz profilinə hücum edə bilməzsən.');
    const targetPlayerRef = db.doc(`players/${targetId}`);
    const targetUserRef = db.doc(`users/${targetId}`);
    const targetPresenceRef = db.doc(`app_presence/${targetId}`);
    const targetCooldownRef = offlineDefenderCooldownRef(targetId);
    const legacyTargetCooldownRef = cooldownRef(own.playerId, targetId);
    const [targetPlayerSnap, targetUserSnap, presenceSnap, cooldownSnap, legacyCooldownSnap, ownTicketSnap] = await Promise.all([
      tx.get(targetPlayerRef), tx.get(targetUserRef), tx.get(targetPresenceRef),
      tx.get(targetCooldownRef), tx.get(legacyTargetCooldownRef), tx.get(ownTicketRef),
    ]);
    if (await hasSuitableOnlineOpponent(tx, own, now)) {
      throw new HttpsError('failed-precondition', 'Uyğun online rəqib mövcuddur. Əvvəl canlı döyüş axtarışı tamamlanmalıdır.');
    }
    if (!targetPlayerSnap.exists || !targetUserSnap.exists) throw new HttpsError('not-found', 'Offline oyunçu tapılmadı.');
    const target = targetPlayerSnap.data();
    const targetUser = targetUserSnap.data();
    const targetTicketSnap = target.firebaseUid
      ? await tx.get(db.doc(`solo_arena_queue/${target.firebaseUid}`))
      : null;
    const targetTicket = targetTicketSnap?.exists ? targetTicketSnap.data() : null;
    const targetActiveMatchId = targetTicket?.state === 'matched' ? String(targetTicket.matchId || '') : '';
    const targetActiveMatchSnap = targetActiveMatchId
      ? await tx.get(db.doc(`arena_matches/${targetActiveMatchId}`))
      : null;
    const targetHasActiveMatch = Boolean(targetActiveMatchSnap?.exists && targetActiveMatchSnap.data().status !== 'closed');
    const targetIsSearching = Boolean(targetTicket?.state === 'waiting' && Number(targetTicket.updatedAt) >= now - QUEUE_FRESH_MS);
    if (targetHasActiveMatch || targetIsSearching) {
      throw new HttpsError('failed-precondition', 'Bu oyunçu hazırda döyüşdədir və ya rəqib axtarır.');
    }
    if (
      !target.firebaseUid || targetUser.firebaseUid !== target.firebaseUid
      || target.banned === true || target.frozen === true
      || targetUser.banned === true || targetUser.frozen === true
      || !identityVerified(target)
      || !isXpEnabled(target)
      || activeShields(target, now).length > 0
    ) throw new HttpsError('failed-precondition', 'Bu oyunçu hazırda hücum üçün uyğun deyil.');
    if (presenceIsOnline(presenceSnap, now)) {
      throw new HttpsError('failed-precondition', 'Bu oyunçu artıq online-dır. Canlı rəqib kimi axtarılır.');
    }
    if (isOfflineDefenderCooldownActive(cooldownSnap?.exists ? cooldownSnap.data() : null, now)
      || cooldownActive(legacyCooldownSnap, now)) {
      throw new HttpsError('failed-precondition', 'Bu oyunçuya 3 saat ərzində heç kim yenidən hücum edə bilməz.');
    }
    const oldTicket = ownTicketSnap.exists ? ownTicketSnap.data() : null;
    if (oldTicket?.state === 'matched' && oldTicket.matchId) {
      const oldMatch = await tx.get(db.doc(`arena_matches/${oldTicket.matchId}`));
      if (oldMatch.exists && oldMatch.data().status !== 'closed') return matchedResult(oldTicket, oldTicket.matchId);
    }
    const home = { uid, playerId: own.playerId, player: own.player };
    const away = { uid: String(target.firebaseUid), playerId: targetId, player: target };
    const match = makeMatch({ matchId: matchRef.id, home, away, now, offlineOpponent: true });
    if (activeShields(own.player, now).length > 0) tx.update(own.playerRef, { activeShields: [], updatedAt: now });
    tx.create(matchRef, match);
    tx.create(db.doc(`solo_arena_matches/${matchRef.id}`), {
      matchId: matchRef.id,
      playerIds: [home.playerId, away.playerId],
      authUids: [home.uid, away.uid],
      offlineOpponentId: away.playerId,
      createdAt: FieldValue.serverTimestamp(),
    });
    tx.set(targetCooldownRef, {
      targetPlayerId: away.playerId,
      lastAttackerPlayerId: home.playerId,
      matchId: matchRef.id,
      cooldownUntil: now + OFFLINE_DEFENDER_COOLDOWN_MS,
      createdAt: now,
    }, { merge: true });
    tx.set(ownTicketRef, {
      state: 'matched', playerId: own.playerId, playerName: displayName(own.player, own.playerId),
      matchId: matchRef.id, opponentName: displayName(target, targetId),
      createdAt: now, updatedAt: now,
    });
    return { state: 'matched', matchId: matchRef.id, opponentName: displayName(target, targetId) };
  });
}

async function cancelSoloArenaQueue({ uid, payload }) {
  const ticketRef = db.doc(`solo_arena_queue/${uid}`);
  return db.runTransaction(async (tx) => {
    await getOwnedPlayer(uid, payload.userId, tx);
    const snap = await tx.get(ticketRef);
    if (!snap.exists) return { cancelled: false };
    const ticket = snap.data();
    if (ticket.state === 'matched' && ticket.matchId) {
      const matchSnap = await tx.get(db.doc(`arena_matches/${ticket.matchId}`));
      if (matchSnap.exists && matchSnap.data().status !== 'closed') return { cancelled: false };
    } else if (ticket.state === 'invite_pending' && ticket.inviteId) {
      const inviteRef = db.doc(`solo_arena_invites/${ticket.inviteId}`);
      const inviteSnap = await tx.get(inviteRef);
      if (inviteSnap.exists && inviteSnap.data()?.status === 'pending') {
        const invite = inviteSnap.data();
        tx.update(inviteRef, { status: 'cancelled', resolvedAt: Date.now(), updatedAt: Date.now() });
        tx.delete(incomingInviteRef(String(invite.targetUid || '')));
      }
    } else if (ticket.state !== 'waiting' && ticket.state !== 'ineligible') {
      return { cancelled: false };
    }
    tx.delete(ticketRef);
    return { cancelled: true };
  });
}

async function acceptSoloArenaInvite({ uid, payload }) {
  const now = Date.now();
  return db.runTransaction(async (tx) => {
    const target = await getOwnedPlayer(uid, payload.userId, tx);
    const inviteRef = db.doc(`solo_arena_invites/${payload.inviteId}`);
    const inviteSnap = await tx.get(inviteRef);
    if (!inviteSnap.exists) throw new HttpsError('not-found', 'Dəvət tapılmadı.');
    const invite = inviteSnap.data();
    if (!inviteRecipientMatches(invite, uid, target.playerId)) {
      throw new HttpsError('permission-denied', 'Bu dəvət sənə ünvanlanmayıb.');
    }
    if (!inviteIsPending(invite, now)) throw new HttpsError('deadline-exceeded', 'Dəvətin cavab vaxtı bitib.');
    const result = await createInviteMatchTx(tx, invite, { offlineOpponent: false, now });
    if (!result) throw new HttpsError('failed-precondition', 'Döyüş üçün oyunçulardan biri artıq uyğun deyil.');
    return { state: 'matched', ...result };
  });
}

async function rejectSoloArenaInvite({ uid, payload }) {
  const now = Date.now();
  return db.runTransaction(async (tx) => {
    const target = await getOwnedPlayer(uid, payload.userId, tx);
    const inviteRef = db.doc(`solo_arena_invites/${payload.inviteId}`);
    const inviteSnap = await tx.get(inviteRef);
    if (!inviteSnap.exists) return { rejected: false };
    const invite = inviteSnap.data();
    if (!inviteRecipientMatches(invite, uid, target.playerId)) {
      throw new HttpsError('permission-denied', 'Bu dəvət sənə ünvanlanmayıb.');
    }
    if (!inviteIsPending(invite, now)) return { rejected: false };
    const inviterTicketRef = db.doc(`solo_arena_queue/${invite.inviterUid}`);
    const [inviterTicketSnap] = await Promise.all([tx.get(inviterTicketRef)]);
    tx.update(inviteRef, { status: 'declined', resolvedAt: now, updatedAt: now });
    tx.delete(incomingInviteRef(uid));
    if (inviterTicketSnap.exists && inviterTicketSnap.data()?.state === 'invite_pending'
      && inviterTicketSnap.data()?.inviteId === payload.inviteId) {
      tx.set(inviterTicketRef, { state: 'waiting', inviteId: null, opponentName: null, updatedAt: now }, { merge: true });
    }
    return { rejected: true };
  });
}

const onSoloArenaInviteCreated = onDocumentCreated(
  { document: 'solo_arena_invites/{inviteId}', retry: true, timeoutSeconds: 60, memory: '256MiB' },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;
    const invite = snapshot.data() || {};
    if (invite.status !== 'pending') return;
    await createInvitePush(invite);
    const remaining = Math.max(0, Number(invite.expiresAt) - Date.now());
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
    const now = Date.now();
    await db.runTransaction(async (tx) => {
      const currentSnap = await tx.get(snapshot.ref);
      if (!currentSnap.exists || !inviteIsPending(currentSnap.data(), now)) return;
      const current = currentSnap.data();
      await createInviteMatchTx(tx, current, { offlineOpponent: true, now });
    });
  },
);

exports.onSoloArenaInviteCreated = onSoloArenaInviteCreated;
// Raw transaction handler used by the authenticated Vercel API fallback.
// This path intentionally disables online-user invitations because the
// Firebase document-created trigger is unavailable until Cloud Functions deploy.
exports.queueSoloArenaMatchApi = (input) => queueSoloArenaMatch({ ...input, allowInvites: false });
exports.cancelSoloArenaQueueApi = cancelSoloArenaQueue;
exports.listOfflineSoloArenaOpponentsApi = listOfflineSoloArenaOpponents;
exports.startOfflineSoloArenaMatchApi = startOfflineSoloArenaMatch;
exports.listAllianceArenaMatchesApi = listAllianceArenaMatches;
exports.acceptSoloArenaInvite = secureCallable('acceptSoloArenaInvite', inviteActionSchema, acceptSoloArenaInvite, { max: 8, windowMs: 60_000 });
exports.rejectSoloArenaInvite = secureCallable('rejectSoloArenaInvite', inviteActionSchema, rejectSoloArenaInvite, { max: 8, windowMs: 60_000 });
exports.queueSoloArenaMatch = secureCallable('queueSoloArenaMatch', queueSchema, queueSoloArenaMatch, { max: 24, windowMs: 60_000 });
exports.listOfflineSoloArenaOpponents = secureCallable('listOfflineSoloArenaOpponents', offlineListSchema, listOfflineSoloArenaOpponents, { max: 12, windowMs: 60_000 });
exports.listAllianceArenaMatches = secureCallable('listAllianceArenaMatches', queueSchema, listAllianceArenaMatches, { max: 8, windowMs: 60_000 });
exports.startOfflineSoloArenaMatch = secureCallable('startOfflineSoloArenaMatch', offlineStartSchema, startOfflineSoloArenaMatch, { max: 8, windowMs: 60_000 });
exports.cancelSoloArenaQueue = secureCallable('cancelSoloArenaQueue', queueSchema, cancelSoloArenaQueue, { max: 10, windowMs: 60_000 });
