const handlers = {
  getXpStatistics: require('../services/xpStatisticsHandler'),
  getMyReferralCode: require('../services/referralHandlers/getMyReferralCode'),
  getMyReferrals: require('../services/referralHandlers/getMyReferrals'),
  applyReferral: require('../services/referralHandlers/applyReferral'),
  checkReferralActivation: require('../services/referralHandlers/checkReferralActivation'),
  startReelRewardView: require('../services/reelRewards'),
  heartbeatReelRewardView: require('../services/reelRewards'),
  completeReelRewardView: require('../services/reelRewards'),
  listPendingReviews: require('../services/referralHandlers/adminReview').listPendingReviews,
  reviewReferral: require('../services/referralHandlers/adminReview').reviewReferral,
};

module.exports = async function referralsDispatcher(req, res) {
  const action = String(req.query?.action || '');
  const handler = handlers[action];
  if (!handler) {
    res.setHeader('Allow', 'POST, OPTIONS');
    return res.status(400).json({ error: 'INVALID_REFERRAL_ACTION' });
  }
  return handler(req, res);
};
