const { test } = require('node:test');
const assert = require('node:assert/strict');
const security = require('./apiSecurity');
test('only active approved public IDs are ranked and concurrent requests reuse one query', async t => {
  const now = Date.now();
  const docs = Array.from({length: 22}, (_,i) => ({id:String(i), data:()=>({
    moderationStatus:i===21?'pending':'approved',expiresAt: i===20?now:now+60000,
    likes:i,views:50,commentsCount:0,
  })}));
  let reads = 0;
  const query = {collection(){return this},where(){return this}, orderBy(){return this},
    limit(n){assert.equal(n,400);return this},select(){return this},async get(){reads++;return {docs}}};
  t.mock.method(security,'getAdminFirestore',()=>query);
  const handler = require('../api/explore-popular');
  const res = {setHeader(){},status(n){assert.equal(n,200);return this},json(data){return data.ids}};
  const run = ()=>handler({method:'GET',headers:{}},res);
  const [first,second]=await Promise.all([run(),run()]);
  assert.equal(reads,1);
  assert.deepEqual(first, Array.from({length:16},(_,i)=>String(19-i)));
  assert.deepEqual(first,second);
});
