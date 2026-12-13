'use strict';

const { onDocumentUpdated } = require('firebase-functions/v2/firestore');
const {
  db, FieldValue, operationDocId, writeXpLedger, storedXp,
} = require('./security');
const { calculateDamageTransfer, isXpEnabled, bakuWeekKey } = require('./xpEngine');

function playerForSide(match, side) {
  const ids = side === 'home' ? match.homePlayerIds : match.awayPlayerIds;
  return Array.isArray(ids) ? String(ids.find((id) => typeof id === 'string' && id) || '') : '';
}

async function processArenaMatchXp(matchId) {
  const matchRef = db.doc('arena_matches/' + matchId);
  const matchSnap = await matchRef.get();
  if (!matchSnap.exists) return { matchId, xpTransfers: [] };
  const match = matchSnap.data() || {};
  if (match.matchType !== 'solo_random' || match.gameMode !== '1v1') {
    return { matchId, xpTransfers: [] };
  }

  const proofRef = db.doc('solo_arena_matches/' + matchId);
  const proofSnap = await proofRef.get();
  if (!proofSnap.exists) return { matchId, xpTransfers: [] };
  const proof = proofSnap.data() || {};
  if (proof.offlineOpponentId || match.offlineOpponentId) return { matchId, xpTransfers: [] };
  const homeId = playerForSide(match, 'home');
  const awayId = playerForSide(match, 'away');
  if (!homeId || !awayId || homeId === awayId
    || JSON.stringify(proof.playerIds) !== JSON.stringify([homeId, awayId])) {
    return { matchId, xpTransfers: [] };
  }

  const history = Array.isArray(match.scoreHistory) ? match.scoreHistory : [];
  for (let index = 0; index < history.length; index += 1) {
    const tick = history[index] || {};
    const score = Math.max(0, Math.trunc(Number(tick.score) || 0));
    const side = tick.side === 'home' || tick.side === 'away' ? tick.side : null;
    if (!side || score <= 0) continue;

    const attackerId = side === 'home' ? homeId : awayId;
    const defenderId = side === 'home' ? awayId : homeId;
    const attackerUid = String((side === 'home' ? proof.authUids?.[0] : proof.authUids?.[1]) || '');
    const defenderUid = String((side === 'home' ? proof.authUids?.[1] : proof.authUids?.[0]) || '');
    if (!attackerUid || !defenderUid || attackerUid === defenderUid) continue;

    const tickAt = Number(tick.at) || Number(match.updatedAt) || 0;
    const hashTickKey = (suffix) => require('node:crypto').createHash('sha256')
      .update(matchId + ':' + tickAt + ':' + side + ':' + score + ':' + suffix)
      .digest('hex').slice(0, 32);
    const legacyTickKey = hashTickKey(tick.id || '');
    const tickKey = hashTickKey(tick.id || 'legacy-' + index);
    const processedRef = db.doc('arena_xp_processed/' + matchId + '_' + tickKey);
    const legacyProcessedRef = db.doc('arena_xp_processed/' + matchId + '_' + legacyTickKey);
    const operationId = 'arena_damage_' + matchId + '_' + tickKey;
    const legacyOperationId = 'arena_damage_' + matchId + '_' + legacyTickKey;
    const attackerLedgerRef = db.doc('xp_ledger/' + operationDocId(attackerUid, operationId + '_in'));
    const defenderLedgerRef = db.doc('xp_ledger/' + operationDocId(defenderUid, operationId + '_out'));
    const attackerRef = db.doc('players/' + attackerId);
    const defenderRef = db.doc('players/' + defenderId);
    const attackerUserRef = db.doc('users/' + attackerId);
    const defenderUserRef = db.doc('users/' + defenderId);
    const legacyAttackerLedgerRef = db.doc('xp_ledger/' + operationDocId(attackerUid, legacyOperationId + '_in'));
    const legacyDefenderLedgerRef = db.doc('xp_ledger/' + operationDocId(defenderUid, legacyOperationId + '_out'));
    const eventAt = Math.max(0, Number(tick.at) || Number(match.updatedAt) || Date.now());

    await db.runTransaction(async (tx) => {
      const [processedSnap, legacyProcessedSnap, attackerSnap, defenderSnap, attackerUserSnap, defenderUserSnap,
        attackerLedgerSnap, defenderLedgerSnap, legacyAttackerLedgerSnap, legacyDefenderLedgerSnap] = await Promise.all([
        tx.get(processedRef), tx.get(legacyProcessedRef), tx.get(attackerRef), tx.get(defenderRef),
        tx.get(attackerUserRef), tx.get(defenderUserRef), tx.get(attackerLedgerRef), tx.get(defenderLedgerRef),
        tx.get(legacyAttackerLedgerRef), tx.get(legacyDefenderLedgerRef),
      ]);
      if (processedSnap.exists) return;
      if (legacyProcessedSnap.exists) {
        tx.create(processedRef, { matchId, tickKey, index, amount: 0, reason: 'legacy_tick_already_processed', createdAt: FieldValue.serverTimestamp() });
        return;
      }
      if (!attackerSnap.exists || !defenderSnap.exists || !attackerUserSnap.exists || !defenderUserSnap.exists) {
        tx.create(processedRef, { matchId, index, amount: 0, reason: 'player_missing', createdAt: FieldValue.serverTimestamp() });
        return;
      }
      if (attackerLedgerSnap.exists || defenderLedgerSnap.exists || legacyAttackerLedgerSnap.exists || legacyDefenderLedgerSnap.exists) {
        tx.create(processedRef, { matchId, index, amount: 0, reason: 'ledger_already_exists', createdAt: FieldValue.serverTimestamp() });
        return;
      }

      const attacker = attackerSnap.data() || {};
      const defender = defenderSnap.data() || {};
      const attackerUser = attackerUserSnap.data() || {};
      const defenderUser = defenderUserSnap.data() || {};
      const linked = attacker.firebaseUid === attackerUid && defender.firebaseUid === defenderUid
        && attackerUser.firebaseUid === attackerUid && defenderUser.firebaseUid === defenderUid;
      const eligible = linked
        && isXpEnabled(attacker) && isXpEnabled(defender)
        && attacker.banned !== true && defender.banned !== true
        && attacker.frozen !== true && defender.frozen !== true
        && attackerUser.banned !== true && defenderUser.banned !== true
        && attackerUser.frozen !== true && defenderUser.frozen !== true;
      const transfer = calculateDamageTransfer(score, storedXp(defender), eligible);
      const sharedAllianceId = String(attacker.allianceId || '').trim();
      const sameAlliance = Boolean(sharedAllianceId && sharedAllianceId === String(defender.allianceId || '').trim());
      const attackerAfter = storedXp(attacker) + transfer;
      const defenderAfter = storedXp(defender) - transfer;

      if (transfer > 0) {
        tx.update(attackerRef, { xp: attackerAfter, updatedAt: eventAt });
        tx.update(defenderRef, { xp: defenderAfter, updatedAt: eventAt });
        writeXpLedger(tx, attackerLedgerRef, {
          uid: attackerUid, playerId: attackerId,
          name: attacker.displayName || attacker.username || attacker.name || attackerId,
          allianceId: attacker.allianceId || '',
          allianceName: attacker.allianceName || '',
          skipAllianceAggregation: sameAlliance,
          operationId: operationId + '_in', type: 'solo_arena_damage_in',
          amount: transfer, xpAfter: attackerAfter, source: matchId,
          result: { matchId, tickIndex: index, damage: score, transfer },
          now: eventAt,
        });
        writeXpLedger(tx, defenderLedgerRef, {
          uid: defenderUid, playerId: defenderId,
          name: defender.displayName || defender.username || defender.name || defenderId,
          allianceId: defender.allianceId || '',
          allianceName: defender.allianceName || '',
          skipAllianceAggregation: sameAlliance,
          operationId: operationId + '_out', type: 'solo_arena_damage_out',
          amount: -transfer, xpAfter: defenderAfter, source: matchId,
          result: { matchId, tickIndex: index, damage: score, transfer },
          now: eventAt,
        });
        if (sameAlliance && /^[A-Za-z0-9_-]{1,128}$/.test(sharedAllianceId)) {
          const weekKey = bakuWeekKey(eventAt);
          tx.set(db.doc(`xp_leaderboard_weekly/${weekKey}/entries/${sharedAllianceId}`), {
            allianceId: sharedAllianceId,
            name: String(attacker.allianceName || defender.allianceName || sharedAllianceId).slice(0, 64),
            score: FieldValue.increment(0),
            earnedXp: FieldValue.increment(transfer),
            lostXp: FieldValue.increment(transfer),
            weekKey,
            updatedAt: FieldValue.serverTimestamp(),
          }, { merge: true });
        }
      }
      tx.create(processedRef, {
        matchId, index, attackerPlayerId: attackerId, defenderPlayerId: defenderId,
        amount: transfer, damage: score, reason: transfer > 0 ? 'settled' : 'not_eligible_or_empty_balance',
        createdAt: FieldValue.serverTimestamp(),
      });
    });
  }

  const historyEntries = history.map((tickValue, index) => {
    const tick = tickValue || {};
    const score = Math.max(0, Math.trunc(Number(tick.score) || 0));
    const side = tick.side === 'home' || tick.side === 'away' ? tick.side : null;
    const tickAt = Number(tick.at) || Number(match.updatedAt) || 0;
    const makeKey = (suffix) => require('node:crypto').createHash('sha256')
      .update(matchId + ':' + tickAt + ':' + side + ':' + score + ':' + suffix)
      .digest('hex').slice(0, 32);
    return { tick, index, score, side, tickAt,
      tickKey: side && score > 0 ? makeKey(tick.id || 'legacy-' + index) : null,
      legacyTickKey: side && score > 0 ? makeKey(tick.id || '') : null };
  }).filter((entry) => entry.tickKey);
  const processedPairs = await Promise.all(historyEntries.map(async (entry) => {
    const currentRef = db.doc('arena_xp_processed/' + matchId + '_' + entry.tickKey);
    const legacyRef = db.doc('arena_xp_processed/' + matchId + '_' + entry.legacyTickKey);
    const [currentSnap, legacySnap] = await Promise.all([currentRef.get(), legacyRef.get()]);
    const currentAmount = currentSnap.exists ? Math.max(0, Number(currentSnap.data()?.amount) || 0) : 0;
    const legacyAmount = legacySnap.exists ? Math.max(0, Number(legacySnap.data()?.amount) || 0) : 0;
    return currentAmount > 0 || !legacySnap.exists ? currentSnap : legacySnap;
  }));
  const totals = new Map();
  const xpEarnedPlayerIds = new Set();
  const seenProcessed = new Set();
  processedPairs.forEach((snap) => {
    if (!snap?.exists || seenProcessed.has(snap.ref.path)) return;
    seenProcessed.add(snap.ref.path);
    const data = snap.data() || {};
    const amount = Math.max(0, Number(data.amount) || 0);
    if (!amount) return;
    if (data.attackerPlayerId) xpEarnedPlayerIds.add(String(data.attackerPlayerId));
    totals.set(data.attackerPlayerId, (totals.get(data.attackerPlayerId) || 0) + amount);
    totals.set(data.defenderPlayerId, (totals.get(data.defenderPlayerId) || 0) - amount);
  });
  return {
    matchId,
    xpTransfers: [...totals.entries()].filter(([, amount]) => amount !== 0).map(([playerId, amount]) => ({ playerId, amount })),
    xpEarnedPlayerIds: [...xpEarnedPlayerIds],
  };
}

const onArenaMatchUpdated = onDocumentUpdated(
  { document: 'arena_matches/{matchId}', retry: true },
  async (event) => {
    const before = event.data?.before?.data() || {};
    const after = event.data?.after?.data() || {};
    if (JSON.stringify(before.scoreHistory || []) === JSON.stringify(after.scoreHistory || [])) return;
    await processArenaMatchXp(event.params.matchId);
  },
);

module.exports = { onArenaMatchUpdated, processArenaMatchXp };
