'use strict';
function respondToQuota(error, res, sendJson) {
  if (Number(error?.code) !== 8 && !['RESOURCE_EXHAUSTED', 'resource-exhausted'].includes(error?.code)) return false;
  res.setHeader('Retry-After', '60');
  sendJson(res, 503, { error: 'FIRESTORE_QUOTA_EXCEEDED' });
  return true;
}
module.exports = { respondToQuota };
