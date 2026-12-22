import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildReview, forgetAlias, rememberAlias, normalizedUsername, normalizeAddress, validAddress, persistAvatar, editAllowance, nextProfileEdit, EDIT_WINDOW_MS } from '../driver-management.js';

const identity = { address: '12 Home Road', portrait: 'portrait', front: 'front', back: 'back' };
const supplemental = { currentAddress: '4 Current Lane', licenceSheet: 'sheet', aadhaarMasked: 'masked' };
const args = { identity, supplemental, home: identity.address };

test('no document revision is created for unchanged values', () => {
  const r = buildReview(args);
  assert.equal(r.changed,false);
  assert.deepEqual(r.nextIdentity,identity);
  assert.deepEqual(r.nextSupplemental,supplemental);
});
test('a driver can replace licence images and remove the optional masked copy', () => {
  const r = buildReview({ ...args, home: '  12   Next\n Road  ', photos: { front: 'new front' },
    remove: { aadhaarMasked: true } });
  assert.equal(r.changed,true);
  assert.equal(r.nextIdentity.front,'new front');
  assert.equal(r.nextIdentity.back,'back');
  assert.equal(r.nextIdentity.address,'12 Next Road');
  assert.deepEqual(r.nextSupplemental,{ currentAddress:'4 Current Lane', licenceSheet:'sheet' });
});
test('legacy licence sheet stays stored but cannot be edited through the form', () => {
  const old = buildReview({...args,photos:{licenceSheet:'replacement'},remove:{licenceSheet:true}});
  assert.equal(old.changed,false);
  assert.equal(old.nextSupplemental.licenceSheet,'sheet');
  const fresh=buildReview({identity:{address:identity.address},home:identity.address,photos:{licenceSheet:'new'}});
  assert.equal(fresh.changed,false);
  assert.deepEqual(fresh.nextSupplemental,{});
});
test('one address is required, images may be omitted or removed', () => {
  assert.throws(() => buildReview({ ...args, home:'   ' }), /full address/);
  const empty=buildReview({identity:{address:'12 Home Road'},home:'12 Home Road'});
  assert.equal(empty.changed,false);
  assert.deepEqual(empty.nextIdentity,{address:'12 Home Road'});
  assert.deepEqual(empty.nextSupplemental,{});
  const r=buildReview({...args,remove:{portrait:true,front:true,back:true}});
  assert.deepEqual(r.nextIdentity,{address:identity.address});
  assert.equal(r.changed,true);
  assert.equal(normalizeAddress('  A\r\n B  '),'A B');
  assert.equal(validAddress('     '),false);
  assert.equal(normalizedUsername('  Test_Driver '),'test_driver');
});
test('a changed username removes only the current account alias from this browser', () => {
  const m = new Map();
  const storage = { getItem: (k) => m.get(k), setItem: (k,v) => m.set(k,v), removeItem: (k) => m.delete(k) };
  assert.equal(rememberAlias('old','driver@example.test',storage),true);
  forgetAlias('old','someone@example.test',storage);
  assert.equal(m.size,1);
  forgetAlias('old','driver@example.test',storage);
  assert.equal(m.size,0);
});

test('avatar save and remove return a Firebase-compatible async transaction', async () => {
  const writes = [];
  const sdk = {
    serverTimestamp: () => 'timestamp',
    runTransaction(_, callback) {
      const result = callback({
        get: async () => ({ data: () => ({ status: 'guest' }) }),
        update: (ref, value) => writes.push(['update', ref, value]),
        set: (ref, value) => writes.push(['set', ref, value]),
        delete: (ref) => writes.push(['delete', ref]),
      });
      assert.equal(typeof result?.then, 'function');
      return result;
    },
  };
  await persistAvatar({}, sdk, 'driver', 'uid', 'bytes', () => true);
  await persistAvatar({}, sdk, 'driver', 'uid', null, () => true);
  await assert.rejects(persistAvatar({}, sdk, 'driver', 'uid', 'bytes', () => false), /Profile changed/);
  const quota = { editCount: 1, editWindowAt: 'timestamp' };
  assert.deepEqual(writes,[['update','driver',quota],['set','uid',{photo:'bytes',updatedAt:'timestamp'}],['update','driver',quota],['delete','uid']]);
});

test('profile edits reset after 10 days, do not extend the window, and obey locks', () => {
  const ms = 1000, start = { toMillis: () => ms }, stamp = () => 'fresh';
  const data = { status: 'guest', editCount: 2, editWindowAt: start };
  assert.deepEqual(nextProfileEdit(data, stamp, ms + 1000), { editCount: 3, editWindowAt: start });
  assert.equal(editAllowance({ ...data, editCount: 3 }, ms + EDIT_WINDOW_MS - 1).remaining, 0);
  assert.throws(() => nextProfileEdit({ ...data, editCount: 3 }, stamp, ms + 1000), /cooldown/);
  assert.deepEqual(nextProfileEdit({ ...data, editCount: 3 }, stamp, ms + EDIT_WINDOW_MS),
    { editCount: 1, editWindowAt: 'fresh' });
  assert.throws(() => nextProfileEdit({ ...data, profileLocked: true }, stamp, ms), /locked/);
  assert.throws(() => nextProfileEdit({ ...data, status: 'blocked' }, stamp, ms), /unavailable/);
});
