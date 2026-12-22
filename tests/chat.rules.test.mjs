import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { assertFails as deny, assertSucceeds as allow, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  collection, deleteDoc, doc, getDocsFromServer, limit, orderBy, query, getDocFromServer,
  runTransaction, serverTimestamp, setDoc, setLogLevel, Timestamp, updateDoc, Bytes,
} from 'firebase/firestore';

test('private driver chat security and duty gates', async (t) => {
  setLogLevel('silent');
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8787').split(':');
  const env = await initializeTestEnvironment({
    projectId: 'demo-cd-private-chat',
    firestore: {
      host, port: Number(port),
      rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'),
    },
  });
  t.after(() => env.cleanup());
  await env.clearFirestore();
  const db = (id, verified = true) => env.authenticatedContext(id, {
    email: id + '@example.test',
    email_verified: verified,
  }).firestore();
  const admin = db('ops'), impostor = db('impostor'), alice = db('alice'), bob = db('bob');
  const unverified = db('alice', false), pending = db('pending'), legacy = db('legacy');
  const profile = (uid, extra) => ({
    username: uid, profileComplete: true, status: 'approved', reviewedAt: serverTimestamp(), ...extra,
  });
  const adminWrite = (fn) => env.withSecurityRulesDisabled((ctx) => fn(ctx.firestore()));
  await adminWrite(async (store) => {
    const set = (path, data) => setDoc(doc(store, path), data);
    await Promise.all([
      set('admins/ops', {}),
      set('drivers/alice', profile('alice')),
      set('drivers/bob', profile('bob')),
      set('drivers/pending', profile('pending', { status: 'pending' })),
      set('drivers/legacy', { username: 'legacy', profileComplete: true, status: 'approved' }),
      set('availability/alice', { updatedAt: serverTimestamp() }),
    ]);
  });
  const txSend = (store, to, senderUid, role, rest) => {
    const ref = doc(collection(store, 'driverChats', to, 'messages'));
    return runTransaction(store, async (tx) => {
      tx.set(ref, {senderUid,role,text:'Hi',createdAt:serverTimestamp(),...rest});
      tx.set(doc(store,'chatInbox',to), {messageId:ref.id,senderRole:role,updatedAt:serverTimestamp()});
    }).then(() => ref.id);
  };
  const path = (store, uid, id) => doc(store, 'driverChats', uid, 'messages', id);
  const transcript = (store, uid) => getDocsFromServer(
    query(collection(store, 'driverChats', uid, 'messages'), orderBy('createdAt', 'desc'), limit(50)),
  );
  const sent = await allow(txSend(admin, 'alice', 'ops', 'admin'));
  const aliceSent = await allow(txSend(alice, 'alice', 'alice', 'driver'));
  const inbox = (store, uid) => doc(store,'chatInbox',uid);
  assert.equal((await allow(getDocFromServer(inbox(alice,'alice')))).data().messageId, aliceSent);
  await allow(getDocsFromServer(collection(admin,'chatInbox')));
  await deny(getDocFromServer(inbox(bob,'alice')));
  await deny(getDocsFromServer(collection(alice,'chatInbox')));
  await deny(setDoc(inbox(alice,'alice'),{messageId:aliceSent,senderRole:'driver',updatedAt:serverTimestamp()}));
  await deny(setDoc(path(alice,'alice','no-inbox'), {
    senderUid:'alice',role:'driver',text:'Missing atomic marker',createdAt:serverTimestamp(),
  }));
  await deny(runTransaction(alice, async (tx)=>{
    tx.set(path(alice,'alice','wrong-marker'),{
      senderUid:'alice',role:'driver',text:'Mismatched marker',createdAt:serverTimestamp(),
    });
    tx.set(inbox(alice,'alice'),{messageId:'wrong-marker',senderRole:'admin',updatedAt:serverTimestamp()});
  }));
  assert.equal((await allow(transcript(alice, 'alice'))).size, 2);
  await deny(transcript(bob, 'alice'));
  await deny(transcript(impostor, 'alice'));
  await deny(transcript(unverified, 'alice'));
  await deny(txSend(bob, 'alice', 'bob', 'driver'));
  await deny(txSend(alice, 'alice', 'alice', 'admin'));
  await deny(txSend(alice, 'alice', 'ops', 'driver'));
  await deny(txSend(impostor, 'alice', 'impostor', 'admin'));
  await deny(txSend(admin, 'alice', 'ops', 'admin', { text: ' ' }));
  await deny(txSend(admin, 'alice', 'ops', 'admin', { text: 'x'.repeat(1001) }));
  await deny(txSend(admin, 'alice', 'ops', 'admin', { recipients: ['alice', 'bob'] }));
  await deny(txSend(admin, 'alice', 'ops', 'admin', { createdAt: Timestamp.fromMillis(1) }));
  await deny(txSend(pending, 'pending', 'pending', 'driver'));
  await deny(txSend(legacy, 'legacy', 'legacy', 'driver'));
  await deny(txSend(admin, 'bob', 'ops', 'admin'));
  const media=(store,uid,id)=>doc(store,'driverChats',uid,'media',id);
  const sendMedia=(store,to,senderUid,role,kind,mime,length,omit=false)=>{
    const ref=doc(collection(store,'driverChats',to,'messages'));
    return runTransaction(store,async tx=>{
      tx.set(ref,{senderUid,role,kind,text:kind==='photo'?'Photo':'Voice note',createdAt:serverTimestamp()});
      tx.set(inbox(store,to),{messageId:ref.id,senderRole:role,updatedAt:serverTimestamp()});
      if(!omit)tx.set(media(store,to,ref.id),{kind,mime,bytes:Bytes.fromUint8Array(new Uint8Array(length)),senderUid,createdAt:serverTimestamp()});
    }).then(()=>ref.id);
  };
  const ph=await allow(sendMedia(alice,'alice','alice','driver','photo','image/jpeg',123));
  await allow(getDocFromServer(media(admin,'alice',ph)));
  await allow(getDocFromServer(media(alice,'alice',ph)));
  await deny(getDocFromServer(media(bob,'alice',ph)));
  await deny(getDocsFromServer(collection(alice,'driverChats','alice','media')));
  await deny(sendMedia(alice,'alice','alice','driver','photo','image/jpeg',256001));
  await deny(sendMedia(alice,'alice','alice','driver','photo','image/png',100));
  await deny(sendMedia(alice,'alice','alice','driver','voice','audio/mp4',100,true));
  await allow(sendMedia(admin,'alice','ops','admin','voice','audio/mp4',123));
  await deny(updateDoc(media(alice,'alice',ph),{mime:'audio/mp4'}));
  await deny(deleteDoc(media(admin,'alice',ph)));
  await deny(updateDoc(path(admin, 'alice', sent), { text: 'edit' }));
  await deny(deleteDoc(path(admin, 'alice', sent)));
  await adminWrite((store) => setDoc(doc(store, 'availability/alice'), {
    updatedAt: Timestamp.fromMillis(Date.now() - 6 * 60_000),
  }));
  await deny(txSend(admin, 'alice', 'ops', 'admin'));
  await allow(txSend(alice, 'alice', 'alice', 'driver'));
  await allow(transcript(admin, 'alice'));
  await adminWrite((store) => updateDoc(doc(store, 'drivers/alice'), { status: 'blocked' }));
  await deny(transcript(alice, 'alice'));
  await deny(txSend(alice, 'alice', 'alice', 'driver'));
  await deny(txSend(admin, 'alice', 'ops', 'admin'));
});
