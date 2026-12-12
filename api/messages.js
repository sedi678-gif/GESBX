const { handlers } = require('./paypal');

module.exports = function messagesApi(req, res) {
  return handlers.messages(req, res);
};

module.exports.config = { api: { bodyParser: { sizeLimit: '2mb' } } };
