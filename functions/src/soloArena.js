const crypto = require('node:crypto');
const { z } = require('zod');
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
const QUEUE_FRESH_MS = 45_000;
const MAX_QUEUE_SCAN = 12;
const MAX_ONLINE_SCAN = 12;
const MAX_OFFLINE_SCAN = 30;
const PRESENCE_STALE_MS = 45_000;
const ENERGY = 35;
const MAX_DEFENSE_SEQUENCE = 11;
const ATTACK_COOLDOWN_MS = 3 * 60 * 60 * 1000;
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
  return Boolean(snapshot?.exists && Number(snapshot.data()?.cooldownUntil) > now);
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
    offlineOpponentId: offlineOpponent ? away.playerId : null,
    createdAt: now,
    updatedAt: now,
  };
}

function matchedResult(ticket, matchId) {
  return {
    state: 'matched',
    matchId,
    opponentName: String(ticket.opponentName || '').slice(0, 32),
  };
}

async function queueSoloArenaMatch({ uid, payload }) {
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
    if (!opponent) {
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
        const hasActiveMatch = Boolean(existingTicket?.state === 'matched' && existingMatch?.exists && existingMatch.data().status !== 'closed');
        const hasFreshSearch = Boolean(existingTicket?.state === 'waiting' && Number(existingTicket.updatedAt) >= now - QUEUE_FRESH_MS);
        if (hasActiveMatch || hasFreshSearch || 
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
      if (onlineEligible.length) opponent = onlineEligible[crypto.randomInt(onlineEligible.length)];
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
    } else if (ticket.state !== 'waiting' && ticket.state !== 'ineligible') {
      return { cancelled: false };
    }
    tx.delete(ticketRef);
    return { cancelled: true };
  });
}

exports.queueSoloArenaMatch = secureCallable('queueSoloArenaMatch', queueSchema, queueSoloArenaMatch, { max: 24, windowMs: 60_000 });
exports.listOfflineSoloArenaOpponents = secureCallable('listOfflineSoloArenaOpponents', offlineListSchema, listOfflineSoloArenaOpponents, { max: 12, windowMs: 60_000 });
exports.startOfflineSoloArenaMatch = secureCallable('startOfflineSoloArenaMatch', offlineStartSchema, startOfflineSoloArenaMatch, { max: 8, windowMs: 60_000 });
exports.cancelSoloArenaQueue = secureCallable('cancelSoloArenaQueue', queueSchema, cancelSoloArenaQueue, { max: 10, windowMs: 60_000 });
