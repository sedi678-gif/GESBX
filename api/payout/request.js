const { handlers } = require('../paypal');

module.exports = function paypalPayoutRequestApi(req, res) {
  return handlers.paypalRequest(req, res);
};
