const { handlers } = require('./paypal');

module.exports = function accountLifecycleApi(req, res) {
  return handlers.accountLifecycle(req, res);
};
