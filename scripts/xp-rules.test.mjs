import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDoc } from 'firebase/firestore';
test('XP projections and lifetime/referral aggregates are server-owned', async () => {
  const env=await initializeTestEnvironment({projectId:'demo-gesbx-rules',firestore:{rules:await readFile(new URL('../firestore.rules',import.meta.url),'utf8')}});
  try {
    await env.withSecurityRulesDisabled(async ctx => {
      const db=ctx.firestore();
      await setDoc(doc(db,'users/123'),{id:'123',firebaseUid:'owner'});
      await setDoc(doc(db,'players/123'),{odId:'123',firebaseUid:'owner',xp:100,lifetimeXpEarned:100});
      await setDoc(doc(db,'xp_leaderboard_daily/2026-12-23/entries/123'),{score:100,earnedXp:100});
      await setDoc(doc(db,'xp_ledger/entry'),{authUid:'owner',playerId:'123',amount:100});
    });
    const db=env.authenticatedContext('owner').firestore(), player=doc(db,'players/123');
    await assertSucceeds(getDoc(player));
    await assertSucceeds(updateDoc(player,{displayName:'Amin'}));
    for (const patch of [{xp:900},{lifetimeXpEarned:8000},{lifetimeXpSpent:0},{lifetimeBattleLostXp:0},{lifetimeXpSources:{cards:{earned:900}}},{xpStatsVersion:1},{xpLifetimeVersion:1},{hasAppliedReferral:true}]) {
      await assertFails(updateDoc(player,patch));
    }
    await assertFails(updateDoc(doc(db,'xp_leaderboard_daily/2026-12-23/entries/123'),{score:999}));
    await assertFails(updateDoc(doc(db,'xp_ledger/entry'),{amount:999}));
    await assertFails(getDoc(doc(env.authenticatedContext('other').firestore(),'xp_ledger/entry')));
  } finally { await env.cleanup(); }
});
