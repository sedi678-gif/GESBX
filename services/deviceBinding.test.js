const test = require('node:test');
const assert = require('node:assert/strict');
const { claimDevice } = require('./deviceBinding');
const { validatePlayVerdict, actionRequestHash } = require('./apiSecurity');
const uid = 'owner';
const deviceHash = 'a'.repeat(64);
const installationHash = 'b'.repeat(64);
const identity = {uid,deviceHash,installationHash};
function fixture(){
  const rows = new Map();
  const db = {doc:path=>path};
  const tx = {
    get: async path => ({exists:rows.has(path), data:()=>rows.get(path)}),
    create: (path,data) => {assert(!rows.has(path));rows.set(path,data);},
  };
  return {rows, claim: data => claimDevice(tx, db, data)};
}
test('a reinstall cannot claim a second account on the same Android key',async()=>{
  const {rows,claim} = fixture();
  await claim(identity);
  await claim(identity);
  assert.equal(rows.size,2);
  await assert.rejects(claim({...identity,uid:'other',installationHash:'c'.repeat(64)}),/DEVICE_ALREADY_BOUND/);
  assert.equal(rows.size,2);
  await claim({...identity,installationHash:'c'.repeat(64)});
  assert.equal(rows.size,3);
});
test('reject malformed proofs and a second account using an existing install',async()=>{
  const {claim}=fixture();
  await assert.rejects(claim({uid}),/DEVICE_PROOF_REQUIRED/);
  await claim(identity);
  await assert.rejects(claim({...identity,uid:'other',deviceHash:'d'.repeat(64)}),/DEVICE_ALREADY_BOUND/);
});
test('Play verdict binds a licensed Android app and device to one specific operation',()=>{
  const pkg='az.gesbx.app';
  const hash=actionRequestHash(uid,'applyReferral','op',{deviceKey:'a'},'install');
  const good={
    requestDetails:{requestPackageName:pkg,requestHash:hash,timestampMillis:Date.now()},
    appIntegrity:{packageName:pkg,appRecognitionVerdict:'PLAY_RECOGNIZED'},
    deviceIntegrity:{deviceRecognitionVerdict:['MEETS_DEVICE_INTEGRITY']},
    accountDetails:{appLicensingVerdict:'LICENSED'},
  };
  assert.equal(validatePlayVerdict(good,pkg,hash),good);
  for(const patch of [{accountDetails:{}},{deviceIntegrity:{}},{appIntegrity:{}},
    {requestDetails:{...good.requestDetails,timestampMillis:Date.now()-180000}},
    {requestDetails:{...good.requestDetails,requestHash:actionRequestHash(uid,'applyReferral','op',{deviceKey:'b'},'install')}}]){
    assert.throws(()=>validatePlayVerdict({...good,...patch},pkg,hash),/PLAY_INTEGRITY_REJECTED/);
  }
});
