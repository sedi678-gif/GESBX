const { applyCors, getAdminFirestore } = require('../services/apiSecurity');
const { live } = require('../services/postExpiry');

// Only public IDs are cached. Clients still read each selected post through
// Firestore rules and immediately drop expired, removed or moderated posts.
let cache;
let loading;
async function popularIds(now) {
  if (cache && cache.until > now) return cache.ids;
  if (!loading) {
    loading = getAdminFirestore().collection('posts')
      .where('moderationStatus', '==', 'approved')
      .where('createdAt', '>', now - 86400000).orderBy('createdAt', 'desc')
      .limit(400).select('moderationStatus', 'expiresAt', 'views', 'likes', 'commentsCount')
      .get().then(snapshot => {
        const ranked = [];
        for (const doc of snapshot.docs) {
          const post = doc.data();
          if (!live(post, now)) continue;
          const views = Math.max(0, Number(post.views) || 0);
          const likes = Math.max(0, Number(post.likes) || 0);
          const comments = Math.max(0, Number(post.commentsCount) || 0);
          const reactions = Math.min(views, likes + Math.min(views, comments) / 2);
          if (reactions > 0) ranked.push({ id: doc.id, score: reactions / (views + 10) * Math.log2(views + 1) });
        }
        const ids = ranked.sort((a,b) => b.score - a.score).slice(0, 16).map(row => row.id);
        cache = { ids, until: now + 300000 };
        return ids;
      }).finally(() => { loading = null; });
  }
  return loading;
}

module.exports = async (req,res) => {
  if (applyCors(req,res,'GET, OPTIONS')) return;
  if (req.method !== 'GET') return res.status(405).end();
  try {
    const ids = await popularIds(Date.now());
    res.setHeader('Cache-Control','public, max-age=60, s-maxage=300');
    return res.status(200).json({ ids });
  } catch (error) {
    console.warn('Explore popular selection unavailable', error.code);
    return res.status(503).json({ ids: [] });
  }
};
