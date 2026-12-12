const { handlers } = require('../paypal');

module.exports = function paypalWebhookApi(req, res) {
  return handlers.paypalWebhook(req, res);
};
