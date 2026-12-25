const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readOwnProfile} = require('./profileRecovery');
const record = (id, data) => ({id, data:()=>data});
const fixture = (users, players=[]) => ({
  collection: name => ({
    where: (field, op, uid) => {
      assert.equal(field,'firebaseUid'); assert.equal(op,'=='); assert.equal(uid,'owner');
      const docs = name==='users'?users:players;
      return { limit: () => ({get:async()=>({docs,empty:docs.length===0})}) };
    },
  }),
  doc: path => ({get:async()=>{assert.equal(path,'private_user_profiles/owner');return {exists:true,data:()=>({birthDate:'2001-01-01',secret:'private'})}}}),
});
test('restore an existing profile with its original ID and only allowed fields', async()=>{
  const result=await readOwnProfile(fixture([record('104',{firebaseUid:'owner',name:'Amin',manat:900,secret:'private'})]),'owner');
  assert.deepEqual(result,{status:'found',profile:{id:'104',firebaseUid:'owner',name:'Amin',birthDate:'2001-01-01'}});
});
test('a missing user with a player record needs repair, never re-registration',async()=>{
  await assert.rejects(readOwnProfile(fixture([], [record('104',{firebaseUid:'owner'})]),'owner'), /PROFILE_REPAIR_REQUIRED/);
});
test('duplicate, mismatched and restricted profile records never authorize registration',async()=>{
  await assert.rejects(readOwnProfile(fixture([record('104',{firebaseUid:'owner'}),record('105',{firebaseUid:'owner'})]),'owner'), /PROFILE_ID_MISMATCH/);
  await assert.rejects(readOwnProfile(fixture([record('104',{firebaseUid:'other'})]),'owner'), /PROFILE_OWNER_MISMATCH/);
  await assert.rejects(readOwnProfile(fixture([record('104',{firebaseUid:'owner',banned:true})]),'owner'), /ACCOUNT_RESTRICTED/);
});
test('only an explicitly confirmed empty users and players query reports missing',async()=>{
  assert.deepEqual(await readOwnProfile(fixture([]),'owner'),{status:'missing'});
  const db=fixture([]);
  db.collection=()=>({where:()=>({limit:()=>({get:async()=>{throw Error('RESOURCE_EXHAUSTED')}})})});
  await assert.rejects(readOwnProfile(db,'owner'), /RESOURCE_EXHAUSTED/);
});
