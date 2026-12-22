import {auditPatch,auditUpdate} from './driver-admin-audit-fixture.mjs';
import { recordPayment } from '../admin/payment-audit.js';
import { saveNumbered } from '../numbered.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertFails as deny,
  assertSucceeds as allow,
} from '@firebase/rules-unit-testing';
import {
  doc,
  deleteField,
  Bytes,
  writeBatch,
  runTransaction,
  getDocFromServer,
  collection,
  query,
  where,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  serverTimestamp,
  setLogLevel,
} from 'firebase/firestore';

test('access matrix against isolated Firestore emulator', async (t) => {
  setLogLevel('silent');
  const env = await initializeTestEnvironment({
    projectId: 'demo-cd',
    firestore: {
      host: '127.0.0.1',
      port: 8787,
      rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'),
    },
  });
  t.after(() => env.cleanup());
  await env.clearFirestore();
  const login = (uid, verified = true) =>
    env.authenticatedContext(uid, { email_verified: verified, email: uid + '@example.org' }).firestore();
  const alice = login('alice'),
    bob = login('bob'),
    admin = login('admin'),
    unverified = login('alice', false),
    anon = env.unauthenticatedContext().firestore();
  const profile = {
    username: 'alice',
    email: 'alice@example.org',
    createdAt: serverTimestamp(),
    status: 'pending',
  };
  const calc = {
    uid: 'alice',
    amounts: [73000, 30000],
    status: 'pending',
    createdAt: serverTimestamp(),
  };
  const fix = { latitude: 10, longitude: 76, accuracy: 8, updatedAt: serverTimestamp() };
  const driver = (db) => doc(db, 'drivers/alice'),
    location = (db) => doc(db, 'locations/alice'),
    record = (db) => doc(db, 'calculations/cd-1');
  const counter = (db) => doc(db, 'counters/calculations');
  const submit = (db, number, patch = {}, id = 'cd-' + number) => {
    const batch = writeBatch(db);
    batch.set(counter(db), { number });
    batch.set(doc(db, 'calculations', id), { ...calc, number, ...patch });
    return batch.commit();
  };
  await env.withSecurityRulesDisabled(async (ctx) =>
    setDoc(doc(ctx.firestore(), 'admins/admin'), { role: 'admin' }),
  );
  const reserve = (db, uid, name, patch = {}) => {
    const batch = writeBatch(db);
    batch.set(doc(db, 'drivers', uid), {
      ...profile,
      username: name,
      email: uid + '@example.org',
      ...patch,
    });
    batch.set(doc(db, 'usernames', name), { uid });
    return batch.commit();
  };
  const identity = (db) => doc(db, 'drivers/alice/private/identity');
  const jpeg = Bytes.fromUint8Array(new Uint8Array(2048));
  const finish = (privatePatch = {}, fields = {}) => {
    const batch = writeBatch(alice);
    batch.set(identity(alice), {
      front: jpeg,
      back: jpeg,
      portrait: jpeg,
      address: '12 Coast Road',
      submittedAt: serverTimestamp(),
      ...privatePatch,
    });
    batch.update(driver(alice), {
      name: 'Alice',
      phone: '9876543210',
      profileComplete: true,
      ...fields,
    });
    return batch.commit();
  };
  await t.test('profile fields and roles', async () => {
    await deny(setDoc(doc(alice, 'admins/alice'), { role: 'admin' }));
    await deny(setDoc(doc(admin, 'admins/alice'), { role: 'admin' }));
    await deny(setDoc(driver(anon), profile));
    for (const patch of [
      { name: '  ' },
      { phone: '123' },
      { status: 'approved' },
      { email: 'bob@example.org' },
      { admin: true },
      { createdAt: 0 },
    ])
      await deny(reserve(alice, 'alice', 'alice', patch));
    await deny(reserve(unverified, 'alice', 'alice'));
    await deny(reserve(alice, 'alice', 'Alice'));
    await deny(setDoc(driver(alice), profile));
    await allow(reserve(alice, 'alice', 'alice'));
    await deny(reserve(bob, 'bob', 'alice'));
    await deny(setDoc(doc(alice, 'usernames/another'), { uid: 'alice' }));
    await deny(getDoc(doc(anon, 'usernames/_schema')));
    await allow(getDoc(doc(alice, 'usernames/_schema')));
    await deny(getDoc(doc(anon, 'usernames/alice')));
    await deny(getDoc(doc(bob, 'usernames/alice')));
    await deny(updateDoc(driver(alice), { username: 'hijack' }));
    await deny(getDoc(driver(bob)));
    await deny(getDocs(collection(alice, 'drivers')));
    await allow(getDocs(collection(admin, 'drivers')));
    await deny(getDoc(doc(admin, 'private/test')));
  });
  await t.test('profile gating, admin exceptions and private documents', async () => {
    await deny(submit(alice, 1));
    await deny(setDoc(location(alice), fix));
    await deny(updateDoc(driver(alice), { waived: true }));
    await deny(updateDoc(driver(alice), { profileComplete: true }));
    await deny(updateDoc(driver(admin), { waived: true }));
    await deny(updateDoc(driver(admin), { status:'approved', reviewedAt:serverTimestamp() }));
    await deny(setDoc(location(alice), fix));
    await deny(finish({ address: ' ' }));
    await deny(finish({ portrait: 'bad' }));
    await deny(finish({ front: Bytes.fromUint8Array(new Uint8Array(286721)) }));
    await deny(finish({ back: null }));
    await deny(finish({}, { phone: '123' }));
    await deny(finish({}, { status: 'blocked' }));
    await allow(finish());
    await deny(submit(alice, 1));
    await deny(updateDoc(driver(alice), { status:'approved', reviewedAt:serverTimestamp() }));
    await allow(auditUpdate(admin,'alice','admin','approved',{status:'approved',reviewedAt:serverTimestamp()}));
    await allow(updateDoc(driver(alice), { name:'Alice Updated', phone:'9876543211', editCount:1,editWindowAt:serverTimestamp() }));
    await deny(updateDoc(driver(alice), { reviewedAt:serverTimestamp() }));
    await allow(getDoc(identity(alice)));
    await allow(getDoc(identity(admin)));
    await deny(getDoc(identity(bob)));
    await deny(getDoc(identity(anon)));
    await deny(getDoc(identity(unverified)));
    await deny(updateDoc(identity(alice), { address: 'Other address' }));
  });
  await t.test('calculation validation and isolation', async () => {
    await deny(submit(unverified, 1));
    await deny(submit(anon, 1));
    await deny(setDoc(record(bob), { ...calc, uid: 'bob' }));
    for (const patch of [
      { uid: 'bob' },
      { amounts: [] },
      { amounts: [5000, 4999] },
      { amounts: [5000.5] },
      { amounts: [100000000001] },
      { amounts: Array(21).fill(5000) },
      { amounts: [...Array(19).fill(5000), 0] },
      { status: 'paid' },
      { total: 1 },
      { createdAt: 0 },
    ])
      await deny(submit(alice, 1, patch));
    await deny(setDoc(record(alice), { ...calc, number: 1 }));
    await deny(setDoc(counter(alice), { number: 1 }));
    await deny(submit(alice, 2));
    await deny(submit(alice, 1, {}, 'other'));
    await deny(submit(alice, 1, { number: 42 }));
    await allow(getDoc(counter(alice)));
    await allow(submit(alice, 1));
    await deny(submit(alice, 1));
    await deny(submit(alice, 3));
    await deny(deleteDoc(counter(alice)));
    await allow(submit(alice, 2, { amounts: Array(20).fill(5000) }));
    await deny(getDocs(collection(alice, 'calculations')));
    await allow(getDocs(query(collection(alice, 'calculations'), where('uid', '==', 'alice'))));
    await deny(getDoc(record(bob)));
    await deny(updateDoc(record(alice), { status: 'paid' }));
    await deny(updateDoc(record(admin), { amounts: [5000] }));
    await deny(updateDoc(record(admin), { status: 'paid', paidAt: 0 }));
    await deny(updateDoc(record(admin), { status: 'paid', paidAt: serverTimestamp() }));
    const paySdk={collection,doc,runTransaction,serverTimestamp,deleteField};
    const row={...calc,id:'cd-1',number:1};
    await allow(recordPayment(admin,paySdk,row,'admin',''));
    const paid=(await getDoc(record(admin))).data();
    const event=doc(admin,'paymentAudit',paid.lastPaymentEvent);
    assert.equal((await getDoc(event)).data().amountPaise,12090);
    await deny(getDoc(doc(alice,'paymentAudit',paid.lastPaymentEvent)));await deny(updateDoc(event,{note:'tampered'}));await deny(deleteDoc(event));
    await deny(updateDoc(record(admin), { status: 'pending' }));
    await deny(updateDoc(record(admin), { status: 'pending', paidAt: deleteField() }));
    await allow(recordPayment(admin,paySdk,{...row,status:'paid'},'admin','Corrected duplicate'));
    assert.equal((await getDocs(collection(admin,'paymentAudit'))).size,2);
    await deny(deleteDoc(record(admin)));
  });
  await t.test('locations and blocks', async () => {
    await deny(setDoc(location(unverified), fix));
    await deny(setDoc(location(bob), fix));
    for (const patch of [
      { latitude: -91 },
      { longitude: 181 },
      { accuracy: -1 },
      { accuracy: '8' },
      { updatedAt: 0 },
      { other: 1 },
    ])
      await deny(setDoc(location(alice), { ...fix, ...patch }));
    await deny(setDoc(location(alice),fix));
    const withDuty=writeBatch(alice);
    withDuty.set(doc(alice,'availability/alice'),{updatedAt:serverTimestamp()});
    withDuty.set(location(alice),fix);
    await allow(withDuty.commit());
    await allow(getDoc(location(alice)));
    await deny(getDoc(location(bob)));
    await deny(getDocs(collection(alice, 'locations')));
    await allow(getDocs(collection(admin, 'locations')));
    await deny(updateDoc(driver(admin), { status:'blocked' }));
    const block = writeBatch(admin);
    block.update(driver(admin),auditPatch(admin,block,'alice','admin','blocked',{status:'blocked'}));
    block.delete(location(admin));
    block.delete(doc(admin,'availability/alice'));
    await allow(block.commit());
    await deny(updateDoc(driver(alice), { status: 'active' }));
    await deny(deleteDoc(driver(alice)));
    await deny(submit(alice, 3));
    await deny(setDoc(location(alice), fix));
    await allow(deleteDoc(location(alice)));
    await allow(auditUpdate(admin,'alice','admin','unblocked',{status:'approved'}));
  });
  await t.test('existing profiles', async () => {
    await env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), 'drivers/bob'), {
        name: 'Bob',
        phone: '1234567890',
        email: 'bob@example.org',
        status: 'pending',
      }),
    );
    const adopt = writeBatch(bob);
    adopt.update(doc(bob, 'drivers/bob'), { username: 'bob',editCount:1,editWindowAt:serverTimestamp() });
    adopt.set(doc(bob, 'usernames/bob'), { uid: 'bob' });
    await allow(adopt.commit());
    await deny(setDoc(doc(bob, 'locations/bob'), fix));
    for (const status of ['pending','active','approved']) {
      await env.withSecurityRulesDisabled(ctx => updateDoc(driver(ctx.firestore()), {status,reviewedAt:deleteField()}));
      await deny(submit(alice,3));
    }
  });
  await t.test('concurrent submissions reserve consecutive references', async () => {
    await allow(auditUpdate(admin,'alice','admin','approved',{status:'approved',reviewedAt:serverTimestamp()}));
    await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(),'drivers/bob'),{status:'approved',profileComplete:true,reviewedAt:serverTimestamp()}));
    const save = (db, uid) =>
      saveNumbered(db, { ...calc, uid }, () => true, { doc, runTransaction, getDocFromServer });
    const result = await Promise.all([save(alice, 'alice'), save(bob, 'bob')]);
    assert.deepEqual(result.sort(), [3, 4]);
    await deny(updateDoc(doc(admin, 'calculations/cd-3'), { number: 100 }));
    await deny(getDoc(counter(anon)));
  });
  await t.test('removal wipes identity but retains admin accounting records', async () => {
    const data={ status:'deleted',deletedAt:serverTimestamp() };
    await deny(setDoc(driver(alice),data));
    await deny(setDoc(driver(admin),data));
    const b=writeBatch(admin);
    b.set(driver(admin),auditPatch(admin,b,'alice','admin','deleted',data));
    b.delete(identity(admin));
    b.delete(doc(admin,'availability/alice'));
    b.delete(location(admin));
    await allow(b.commit());
    await deny(getDoc(identity(alice)));
    await deny(submit(alice,5));
    await deny(updateDoc(driver(admin),{status:'approved',reviewedAt:serverTimestamp()}));
    await allow(getDoc(record(admin)));
  });

});
