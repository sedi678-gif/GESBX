import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc } from 'firebase/firestore';

test('settings and message privacy rules enforce ownership and audience', async () => {
  const env = await initializeTestEnvironment({ projectId: 'demo-gesbx-rules', firestore: { rules: readFileSync('firestore.rules','utf8') } });
  try {
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await setDoc(doc(db,'users/1'), {id:'1', firebaseUid:'sender'});
      await setDoc(doc(db,'users/2'), {id:'2', firebaseUid:'recipient'});
      await setDoc(doc(db,'private_chats/chat'),{chatId:'chat',participants:['1','2']});
      await setDoc(doc(db,'user_message_reads/2/chats/chat'),{throughCreatedAt:1});
    });
    const sender = env.authenticatedContext('sender').firestore();
    const recipient = env.authenticatedContext('recipient').firestore();
    await assertSucceeds(setDoc(doc(recipient,'user_settings/2'), {userId:'2',updatedAt:1,privacy:{allowMessagesFrom:'none'}}));
    await assertFails(setDoc(doc(sender,'user_settings/2'), {userId:'2',updatedAt:1,privacy:{allowMessagesFrom:'everyone'}}));
    await assertFails(setDoc(doc(recipient,'user_settings/2'), {userId:'2',updatedAt:1,privacy:{allowMessagesFrom:'bad'}}));
    const message = {id:'m',chatId:'chat',senderId:'1',recipientId:'2',type:'text',text:'Salam',createdAt:2};
    await assertFails(setDoc(doc(sender,'private_messages/m'), message));
    await assertSucceeds(setDoc(doc(recipient,'user_settings/2'), {userId:'2',updatedAt:2,privacy:{allowMessagesFrom:'everyone'}}));
    await assertSucceeds(setDoc(doc(sender,'private_messages/m'), message));
    await assertSucceeds(getDoc(doc(recipient,'user_message_reads/2/chats/chat')));
    await assertFails(getDoc(doc(sender,'user_message_reads/2/chats/chat')));
  } finally { await env.cleanup(); }
});
