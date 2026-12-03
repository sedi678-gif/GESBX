const handler = require('../services/reelRewards');

module.exports = async function reelRewardsDispatcher(req, res) {
  req.query = req.query || {};
  return handler(req, res);
};
