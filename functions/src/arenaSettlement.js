'use strict';
const crypto = require('node:crypto');
const { calculateDamageTransfer, isXpEnabled, bakuWeekKey, writeXpLedgerTx, roundXp } = require('./xpEngine');
const sha256 = value => crypto.createHash('sha256').update(String(value)).digest('hex');
const operationDocId = (uid, operationId) => sha256(String(uid) + ':' + String(operationId)).slice(0, 48);
const USER_ID = /^\d{1,20}$/;
const storedXp = player => Math.max(0, roundXp(player?.xp));
const empty = matchId => ({ matchId, settledTicks: 0, referralCandidates: [], xpTransfers: [], xpEarnedPlayerIds: [] });
function playerForSide(match, side) {
  const ids = side === 'home' ? match.homePlayerIds : match.awayPlayerIds;
  return Array.isArray(ids) ? String(ids.find((id) => typeof id === 'string' && id) || '') : '';
}

async function processArenaMatchXp({ db, FieldValue, matchId, uid, includeTotals = false, error = (status, code) => new Error(code) }) {
  const matchRef = db.doc('arena_matches/' + matchId);
  const proofRef = db.doc('solo_arena_matches/' + matchId);
  const stateRef = db.doc('arena_xp_settlement_state/' + matchId);
  const [matchSnap, proofSnap, stateSnap] = await Promise.all([
    matchRef.get(), proofRef.get(), stateRef.get(),
  ]);
  if (!matchSnap.exists || !proofSnap.exists) { if (uid) throw error(404, 'MATCH_NOT_FOUND'); return empty(matchId); }
  const match = matchSnap.data() || {};
  const proof = proofSnap.data() || {};
  if (match.matchType !== 'solo_random' || match.gameMode !== '1v1') return empty(matchId);
  if (uid && (!Array.isArray(proof.authUids) || !proof.authUids.includes(uid))) {
    throw error(403, 'MATCH_ACCESS_DENIED');
  }
  const homeId = playerForSide(match, 'home');
  const awayId = playerForSide(match, 'away');
  if (!USER_ID.test(homeId) || !USER_ID.test(awayId) || homeId === awayId
    || proof.matchId !== matchId || JSON.stringify(proof.playerIds) !== JSON.stringify([homeId, awayId])) {
    if (uid) throw error(409, 'MATCH_PROOF_INVALID');
    return empty(matchId);
  }

  if (match.xpSettlementVersion === 2) {
    // New matches transfer only the final difference. No repeated gross gains
    // from exchanging hits, and a low interim balance cannot reverse the winner.
    if (match.status !== 'closed' || match.result?.status !== 'COMPLETED') return empty(matchId);
    return db.runTransaction(async tx => {
      const finalRef = db.doc('arena_xp_final/' + matchId);
      const refs = [db.doc('players/' + homeId), db.doc('players/' + awayId)];
      const userRefs = [db.doc('users/' + homeId), db.doc('users/' + awayId)];
      const [final, latest, a, b, ua, ub] = await Promise.all([tx.get(finalRef),tx.get(matchRef),...refs.map(r=>tx.get(r)),...userRefs.map(r=>tx.get(r))]);
      if (final.exists) return final.data().result;
      const m=latest.data() || {};
      if (m.status !== 'closed' || m.result?.status !== 'COMPLETED' || m.xpSettlementVersion !== 2) return empty(matchId);
      const players=[a.data(),b.data()], users=[ua.data(),ub.data()], ids=[homeId,awayId];
      const uids=proof.authUids || [];
      const eligible=players.every((p,i)=>p&&users[i]&&p.firebaseUid===uids[i]&&users[i].firebaseUid===uids[i]&&
        !p.banned&&!p.frozen&&!p.deleted&&!users[i].banned&&!users[i].frozen&&!users[i].deleted&&isXpEnabled(p)) && uids[0]!==uids[1];
      const diff=roundXp((Number(m.sideScores?.home)||0)-(Number(m.sideScores?.away)||0));
      const winner=diff>0?0:diff<0?1:-1;
      const loser=1-winner;
      const transfer=winner<0?0:calculateDamageTransfer(Math.abs(diff),storedXp(players[loser]),eligible);
      const result={...empty(matchId),settledTicks:1};
      if (transfer>0) {
        const same=Boolean(players[0].allianceId && players[0].allianceId===players[1].allianceId);
        const settlementAt=Date.now();
        for (let i=0;i<2;i++) {
          const p=players[i],amount=i===winner?transfer:-transfer,op='arena_final_'+matchId+'_'+i;
          writeXpLedgerTx({tx,db,FieldValue,now:settlementAt,ref:db.doc('xp_ledger/'+operationDocId(uids[i],op)),input:{
            uid:uids[i],playerId:ids[i],name:p.displayName||p.name||ids[i],allianceId:p.allianceId||'',allianceName:p.allianceName||'',
            skipAllianceAggregation:same,operationId:op,type:amount>0?'solo_arena_final_in':'solo_arena_final_out',
            amount,xpAfter:roundXp(storedXp(p)+amount),source:matchId,result:{matchId,transfer,damageDifference:Math.abs(diff)}
          }});
          result.xpTransfers.push({playerId:ids[i],amount});
        }
        result.xpEarnedPlayerIds=[ids[winner]];
        if (players[winner].hasAppliedReferral===true) result.referralCandidates=[ids[winner]];
      }
      tx.create(finalRef,{matchId,result,createdAt:FieldValue.serverTimestamp()});
      return result;
    });
  }

  const history = Array.isArray(match.scoreHistory) ? match.scoreHistory : [];
  const historyEntries = history.map((tickValue, index) => {
    const tick = tickValue || {};
    const score = Math.max(0, Math.trunc(Number(tick.score) || 0));
    const side = tick.side === 'home' || tick.side === 'away' ? tick.side : null;
    const tickAt = Number(tick.at) || Number(match.updatedAt) || Number(match.createdAt) || 0;
    const legacyTickKey = side && score > 0
      ? sha256(matchId + ':' + tickAt + ':' + side + ':' + score + ':' + (tick.id || '')).slice(0, 32)
      : '';
    const tickKey = side && score > 0
      ? sha256(matchId + ':' + tickAt + ':' + side + ':' + score + ':' + (tick.id || 'legacy-' + index)).slice(0, 32)
      : '';
    return { tick, index, score, side, tickAt, tickKey, legacyTickKey };
  });

  const state = stateSnap.exists ? stateSnap.data() || {} : {};
  const lastProcessedKey = String(state.lastProcessedTickKey || '');
  const lastProcessedIndex = historyEntries.findIndex((entry) => entry.tickKey === lastProcessedKey || entry.legacyTickKey === lastProcessedKey);
  let startIndex = 0;
  if (lastProcessedIndex >= 0) {
    startIndex = lastProcessedIndex + 1;
  } else if (stateSnap.exists && Number(state.lastProcessedAt) > 0) {
    const lastProcessedAt = Number(state.lastProcessedAt);
    const firstNewIndex = historyEntries.findIndex((entry) => entry.tickAt > lastProcessedAt);
    if (firstNewIndex >= 0) startIndex = firstNewIndex;
    else if (historyEntries.length && historyEntries[historyEntries.length - 1].tickAt >= lastProcessedAt) {
      startIndex = historyEntries.length - 1;
    } else {
      startIndex = historyEntries.length;
    }
  }

  let settledTicks = 0;
  const referralCandidates = new Set();
  for (let cursor = startIndex; cursor < historyEntries.length; cursor += 1) {
    const entry = historyEntries[cursor];
    const { tick, index, score, side, tickAt, tickKey, legacyTickKey } = entry;
    if (!tickKey || !side || score <= 0) continue;

    const attackerId = side === 'home' ? homeId : awayId;
    const defenderId = side === 'home' ? awayId : homeId;
    const attackerUid = String((side === 'home' ? proof.authUids[0] : proof.authUids[1]) || '');
    const defenderUid = String((side === 'home' ? proof.authUids[1] : proof.authUids[0]) || '');
    if (!attackerUid || !defenderUid || attackerUid === defenderUid) continue;

    const processedRef = db.doc('arena_xp_processed/' + matchId + '_' + tickKey);
    const legacyProcessedRef = db.doc('arena_xp_processed/' + matchId + '_' + legacyTickKey);
    const operationId = 'arena_damage_' + matchId + '_' + tickKey;
    const legacyOperationId = 'arena_damage_' + matchId + '_' + legacyTickKey;
    const attackerLedgerRef = db.doc('xp_ledger/' + operationDocId(attackerUid, operationId + '_in'));
    const defenderLedgerRef = db.doc('xp_ledger/' + operationDocId(defenderUid, operationId + '_out'));
    const legacyAttackerLedgerRef = db.doc('xp_ledger/' + operationDocId(attackerUid, legacyOperationId + '_in'));
    const legacyDefenderLedgerRef = db.doc('xp_ledger/' + operationDocId(defenderUid, legacyOperationId + '_out'));
    const attackerRef = db.doc('players/' + attackerId);
    const defenderRef = db.doc('players/' + defenderId);
    const attackerUserRef = db.doc('users/' + attackerId);
    const defenderUserRef = db.doc('users/' + defenderId);
    const eventAt = tickAt > 0 ? tickAt : Date.now();

    const settled = await db.runTransaction(async (tx) => {
      const [stateSnapNow, processedSnap, legacyProcessedSnap] = await Promise.all([
        tx.get(stateRef), tx.get(processedRef), tx.get(legacyProcessedRef),
      ]);
      const currentState = stateSnapNow.exists ? stateSnapNow.data() || {} : {};
      const currentKey = String(currentState.lastProcessedTickKey || '');
      const currentIndex = historyEntries.findIndex((item) => item.tickKey === currentKey || item.legacyTickKey === currentKey);
      const stateAlreadyAhead = currentIndex >= index
        || (currentIndex < 0 && Number(currentState.lastProcessedAt) > eventAt);
      if (stateAlreadyAhead) return false;

      if (processedSnap.exists) {
        tx.set(stateRef, {
          lastProcessedTickKey: tickKey, lastProcessedAt: eventAt,
          lastProcessedIndex: index, updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        return false;
      }

      if (legacyProcessedSnap.exists) {
        tx.create(processedRef, {
          matchId, tickKey, index, amount: 0, reason: 'legacy_tick_already_processed',
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.set(stateRef, {
          lastProcessedTickKey: tickKey, lastProcessedAt: eventAt,
          lastProcessedIndex: index, updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        return true;
      }

      const [attackerSnap, defenderSnap, attackerUserSnap, defenderUserSnap, attackerLedgerSnap, defenderLedgerSnap,
        legacyAttackerLedgerSnap, legacyDefenderLedgerSnap] = await Promise.all([
        tx.get(attackerRef), tx.get(defenderRef), tx.get(attackerUserRef), tx.get(defenderUserRef),
        tx.get(attackerLedgerRef), tx.get(defenderLedgerRef), tx.get(legacyAttackerLedgerRef), tx.get(legacyDefenderLedgerRef),
      ]);
      if (!attackerSnap.exists || !defenderSnap.exists || !attackerUserSnap.exists || !defenderUserSnap.exists) {
        tx.create(processedRef, {
          matchId, tickKey, index, amount: 0, reason: 'player_missing',
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.set(stateRef, {
          lastProcessedTickKey: tickKey, lastProcessedAt: eventAt,
          lastProcessedIndex: index, updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        return true;
      }
      if (attackerLedgerSnap.exists || defenderLedgerSnap.exists || legacyAttackerLedgerSnap.exists || legacyDefenderLedgerSnap.exists) {
        tx.create(processedRef, {
          matchId, tickKey, index, amount: 0, reason: 'ledger_already_exists',
          createdAt: FieldValue.serverTimestamp(),
        });
        tx.set(stateRef, {
          lastProcessedTickKey: tickKey, lastProcessedAt: eventAt,
          lastProcessedIndex: index, updatedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        return true;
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
        tx.update(attackerRef, { updatedAt: eventAt });
        tx.update(defenderRef, { updatedAt: eventAt });
        writeXpLedgerTx({
          tx, db, FieldValue, ref: attackerLedgerRef,
          input: {
            uid: attackerUid, playerId: attackerId,
            name: attacker.displayName || attacker.username || attacker.name || attackerId,
            allianceId: attacker.allianceId || '', allianceName: attacker.allianceName || '',
            skipAllianceAggregation: sameAlliance,
            operationId: operationId + '_in', type: 'solo_arena_damage_in',
            amount: transfer, xpAfter: attackerAfter, source: matchId,
            result: { matchId, tickIndex: index, damage: score, transfer },
          },
          now: eventAt,
        });
        writeXpLedgerTx({
          tx, db, FieldValue, ref: defenderLedgerRef,
          input: {
            uid: defenderUid, playerId: defenderId,
            name: defender.displayName || defender.username || defender.name || defenderId,
            allianceId: defender.allianceId || '', allianceName: defender.allianceName || '',
            skipAllianceAggregation: sameAlliance,
            operationId: operationId + '_out', type: 'solo_arena_damage_out',
            amount: -transfer, xpAfter: defenderAfter, source: matchId,
            result: { matchId, tickIndex: index, damage: score, transfer },
          },
          now: eventAt,
        });
        if (sameAlliance && /^[A-Za-z0-9_-]{1,128}$/.test(sharedAllianceId)) {
          const weekKey = bakuWeekKey(eventAt);
          tx.set(db.doc('xp_leaderboard_weekly/' + weekKey + '/entries/' + sharedAllianceId), {
            allianceId: sharedAllianceId,
            name: String(attacker.allianceName || defender.allianceName || sharedAllianceId).slice(0, 64),
            score: FieldValue.increment(0),
            earnedXp: FieldValue.increment(transfer),
            lostXp: FieldValue.increment(transfer),
            weekKey,
            updatedAt: FieldValue.serverTimestamp(),
          }, { merge: true });
        }
        if (attacker.hasAppliedReferral === true) referralCandidates.add(attackerId);
      }
      tx.create(processedRef, {
        matchId, tickKey, index, attackerPlayerId: attackerId, defenderPlayerId: defenderId,
        amount: transfer, damage: score, reason: transfer > 0 ? 'settled' : 'not_eligible_or_empty_balance',
        createdAt: FieldValue.serverTimestamp(),
      });
      tx.set(stateRef, {
        lastProcessedTickKey: tickKey, lastProcessedAt: eventAt,
        lastProcessedIndex: index, updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
      return true;
    });
    if (settled) settledTicks += 1;
  }

  if (!includeTotals) return { ...empty(matchId), settledTicks, referralCandidates: [...referralCandidates] };
  const processedPairs = await Promise.all(historyEntries.filter(entry=>entry.tickKey).map(async (entry) => {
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
    matchId, settledTicks, referralCandidates: [...referralCandidates],
    xpTransfers: [...totals.entries()].filter(([, amount]) => amount !== 0).map(([playerId, amount]) => ({ playerId, amount })),
    xpEarnedPlayerIds: [...xpEarnedPlayerIds],
  };
}
module.exports = { processArenaMatchXp };
