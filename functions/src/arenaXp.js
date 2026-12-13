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
    const tickKey = require('node:crypto').createHash('sha256')
      .update(matchId + ':' + tickAt + ':' + side + ':' + score + ':' + (tick.id || ''))
      .digest('hex').slice(0, 32);
    const processedRef = db.doc('arena_xp_processed/' + matchId + '_' + tickKey);
    const operationId = 'arena_damage_' + matchId + '_' + tickKey;
    const attackerLedgerRef = db.doc('xp_ledger/' + operationDocId(attackerUid, operationId + '_in'));
    const defenderLedgerRef = db.doc('xp_ledger/' + operationDocId(defenderUid, operationId + '_out'));
    const attackerRef = db.doc('players/' + attackerId);
    const defenderRef = db.doc('players/' + defenderId);
    const eventAt = Math.max(0, Number(tick.at) || Number(match.updatedAt) || Date.now());

    await db.runTransaction(async (tx) => {
      const [processedSnap, attackerSnap, defenderSnap, attackerLedgerSnap, defenderLedgerSnap] = await Promise.all([
        tx.get(processedRef), tx.get(attackerRef), tx.get(defenderRef),
        tx.get(attackerLedgerRef), tx.get(defenderLedgerRef),
      ]);
      if (processedSnap.exists) return;
      if (!attackerSnap.exists || !defenderSnap.exists) {
        tx.create(processedRef, { matchId, index, amount: 0, reason: 'player_missing', createdAt: FieldValue.serverTimestamp() });
        return;
      }
      if (attackerLedgerSnap.exists || defenderLedgerSnap.exists) {
        tx.create(processedRef, { matchId, index, amount: 0, reason: 'ledger_already_exists', createdAt: FieldValue.serverTimestamp() });
        return;
      }

      const attacker = attackerSnap.data() || {};
      const defender = defenderSnap.data() || {};
      const linked = attacker.firebaseUid === attackerUid && defender.firebaseUid === defenderUid;
      const eligible = linked
        && isXpEnabled(attacker) && isXpEnabled(defender)
        && attacker.banned !== true && defender.banned !== true
        && attacker.frozen !== true && defender.frozen !== true;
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

  const processedRefs = history.map((_, index) => db.doc('arena_xp_processed/' + matchId + '_' + index));
  const processedSnaps = await Promise.all(processedRefs.map((ref) => ref.get()));
  const totals = new Map();
  processedSnaps.forEach((snap) => {
    if (!snap.exists) return;
    const data = snap.data() || {};
    const amount = Math.max(0, Number(data.amount) || 0);
    if (!amount) return;
    totals.set(data.attackerPlayerId, (totals.get(data.attackerPlayerId) || 0) + amount);
    totals.set(data.defenderPlayerId, (totals.get(data.defenderPlayerId) || 0) - amount);
  });
  return {
    matchId,
    xpTransfers: [...totals.entries()].filter(([, amount]) => amount !== 0).map(([playerId, amount]) => ({ playerId, amount })),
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
