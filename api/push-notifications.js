const push = require('../services/pushNotifications');
module.exports = async function pushNotificationsApi(req, res) {
  const action = String(req.query?.action || '');
  if (action === 'unregister') return push.unregister(req, res);
  if (action === 'register') return push.register(req, res);
  if (action === 'send') return push.send(req, res);
  if (action === 'inbox') return push.inbox(req, res);
  if (action === 'read') return push.markRead(req, res);
  return res.status(404).json({ error: 'PUSH_ACTION_NOT_FOUND' });
};
