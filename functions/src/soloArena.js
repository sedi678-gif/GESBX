const crypto = require('node:crypto');
const { z } = require('zod');
const { isXpEnabled } = require('./xpEngine');
const {
  db,
  HttpsError,
  secureCallable,
  getOwnedPlayer,
  FieldValue,
} = require('./security');

const queueSchema = z.object({ userId: z.string().regex(/^\d{1,20}$/) }).strict();
const QUEUE_FRESH_MS = 45_000;
const MAX_QUEUE_SCAN = 12;
const MAX_OFFLINE_SCAN = 12;
const ENERGY = 35;
const ATTACK_COOLDOWN_MS = 3 * 60 * 60 * 1000;
const ARENA_CARD_IDS = ['sehrbaz', '2x', 'qaya', 'casus', 'duman', 'joker', 'guzgu', 'tikanli', 'ogru', 'felaket', 'qutb'];
const DEFAULT_DEFENSE_LOADOUT = ['ogru', 'felaket', 'qutb', 'guzgu', 'duman'];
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

function defenseLoadout(player, playerId, matchId) {
  const selected = [];
  for (const raw of Array.isArray(player?.defenseLoadout) ? player.defenseLoadout : []) {
    const id = String(raw || '').trim();
    if (ARENA_CARD_IDS.includes(id) && !selected.includes(id)) selected.push(id);
    if (selected.length === 5) break;
  }
  for (const id of DEFAULT_DEFENSE_LOADOUT) {
    if (selected.length === 5) break;
    if (!selected.includes(id)) selected.push(id);
  }
  for (const id of ARENA_CARD_IDS) {
    if (selected.length === 5) break;
    if (!selected.includes(id)) selected.push(id);
  }
  return {
    playerId,
    matchId,
    cards: selected.map((cardId) => ({
      cardId,
      maxUses: 3,
      used: 0,
      remaining: 3,
    })),
  };
}

function cooldownRef(attackerId, targetId) {
  return db.doc(`solo_arena_attack_cooldowns/${attackerId}_${targetId}`);
}

function cooldownActive(snapshot, now) {
  return Boolean(snapshot?.exists && Number(snapshot.data()?.cooldownUntil) > now);
}

function verifiedIdentity(value) {
  const millis = value && typeof value.toMillis === 'function' ? value.toMillis() : Number(value);
  return Number.isFinite(millis) && millis > 0;
}

function makeMatch({ matchId, home, away, now, offlineOpponent = false }) {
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
    loadouts: offlineOpponent ? { [away.playerId]: defenseLoadout(away.player, away.playerId, matchId) } : {},
    usedActionIds: {},
    gameMode: '1v1',
    homeAllianceId: '',
    awayAllianceId: '',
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
    const activeCooldownSnaps = await Promise.all(candidates.map((doc) =>
      tx.get(cooldownRef(own.playerId, String(doc.data().playerId)))
    ));

    const activeEligible = [];
    const ineligibleRefs = [];
    candidates.forEach((ticketSnap, index) => {
      const ticket = ticketSnap.data();
      const playerSnap = candidatePlayerSnaps[index];
      const userSnap = candidateUserSnaps[index];
      if (!playerSnap.exists || !userSnap.exists) {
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
        || !isXpEnabled(player)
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
        offline: false,
      });
    });

    let opponent = activeEligible.length
      ? activeEligible[crypto.randomInt(activeEligible.length)]
      : null;

    // No active searcher: select a registered non-searching account and use
    // its saved defense deck as the offline AI loadout.
    if (!opponent) {
      stage = 'scan-offline-candidates';
      const registeredSnap = await tx.get(db.collection('players').orderBy('updatedAt', 'desc').limit(MAX_OFFLINE_SCAN));
      const activeQueuePlayerIds = new Set(candidates.map((doc) => String(doc.data().playerId)));
      const offlineCandidates = registeredSnap.docs.filter((doc) => {
        const player = doc.data();
        return doc.id !== own.playerId
          && /^\d{1,20}$/.test(doc.id)
          && !activeQueuePlayerIds.has(doc.id)
          && typeof player.firebaseUid === 'string'
          && player.firebaseUid
          && player.banned !== true
          && player.frozen !== true
          && isXpEnabled(player)
          && verifiedIdentity(player.identityVerifiedAt)
          && activeShields(player, now).length === 0;
      });
      stage = 'verify-offline-candidates';
      const offlineUserSnaps = await Promise.all(
        offlineCandidates.map((doc) => tx.get(db.doc(`users/${doc.id}`)))
      );
      const offlineTicketSnaps = await Promise.all(
        offlineCandidates.map((doc) => tx.get(db.doc(`solo_arena_queue/${doc.data().firebaseUid}`)))
      );
      const offlineMatchSnaps = await Promise.all(offlineCandidates.map((doc, index) => {
        const ticket = offlineTicketSnaps[index];
        const matchId = ticket.exists && ticket.data()?.state === 'matched'
          ? String(ticket.data()?.matchId || '')
          : '';
        return matchId ? tx.get(db.doc(`arena_matches/${matchId}`)) : Promise.resolve(null);
      }));
      const offlineCooldownSnaps = await Promise.all(offlineCandidates.map((doc) =>
        tx.get(cooldownRef(own.playerId, doc.id))
      ));

      const offlineEligible = [];
      offlineCandidates.forEach((playerSnap, index) => {
        const player = playerSnap.data();
        const userSnap = offlineUserSnaps[index];
        const ticketSnap = offlineTicketSnaps[index];
        const oldMatchSnap = offlineMatchSnaps[index];
        const ticket = ticketSnap.exists ? ticketSnap.data() : null;
        const activeOldMatch = Boolean(
          ticket?.state === 'matched'
          && oldMatchSnap?.exists
          && oldMatchSnap.data().status !== 'closed'
        );
        const freshWaiting = Boolean(
          ticket?.state === 'waiting'
          && Number(ticket.updatedAt) >= now - QUEUE_FRESH_MS
        );
        if (
          !userSnap.exists
          || userSnap.data().firebaseUid !== player.firebaseUid
          || userSnap.data().banned === true
          || userSnap.data().frozen === true
          || activeOldMatch
          || freshWaiting
          || cooldownActive(offlineCooldownSnaps[index], now)
        ) return;
        offlineEligible.push({
          ref: ticketSnap.ref,
          uid: String(player.firebaseUid),
          playerId: playerSnap.id,
          player,
          ticket,
          offline: true,
        });
      });
      if (offlineEligible.length > 0) {
        opponent = offlineEligible[crypto.randomInt(offlineEligible.length)];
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
      offlineOpponent: opponent.offline,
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
exports.cancelSoloArenaQueue = secureCallable('cancelSoloArenaQueue', queueSchema, cancelSoloArenaQueue, { max: 10, windowMs: 60_000 });
