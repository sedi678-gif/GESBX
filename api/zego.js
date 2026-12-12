const { handlers } = require('./paypal');

module.exports = function zegoApi(req, res) {
  const action = String(req.query?.handler || '');
  if (action === 'zego-token') return handlers.zegoToken(req, res);
  if (action === 'zego-register-user') return handlers.zegoRegisterUser(req, res);
  return res.status(400).json({ error: 'invalid_zego_action' });
};
