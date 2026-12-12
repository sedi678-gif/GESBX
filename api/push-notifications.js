const { handlers } = require('./paypal');

module.exports = function pushNotificationsApi(req, res) {
  const action = String(req.query?.action || '');
  if (action === 'register') return handlers.pushRegister(req, res);
  if (action === 'send') return handlers.pushSend(req, res);
  if (action === 'inbox') return handlers.pushInbox(req, res);
  if (action === 'read') return handlers.pushRead(req, res);
  return res.status(400).json({ error: 'invalid_push_action' });
};
