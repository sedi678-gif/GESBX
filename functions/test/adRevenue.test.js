const { test } = require('node:test');
const assert = require('node:assert/strict');
require('firebase-admin/app').initializeApp({projectId:'demo-ad-revenue'});
const { calculateCreatorRevenuePayouts } = require('../src/creatorAdRevenue');
const { dailyRankRows, allocateByScore } = require('../src/gameAdPools');
const { isReceivedReport, splitCredit } = require('../src/adWalletCredit');
test('daily top ten has descending rank weights and every unit accounted for', () => {
  const rows = Array.from({length:12}, (_,i)=>({id:String(i+1),score:1000-i}));
  const ranks = dailyRankRows(rows);
  const p = allocateByScore(1000000, ranks,'weight');
  assert.equal(p.payouts.length,10);
  assert.equal(p.payouts.reduce((sum,r)=>sum+r.amountUnits,0),1000000);
  assert.equal(p.payouts.find(x=>x.recipientId==='1').amount,25);
  assert.equal(p.payouts.find(x=>x.recipientId==='10').amount,1);
});
test('weekly individual contribution allocation is proportional', () => {
  const p=allocateByScore(5000000,[{id:'1',weight:200},{id:'2',weight:100},{id:'3',weight:0}],'weight');
  assert.equal(p.payouts.length,2);
  assert.equal(p.payouts.reduce((sum,r)=>sum+r.amountUnits,0),5000000);
  assert.ok(p.payouts[0].amount>p.payouts[1].amount);
});
test('standard threshold 30000; VIP no threshold; 30/50/20', () => {
  const p=calculateCreatorRevenuePayouts({totalRevenueAmount:100,creators:[
    {creatorId:'1',standardViews:29999},{creatorId:'2',standardViews:30000},{creatorId:'3',vipViews:1}
  ]});
  assert.deepEqual(p.standard.payouts.map(x=>[x.creatorId,x.amount]),[['2',30]]);
  assert.deepEqual(p.vip.payouts.map(x=>[x.creatorId,x.amount]),[['3',50]]);
  assert.equal(p.platformRemainderAmount,20);
});
test('receipt gate never accepts estimated or future payment and fractions preserved', () => {
  const report={schemaVersion:2,status:'received',currency:'AZN',paymentReference:'ABC123',receivedAt:100,totalRevenueAmount:100};
  assert.ok(isReceivedReport(report,101));
  assert.equal(isReceivedReport({...report,status:'ready'},101),false);
  assert.equal(isReceivedReport({...report,receivedAt:102},101),false);
  assert.deepEqual(splitCredit(10,9000,2000),{balance:11,remainder:1000,released:1});
});
