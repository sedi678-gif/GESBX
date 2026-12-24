'use strict';

const DAY_MS = 24 * 60 * 60 * 1000;
const BAKU_OFFSET_MS = 4 * 60 * 60 * 1000;
const POST_XP_PER_POST = 450;
const POST_DAILY_LIMIT = 10;
const VIEW_DAILY_LIMIT = 800;
const VIEW_FIRST_TIER_LIMIT = 500;
const VIEW_FIRST_TIER_XP = 5;
const VIEW_NEXT_TIER_XP = 0.1;
const REFERRAL_XP_THRESHOLD = 8000;
const REFERRAL_REWARD_XP = 1000;
const BOOST_STANDARD_SECONDS_PER_100_XP = 10;
const BOOST_VIP_SECONDS_PER_100_XP = 15;

function bakuDayKey(timestampMs = Date.now()) {
  return new Date(Number(timestampMs) + BAKU_OFFSET_MS).toISOString().slice(0, 10);
}

function bakuWeekKey(timestampMs = Date.now()) {
  const shifted = new Date(Number(timestampMs) + BAKU_OFFSET_MS);
  const day = new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()));
  const weekday = (day.getUTCDay() + 6) % 7;
  day.setUTCDate(day.getUTCDate() - weekday);
  return day.toISOString().slice(0, 10);
}

function calculateViewXp(viewNumber) {
  const n = Math.max(0, Math.trunc(Number(viewNumber) || 0));
  if (n <= 0 || n > VIEW_DAILY_LIMIT) return 0;
  if (n <= VIEW_FIRST_TIER_LIMIT) return VIEW_FIRST_TIER_XP;
  return VIEW_NEXT_TIER_XP;
}

function calculatePostXp(dailyPostNumber) {
  const n = Math.max(0, Math.trunc(Number(dailyPostNumber) || 0));
  return n >= 1 && n <= POST_DAILY_LIMIT ? POST_XP_PER_POST : 0;
}

function calculateDamageTransfer(damage, defenderBalance, xpEnabled = true) {
  if (!xpEnabled) return 0;
  const damageXp = Math.max(0, Math.trunc(Number(damage) || 0));
  const balance = Math.max(0, Math.round((Number(defenderBalance) || 0) * 10) / 10);
  return Math.round(Math.min(damageXp, balance) * 10) / 10;
}

function isVipBoostRate(player, now = Date.now()) {
  const cosmeticsVipUntil = Number(player?.cosmetics?.vip?.expiresAt) || 0;
  const vipUntil = Math.max(
    Number(player?.vipExpiresAt) || 0,
    Number(player?.creatorPanelExpiresAt) || 0,
    cosmeticsVipUntil,
  );
  return player?.userPlan === 'VIP_PRO'
    && player?.hasVipPass === true
    && (player?.isVipLifetime === true || vipUntil > now);
}

function isXpEnabled(player) {
  // proPanelActive is the single persisted XP OFF switch (social-only mode).
  return player?.proPanelActive !== true;
}

const XP_SOURCES = ['posts', 'views', 'referrals', 'cards', 'match3', 'boost', 'other'];
const roundXp = value => Math.round((Number(value) || 0) * 10) / 10;
function xpSource(type) {
  if (type === 'post_create') return 'posts';
  if (['image_view', 'video_view', 'reel_view'].includes(type)) return 'views';
  if (type === 'referral_reward') return 'referrals';
  if (String(type).startsWith('solo_arena_match3_')) return 'match3';
  if (String(type).startsWith('solo_arena_')) return 'cards';
  if (type === 'discover_boost_purchase') return 'boost';
  return 'other';
}
function emptySources() {
  return Object.fromEntries(XP_SOURCES.map(source => [source, { earned: 0, spent: 0 }]));
}

function writeXpLedgerTx({ tx, db, FieldValue, ref, input, now = Date.now() }) {
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || Math.abs(amount) > Number.MAX_SAFE_INTEGER) throw new TypeError('XP amount must be a finite safe number.');
  const normalizedAmount = Math.round(amount * 10) / 10;
  const playerId = String(input.playerId || '');
  if (!/^\d{1,20}$/.test(playerId)) throw new TypeError('Invalid XP player ID.');
  const dayKey = bakuDayKey(now);
  const weekKey = bakuWeekKey(now);
  const earned = Math.max(0, normalizedAmount);
  const spent = Math.max(0, -normalizedAmount);
  const isBoostSpend = input.type === 'discover_boost_purchase';
  const isBattleTransfer = String(input.type || '').startsWith('solo_arena_');
  const rankDelta = input.rankDelta == null ? (isBoostSpend ? 0 : normalizedAmount) : Number(input.rankDelta);
  const allianceDelta = input.allianceDelta == null ? (isBoostSpend ? 0 : normalizedAmount) : Number(input.allianceDelta);
  const allianceLoss = isBattleTransfer ? spent : 0;
  const sourceKey = xpSource(input.type);
  const sourceIncrement = { [sourceKey]: { earned: FieldValue.increment(earned), spent: FieldValue.increment(spent) } };
  if (!Number.isFinite(input.xpAfter) || input.xpAfter < 0 || !Number.isFinite(rankDelta) || !Number.isFinite(allianceDelta)) {
    throw new TypeError('Invalid XP settlement.');
  }

  tx.create(ref, {
    authUid: input.uid, playerId, operationId: input.operationId, type: input.type,
    amount: normalizedAmount, earnedAmount: earned, spentAmount: spent, xpAfter: input.xpAfter,
    source: input.source, result: input.result, dayKey, weekKey, rankDelta, allianceDelta,
    createdAt: FieldValue.serverTimestamp(),
  });

  if (earned > 0 || spent > 0) {
    tx.set(db.doc('players/' + playerId), {
      xp: roundXp(input.xpAfter),
      lifetimeXpEarned: FieldValue.increment(earned),
      lifetimeXpSources: sourceIncrement,
      lifetimeBattleLostXp: FieldValue.increment(allianceLoss),
      lifetimeXpSpent: FieldValue.increment(spent),
      xpLedgerUpdatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  }

  if (rankDelta !== 0 || earned > 0 || spent > 0) {
    tx.set(db.doc('xp_leaderboard_daily/' + dayKey + '/entries/' + playerId), {
      playerId, name: String(input.name || playerId).slice(0, 64),
      score: FieldValue.increment(rankDelta), earnedXp: FieldValue.increment(earned),
      spentXp: FieldValue.increment(spent), battleLostXp: FieldValue.increment(allianceLoss), sources: sourceIncrement, dayKey, updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  }

  const allianceId = String(input.allianceId || '').trim();
  // Track the player's alliance-specific contribution for weekly cash distribution.
  // Same-alliance transfers balance to zero at the alliance level, but each
  // participant retains their own contribution.
  if (allianceId && /^[A-Za-z0-9_-]{1,128}$/.test(allianceId) && allianceDelta !== 0) {
    tx.set(db.doc('xp_alliance_members_weekly/' + weekKey + '/alliances/' + allianceId + '/members/' + playerId), {
      playerId, name: String(input.name || playerId).slice(0, 64),
      score: FieldValue.increment(allianceDelta), updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  }
  if (input.skipAllianceAggregation !== true
    && allianceId && /^[A-Za-z0-9_-]{1,128}$/.test(allianceId)
    && (allianceDelta !== 0 || earned > 0 || allianceLoss > 0)) {
    tx.set(db.doc('xp_leaderboard_weekly/' + weekKey + '/entries/' + allianceId), {
      allianceId, name: String(input.allianceName || allianceId).slice(0, 64),
      score: FieldValue.increment(allianceDelta), earnedXp: FieldValue.increment(earned),
      lostXp: FieldValue.increment(allianceLoss), weekKey, updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
  }
}

async function getLifetimeEarnedXpTx({ tx, db, playerId, player }) {
  const stored = Number(player?.lifetimeXpEarned);
  if ((player?.xpStatsVersion === 1 || player?.xpLifetimeVersion === 1) && Number.isFinite(stored) && stored >= 0) return roundXp(stored);
  const [ledger, rewards] = await Promise.all([
    tx.get(db.collection('xp_ledger').where('playerId', '==', String(playerId))),
    tx.get(db.collection('xp_post_rewards').where('userId', '==', String(playerId))),
  ]);
  return require('./xpStatsRead').tallyHistory(ledger, rewards).earned;
}
async function getLifetimeEarnedXp({ db, playerId }) {
  return db.runTransaction(async tx => {
    const player = (await tx.get(db.doc('players/' + String(playerId)))).data();
    return getLifetimeEarnedXpTx({ tx, db, playerId, player });
  });
}

module.exports = {
  DAY_MS, BAKU_OFFSET_MS,
  POST_XP_PER_POST, POST_DAILY_LIMIT,
  VIEW_DAILY_LIMIT, VIEW_FIRST_TIER_LIMIT, VIEW_FIRST_TIER_XP, VIEW_NEXT_TIER_XP,
  REFERRAL_XP_THRESHOLD, REFERRAL_REWARD_XP,
  BOOST_STANDARD_SECONDS_PER_100_XP, BOOST_VIP_SECONDS_PER_100_XP,
  roundXp, xpSource, emptySources, XP_SOURCES, bakuDayKey, bakuWeekKey, calculateViewXp, calculatePostXp, calculateDamageTransfer, isVipBoostRate, isXpEnabled,
  writeXpLedgerTx, getLifetimeEarnedXpTx, getLifetimeEarnedXp,
};
