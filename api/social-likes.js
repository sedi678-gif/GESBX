const { handlers } = require('./paypal');

module.exports = function socialLikesApi(req, res) {
  return handlers.socialLikes(req, res);
};
