const { paypalPayoutRequest, paypalWebhook } = require('../services/paypalPayout');

// This route is reserved for PayPal payouts and PayPal webhooks only.
// Messaging, social likes, push notifications, account lifecycle and ZEGO
// each have dedicated Vercel Function routes.
module.exports = async function paypalApi(req, res) {
  const handler = String(req.query?.handler || 'request');
  if (handler === 'webhook') return paypalWebhook(req, res);
  if (handler === 'request') return paypalPayoutRequest(req, res);
  return res.status(404).json({ error: 'PAYPAL_HANDLER_NOT_FOUND' });
};

module.exports.config = { api: { bodyParser: { sizeLimit: '2mb' } } };
