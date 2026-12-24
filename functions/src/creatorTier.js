'use strict';

// Classify a newly verified watch using the creator's server-owned entitlement
// at the watch completion timestamp. Persist this alongside the event.
function creatorTierAt(player, atMillis) {
  const at = Number(atMillis);
  if (!Number.isFinite(at) || at <= 0 || !player) return null;
  const starts = Number(player.creatorPanelStartedAt) || 0;
  const ends = Number(player.creatorPanelExpiresAt) || 0;
  if (player.isVipLifetime === true || (player.userPlan === 'VIP_PRO' && starts <= at && ends > at)) return 'vip';
  const standardSince = Number(player.freeCreatorPanelClaimedAt) || 0;
  if ((standardSince > 0 && standardSince <= at) || (ends > 0 && ends <= at)) return 'standard';
  return null;
}

module.exports = { creatorTierAt };
