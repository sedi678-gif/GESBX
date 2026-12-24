import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import { collection, query, where, getDocs, doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { ref, uploadBytes } from 'firebase/storage';

let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-gesbx-rules',
    storage: {
      rules: await readFile(new URL('../storage.rules', import.meta.url), 'utf8'),
    },
    firestore: {
      rules: await readFile(new URL('../firestore.rules', import.meta.url), 'utf8'),
    },
  });
});

after(async () => {
  await env?.cleanup();
});

test('profile owners can publish only their own app presence heartbeat', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'users/owner-1'), { id: 'owner-1', firebaseUid: 'owner-uid' });
    await setDoc(doc(db, 'players/owner-1'), { odId: 'owner-1', firebaseUid: 'owner-uid' });
    await setDoc(doc(db, 'users/other-1'), { id: 'other-1', firebaseUid: 'other-uid' });
    await setDoc(doc(db, 'players/other-1'), { odId: 'other-1', firebaseUid: 'other-uid' });
  });

  const db = env.authenticatedContext('owner-uid').firestore();
  await assertSucceeds(setDoc(doc(db, 'app_presence/owner-1'), {
    playerId: 'owner-1', firebaseUid: 'owner-uid', isOnline: true, updatedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(db, 'app_presence/other-1'), {
    playerId: 'other-1', firebaseUid: 'other-uid', isOnline: true, updatedAt: serverTimestamp(),
  }));
  await assertFails(setDoc(doc(db, 'app_presence/owner-1'), {
    playerId: 'owner-1', firebaseUid: 'owner-uid', isOnline: true, updatedAt: serverTimestamp(), forged: true,
  }));
  await assertFails(getDoc(doc(db, 'app_presence/owner-1')));
});

test('profile owners can save ordered Arena 1v1 defense sequences', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'users/arena-owner'), { id: 'arena-owner', firebaseUid: 'arena-owner-uid' });
    await setDoc(doc(db, 'players/arena-owner'), { odId: 'arena-owner', firebaseUid: 'arena-owner-uid' });
  });

  const db = env.authenticatedContext('arena-owner-uid').firestore();
  await assertSucceeds(updateDoc(doc(db, 'players/arena-owner'), {
    arenaDefenseLoadout: ['ogru', 'felaket', 'qutb', 'guzgu', 'duman'],
    arenaDefenseLoadoutUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(db, 'players/arena-owner'), {
    arenaDefenseLoadout: ['ogru', 'felaket', 'qutb', 'guzgu', 'usyan'],
    arenaDefenseLoadoutUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(updateDoc(doc(db, 'players/arena-owner'), {
    arenaDefenseLoadout: ['guzgu', 'qaya', 'casus', 'duman', 'ogru', 'felaket'],
    arenaDefenseLoadoutUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));
  await assertFails(updateDoc(doc(db, 'players/arena-owner'), {
    arenaDefenseLoadout: Array(12).fill('ogru'),
    arenaDefenseLoadoutUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }));
});

test('signed-in clients cannot create arena reward records or reward events', async () => {
  const db = env.authenticatedContext('player-1').firestore();
  await assertFails(setDoc(doc(db, 'arena_rewards/reward-1'), { rewardId: 'reward-1' }));

  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'arena_rewards/reward-1'), {
      rewardId: 'reward-1',
      recipientId: 'player-1',
      viewerIds: ['player-1'],
    });
  });
  await assertFails(setDoc(doc(db, 'arena_rewards/reward-1/reward_events/forged'), {
    type: 'REWARD_APPROVED',
    rewardId: 'reward-1',
  }));
});

test('profile owner can create a post with a numeric userAge field', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users/owner-1'), {
      id: 'owner-1',
      firebaseUid: 'owner-uid',
    });
  });

  const db = env.authenticatedContext('owner-uid').firestore();
  const post = (id, userAge) => ({
    userId: 'owner-1',
    userName: 'Owner',
    userHandle: '@owner',
    userAvatar: '',
    userGender: '',
    userRegion: '',
    userAge,
    title: 'Test post',
    mediaUrl: '',
    mediaPath: `posts/owner-1/${id}/${id}.jpg`,
    mediaStorage: 'r2',
    mediaType: 'image',
    moderationStatus: 'pending',
    likes: 0,
    views: 0,
    commentsCount: 0,
    giftCount: 0,
    createdAt: 100,
    expiresAt: 100 + 24 * 60 * 60 * 1000,
  });

  await assertSucceeds(setDoc(doc(db, 'posts/post-with-age'), post('post-with-age', 34)));
  for (const delta of [-1, 1]) {
    const id = 'invalid-lifetime-' + delta;
    const candidate = post(id, 34);
    await assertFails(setDoc(doc(db, 'posts/' + id), { ...candidate, expiresAt: candidate.expiresAt + delta }));
  }
  await assertFails(setDoc(doc(db, 'post_likes/post-with-age_owner-1'), {
    postId: 'post-with-age', userId: 'owner-1', ownerId: 'owner-1', createdAt: Date.now(),
  }));
  await assertFails(setDoc(doc(db, 'posts/post-with-invalid-age'), post('post-with-invalid-age', '34')));
  await assertSucceeds(setDoc(doc(db, 'posts/post-with-age/media/000'), {
    ownerId: 'owner-1',
    index: 0,
    chunkCount: 1,
    contentType: 'image/jpeg',
    byteLength: 16,
    data: 'ZmFrZS1pbWFnZS1ieXRlcw==',
  }));
  const atomicPostRef = doc(db, 'posts/post-with-atomic-media');
  const atomicBatch = writeBatch(db);
  atomicBatch.set(atomicPostRef, {
    ...post('post-with-atomic-media', 34),
    mediaUrl: 'https://gesbx.vercel.app/api/post-media?postId=post-with-atomic-media',
  });
  atomicBatch.set(doc(db, 'posts/post-with-atomic-media/media/000'), {
    ownerId: 'owner-1',
    index: 0,
    chunkCount: 1,
    contentType: 'image/jpeg',
    byteLength: 16,
    data: 'ZmFrZS1pbWFnZS1ieXRlcw==',
  });
  await assertSucceeds(atomicBatch.commit());
  const strangerDb = env.authenticatedContext('stranger-uid').firestore();
  await assertFails(setDoc(doc(strangerDb, 'posts/post-with-age/media/001'), {
    ownerId: 'owner-1',
    index: 1,
    chunkCount: 2,
    contentType: 'image/jpeg',
    byteLength: 16,
    data: 'ZmFrZS1pbWFnZS1ieXRlcw==',
  }));
});

test('signed-in clients cannot create weekly settlement receipts or events', async () => {
  const db = env.authenticatedContext('player-1').firestore();
  await assertFails(setDoc(doc(db, 'arena_reward_settlements/2026-10-12_AZ'), {
    settlementId: '2026-10-12_AZ',
    periodId: '2026-10-12',
    status: 'completed',
  }));

  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'arena_reward_settlements/2026-10-12_AZ'), {
      settlementId: '2026-10-12_AZ',
    });
  });
  await assertFails(setDoc(doc(db, 'arena_reward_settlements/2026-10-12_AZ/reward_events/forged'), {
    type: 'REWARD_ALLOCATION_COMPLETED',
    rewardId: '2026-10-12_AZ',
  }));
});

test('clients cannot create or rewrite alliance membership documents', async () => {
  const db = env.authenticatedContext('player-1').firestore();
  await assertFails(setDoc(doc(db, 'alliances/forged'), {
    name: 'Forged', leaderId: 'player-1', members: ['player-1'], score: 50,
  }));

  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'alliances/real'), {
      name: 'Real', leaderId: 'owner', members: ['owner'], score: 50,
    });
  });
  await assertFails(updateDoc(doc(db, 'alliances/real'), {
    leaderId: 'player-1', members: ['player-1'],
  }));
});

test('only alliance leader or promoted assistant can create a map battle', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'alliances/attacker'), {
      leaderId: '1', members: ['1', '2', '3'], assistantLeaderIds: ['2'],
    });
    await setDoc(doc(db, 'alliances/defender'), { leaderId: '4', members: ['4'] });
    for (const id of ['1', '2', '3']) {
      await setDoc(doc(db, `players/${id}`), { allianceId: 'attacker' });
    }
  });

  const createBattle = (uid, playerId) => setDoc(
    doc(env.authenticatedContext(uid).firestore(), `battles/test-${playerId}`),
    {
      createdBy: playerId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      status: 'joining',
      eventSeq: 1,
      participantIds: [playerId],
      schemaVersion: 1,
      kind: 'alliance_map',
      attackerAllianceId: 'attacker',
      defenderAllianceId: 'defender',
      attackerAllianceName: 'A',
      defenderAllianceName: 'B',
      attackerPlayerIds: [playerId],
      defenderPlayerIds: [],
      attackerUids: [uid],
      defenderUids: [],
      joinDurationMs: 15000,
      attackerScore: 0,
      defenderScore: 0,
      scoreVersion: 0,
      lastScoreRequestId: null,
    },
  );

  await assertSucceeds(createBattle('leader-uid', '1'));
  await assertSucceeds(createBattle('assistant-uid', '2'));
  await assertFails(createBattle('member-uid', '3'));
});

test('map battles require an authenticated participant to activate and both sides to be seated', async () => {
  const seedBattle = async (id, {
    attackers = ['attacker'],
    defenders = ['defender'],
    status = 'locked',
  } = {}) => {
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), `battles/${id}`), {
        createdBy: 'attacker',
        createdAt: new Date(Date.now() - 60_000),
        updatedAt: new Date(Date.now() - 60_000),
        status,
        eventSeq: 1,
        participantIds: [...attackers, ...defenders],
        schemaVersion: 1,
        kind: 'alliance_map',
        attackerAllianceId: 'attacker-alliance',
        defenderAllianceId: 'defender-alliance',
        attackerPlayerIds: attackers,
        defenderPlayerIds: defenders,
        attackerUids: attackers.map((id) => `${id}-uid`),
        defenderUids: defenders.map((id) => `${id}-uid`),
        joinDurationMs: 15000,
        attackerScore: 0,
        defenderScore: 0,
        scoreVersion: 0,
        lastScoreRequestId: null,
      });
    });
  };
  const activate = (id, uid, turnPlayerId = 'attacker') => updateDoc(
    doc(env.authenticatedContext(uid).firestore(), `battles/${id}`),
    {
      eventSeq: 2,
      updatedAt: serverTimestamp(),
      status: 'active',
      turn: 1,
      turnSide: 'attacker',
      turnPlayerId,
      stateVersion: 1,
      turnStartAt: serverTimestamp(),
      turnDurationMs: 15000,
    },
  );

  await seedBattle('battle-ready');
  await assertSucceeds(activate('battle-ready', 'attacker-uid'));

  await seedBattle('battle-early', { status: 'joining' });
  await assertFails(activate('battle-early', 'attacker-uid'));

  const five = Array.from({ length: 5 }, (_, index) => `p${index + 1}`);
  const four = five.slice(0, 4);
  await seedBattle('battle-5v5', { attackers: five, defenders: five.map((id) => `d-${id}`) });
  await assertSucceeds(activate('battle-5v5', 'p1-uid', 'p1'));
  await seedBattle('battle-4v5', { attackers: four, defenders: five.map((id) => `d-${id}`) });
  await assertSucceeds(activate('battle-4v5', 'p1-uid', 'p1'));

  await seedBattle('battle-outsider');
  await assertFails(activate('battle-outsider', 'outsider-uid'));

  await seedBattle('battle-no-defender', { defenders: [] });
  await assertFails(activate('battle-no-defender', 'attacker-uid'));
});

test('active map battles reject participant-list changes', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'battles/active-join'), {
      createdBy: 'attacker',
      createdAt: new Date(Date.now() - 60_000),
      updatedAt: new Date(Date.now() - 60_000),
      status: 'active',
      eventSeq: 4,
      participantIds: ['attacker', 'defender'],
      schemaVersion: 1,
      kind: 'alliance_map',
      attackerAllianceId: 'attacker-alliance',
      defenderAllianceId: 'defender-alliance',
      attackerPlayerIds: ['attacker'],
      defenderPlayerIds: ['defender'],
      attackerUids: ['attacker-uid'],
      defenderUids: ['defender-uid'],
      joinDurationMs: 15000,
      attackerScore: 0,
      defenderScore: 0,
      scoreVersion: 0,
    });
  });
  const db = env.authenticatedContext('attacker-uid').firestore();
  await assertFails(updateDoc(doc(db, 'battles/active-join'), {
    eventSeq: 5,
    updatedAt: serverTimestamp(),
    participantIds: ['attacker', 'defender', 'late-joiner'],
    attackerPlayerIds: ['attacker'],
    defenderPlayerIds: ['defender', 'late-joiner'],
    attackerUids: ['attacker-uid'],
    defenderUids: ['defender-uid', 'late-joiner-uid'],
  }));
});

test('authenticated clients can read alliance attacks but cannot write them directly', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'alliance_attacks/attack-1'), {
      attackerAllianceId: 'alliance-1', defenderAllianceId: 'alliance-2', status: 'active',
    });
  });
  const db = env.authenticatedContext('player-1').firestore();
  await assertSucceeds(getDoc(doc(db, 'alliance_attacks/attack-1')));
  await assertFails(setDoc(doc(db, 'alliance_attacks/forged'), {
    attackerAllianceId: 'alliance-1', defenderAllianceId: 'alliance-2', damage: 999999,
  }));
  await assertFails(updateDoc(doc(db, 'alliance_attacks/attack-1'), { damage: 0 }));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'alliance_attacks/attack-1')));
});

test('anonymous clients cannot read player records', async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, 'players/player-1')));
});

test('legacy Zego config with possible credentials is not readable; public config is', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'app_config/zego'), { appId: 1347665418, serverSecret: 'must-not-be-public' });
    await setDoc(doc(db, 'app_config/zego_public'), { appId: 1347665418 });
  });
  const db = env.authenticatedContext('player-1').firestore();
  await assertFails(getDoc(doc(db, 'app_config/zego')));
  await assertSucceeds(getDoc(doc(db, 'app_config/zego_public')));
});

test('alliance chat is readable only while the Firebase UID is an alliance member', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'users/player-1'), { firebaseUid: 'member-uid', id: 'player-1' });
    await setDoc(doc(db, 'players/player-1'), { firebaseUid: 'member-uid', allianceId: 'alliance-1' });
    await setDoc(doc(db, 'alliances/alliance-1'), { leaderId: 'player-1', members: ['player-1'] });
    await setDoc(doc(db, 'alliance_members/alliance-1/members/member-uid'), { playerId: 'player-1' });
    await setDoc(doc(db, 'alliance_chat/message-1'), {
      allianceId: 'alliance-1', userId: 'player-1', text: 'test',
    });
  });

  const memberDb = env.authenticatedContext('member-uid').firestore();
  const nonMemberDb = env.authenticatedContext('other-uid').firestore();
  await assertSucceeds(getDoc(doc(memberDb, 'alliance_chat/message-1')));
  await assertFails(getDoc(doc(nonMemberDb, 'alliance_chat/message-1')));
  await assertFails(getDoc(doc(memberDb, 'alliance_members/alliance-1/members/member-uid')));
});

test('private player records stay private while public roster projection remains readable', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'players/player-2'), {
      firebaseUid: 'owner-uid', manat: 9876, battleCards: { zombi: 99 }, allianceId: 'alliance-2',
    });
    await setDoc(doc(db, 'public_players/player-2'), {
      playerId: 'player-2', displayName: 'Public name', allianceId: 'alliance-2', score: 10,
    });
  });
  const client = env.authenticatedContext('other-uid').firestore();
  await assertFails(getDoc(doc(client, 'players/player-2')));
  await assertSucceeds(getDoc(doc(client, 'public_players/player-2')));
});

test('only the public Zego config is readable and reward event records remain moderator-only', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'app_config/private_config'), { secret: 'private' });
    await setDoc(doc(db, 'arena_reward_settlements/settlement-1/reward_events/event-1'), { userId: 'player-1' });
  });
  const client = env.authenticatedContext('client-uid').firestore();
  await assertFails(getDoc(doc(client, 'app_config/private_config')));
  await assertFails(getDoc(doc(client, 'arena_reward_settlements/settlement-1/reward_events/event-1')));
});

test('clients cannot change server-maintained social counters', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'users/user-1'), {
      id: 'user-1', firebaseUid: 'user-uid', likesReceived: 2, viewsReceived: 4,
    });
  });
  const client = env.authenticatedContext('user-uid').firestore();
  await assertFails(updateDoc(doc(client, 'users/user-1'), { likesReceived: 900 }));
  await assertFails(updateDoc(doc(client, 'users/user-1'), { viewsReceived: 5 }));
});

test('private message writes reject extra or oversized client-controlled fields', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'users/user-1'), { id: 'user-1', firebaseUid: 'sender-uid' });
    await setDoc(doc(db, 'users/user-2'), { id: 'user-2', firebaseUid: 'recipient-uid' });
    await setDoc(doc(db, 'private_chats/chat-1'), { chatId: 'chat-1', participants: ['user-1', 'user-2'] });
  });
  const sender = env.authenticatedContext('sender-uid').firestore();
  await assertSucceeds(setDoc(doc(sender, 'private_messages/message-valid'), {
    id: 'message-valid', chatId: 'chat-1', senderId: 'user-1', recipientId: 'user-2',
    type: 'text', text: 'Salam', createdAt: Date.now(),
  }));
  await assertFails(setDoc(doc(sender, 'private_messages/message-extra'), {
    id: 'message-extra', chatId: 'chat-1', senderId: 'user-1', recipientId: 'user-2',
    type: 'text', text: 'Salam', createdAt: Date.now(), isAdmin: true,
  }));
  await assertFails(setDoc(doc(sender, 'private_messages/message-long'), {
    id: 'message-long', chatId: 'chat-1', senderId: 'user-1', recipientId: 'user-2',
    type: 'text', text: 'x'.repeat(2001), createdAt: Date.now(),
  }));
});

test('chat participants can upload chat media once but cannot overwrite an existing file', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'users/user-1'), { id: 'user-1', firebaseUid: 'user-uid' });
    await setDoc(doc(db, 'private_chats/chat-1'), { participants: ['user-1', 'user-2'], participantUids: ['user-uid', 'other-uid'] });
  });
  const storage = env.authenticatedContext('user-uid').storage();
  const file = ref(storage, 'chat_media/chat-1/image.png');
  await assertSucceeds(uploadBytes(file, new Uint8Array([1, 2, 3]), { contentType: 'image/png' }));
  await assertFails(uploadBytes(file, new Uint8Array([4, 5, 6]), { contentType: 'image/png' }));
});

test('arena invitations are readable only by inviter and target and cannot be client-written', async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'solo_arena_invites/invite-1'), {
      inviterUid: 'inviter-uid', targetUid: 'target-uid',
      inviterPlayerId: '101', targetPlayerId: '202', status: 'pending',
    });
    await setDoc(doc(db, 'solo_arena_incoming/target-uid'), {
      targetUid: 'target-uid', inviteId: 'invite-1', status: 'pending',
    });
  });

  const inviter = env.authenticatedContext('inviter-uid').firestore();
  const target = env.authenticatedContext('target-uid').firestore();
  const unrelated = env.authenticatedContext('unrelated-uid').firestore();
  await assertSucceeds(getDoc(doc(inviter, 'solo_arena_invites/invite-1')));
  await assertSucceeds(getDoc(doc(target, 'solo_arena_invites/invite-1')));
  await assertFails(getDoc(doc(unrelated, 'solo_arena_invites/invite-1')));
  await assertSucceeds(getDoc(doc(target, 'solo_arena_incoming/target-uid')));
  await assertFails(getDoc(doc(unrelated, 'solo_arena_incoming/target-uid')));
  await assertFails(updateDoc(doc(target, 'solo_arena_incoming/target-uid'), { status: 'accepted' }));
  await assertFails(setDoc(doc(target, 'solo_arena_invites/fake-invite'), { status: 'accepted' }));
});

test('alliance applications are private and only server can grant membership', async () => {
  const path = 'alliance_membership_requests/club_333';
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db,'users/333'),{firebaseUid:'applicant'});
    await setDoc(doc(db,'alliances/club'),{leaderId:'111',members:['111','222']});
    await setDoc(doc(db,'alliance_members/club/members/manager'),{playerId:'111'});
    await setDoc(doc(db,path),{allianceId:'club',playerId:'333',createdBy:'333',status:'pending'});
  });
  for(const uid of ['applicant','manager']){
    const db = env.authenticatedContext(uid).firestore();
    for (const field of uid === 'manager' ? ['allianceId'] : ['playerId', 'createdBy']) {
      await assertSucceeds(getDocs(query(collection(db, 'alliance_membership_requests'),
        where(field, '==', uid === 'manager' ? 'club' : '333'), where('status', '==', 'pending'))));
    }
    await assertSucceeds(getDoc(doc(db,path)));
    await assertFails(updateDoc(doc(db,path),{status:'accepted'}));
    await assertFails(updateDoc(doc(db,'alliances/club'),{members:['111','222','333']}));
  }
  await assertFails(getDoc(doc(env.authenticatedContext('outsider').firestore(),path)));
});

test('device locks and new profiles can only be created by the backend', async () => {
  const db = env.authenticatedContext('phone-user').firestore();
  await assertFails(setDoc(doc(db,'users/77889'), {id:'77889', firebaseUid:'phone-user', role:'user'}));
  await assertFails(setDoc(doc(db,'account_device_locks/android_test'), {uid:'phone-user'}));
  await assertFails(getDoc(doc(db,'account_device_locks/android_test')));
});
