const { expirePost } = require('../services/postExpiry');
const { r2Request } = require('../services/r2Storage');
const { timingSafeEqual } = require('node:crypto');
const { getAdminFirestore } = require('../services/firebaseAdmin');
module.exports = async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  const received = Buffer.from(String(req.headers.authorization || ''));
  const expected = Buffer.from('Bearer ' + (secret || ''));
  if (req.method !== 'GET') return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  if (!secret || received.length !== expected.length || !timingSafeEqual(received, expected)) return res.status(401).json({ error: 'UNAUTHORIZED' });
  const db = getAdminFirestore();
  const now = Date.now();
  let deleted = 0, failed = 0, cursor;
  for (let page = 0; page < 10; page++) {
    let query = db.collection('posts').where('expiresAt', '<=', now).orderBy('expiresAt').limit(20);
    if (cursor) query = query.startAfter(cursor);
    const docs = (await query.get()).docs;
    for (let i = 0; i < docs.length; i += 5) {
      const results = await Promise.allSettled(docs.slice(i, i + 5).map(s => expirePost(db, s, now, r2Request)));
      for (const result of results) {
        if (result.status === 'rejected') failed++;
        else if (result.value) deleted++;
      }
    }
    if (docs.length < 20) break;
    cursor = docs.at(-1);
  }
  return res.status(failed ? 500 : 200).json({ deleted, failed });
};
