import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import {
  initializeTestEnvironment,
  assertFails as deny,
  assertSucceeds as allow,
} from '@firebase/rules-unit-testing';
import {
  doc,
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
    name: 'Alice',
    phone: '+919999999999',
    email: 'alice@example.org',
    createdAt: serverTimestamp(),
    status: 'active',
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
    record = (db) => doc(db, 'calculations/first');
  await env.withSecurityRulesDisabled(async (ctx) =>
    setDoc(doc(ctx.firestore(), 'admins/admin'), { role: 'admin' }),
  );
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
      await deny(setDoc(driver(alice), { ...profile, ...patch }));
    await allow(setDoc(driver(unverified), profile));
    await deny(getDoc(driver(bob)));
    await deny(getDocs(collection(alice, 'drivers')));
    await allow(getDocs(collection(admin, 'drivers')));
    await deny(getDoc(doc(admin, 'private/test')));
  });
  await t.test('calculation validation and isolation', async () => {
    await deny(setDoc(record(unverified), calc));
    await deny(setDoc(record(anon), calc));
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
      await deny(setDoc(record(alice), { ...calc, ...patch }));
    await allow(setDoc(record(alice), calc));
    await allow(setDoc(doc(alice, 'calculations/max'), { ...calc, amounts: Array(20).fill(5000) }));
    await deny(getDocs(collection(alice, 'calculations')));
    await allow(getDocs(query(collection(alice, 'calculations'), where('uid', '==', 'alice'))));
    await deny(getDoc(record(bob)));
    await deny(updateDoc(record(alice), { status: 'paid' }));
    await deny(updateDoc(record(admin), { amounts: [5000] }));
    await allow(updateDoc(record(admin), { status: 'paid' }));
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
    await allow(setDoc(location(alice), fix));
    await allow(getDoc(location(alice)));
    await deny(getDoc(location(bob)));
    await deny(getDocs(collection(alice, 'locations')));
    await allow(getDocs(collection(admin, 'locations')));
    await allow(updateDoc(driver(admin), { status: 'blocked' }));
    await deny(updateDoc(driver(alice), { status: 'active' }));
    await deny(deleteDoc(driver(alice)));
    await deny(setDoc(doc(alice, 'calculations/blocked'), calc));
    await deny(setDoc(location(alice), fix));
    await allow(deleteDoc(location(alice)));
    await allow(updateDoc(driver(admin), { status: 'active' }));
  });
  await t.test('existing profiles', async () => {
    for (const status of ['pending', 'approved', 'unknown']) {
      await env.withSecurityRulesDisabled((ctx) => updateDoc(driver(ctx.firestore()), { status }));
      const check = status === 'unknown' ? deny : allow;
      await check(setDoc(doc(alice, 'calculations/' + status), calc));
      await check(setDoc(location(alice), fix));
    }
  });
});
