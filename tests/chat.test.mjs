import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mountChat } from '../chat.js';

class Element extends EventTarget {
  children = [];
  value = '';
  classList = { add() {}, toggle() {} };
  constructor(ownerDocument) {
    super();
    this.ownerDocument = ownerDocument;
  }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  setAttribute() {}
}
const document = { createElement: () => new Element(document) };

function fixture(role) {
  const box = document.createElement();
  const network = new EventTarget();
  network.navigator = { onLine: true };
  const auth = { currentUser: { uid: role === 'driver' ? 'driver-a' : 'admin-a' } };
  const writes = [], subscriptions = [];
  const db = {};
  let failSend;
  const sdk = {
    collection: (database, ...path) => path,
    doc: (first, ...parts) => {
      if (parts.length) return parts;
      const ref = [...first,'message-id'];
      ref.id = 'message-id';
      return ref;
    },
    limit: (n) => n,
    orderBy: (...order) => order,
    query: (path, order, count) => ({ path, order, count }),
    serverTimestamp: () => 'server-timestamp',
    runTransaction: async (_, fn) => {
      if (failSend) throw failSend;
      await fn({ set: (path, data) => writes.push({ path, data }) });
    },
    onSnapshot: (spec, _, receive, deny) => {
      const s = { spec, receive, deny, stopped: false };
      subscriptions.push(s);
      return () => { s.stopped = true; };
    },
  };
  const chat = mountChat(box, { db, auth, sdk, role, network });
  const [, transcript, status, form] = box.children;
  const [[input], send] = [form.children[0].children, form.children[1]];
  const snapshot = (s, messages = [], fromCache = false) => s.receive({
    metadata: { fromCache },
    docs: messages.map((m) => ({ metadata: { hasPendingWrites: false }, data: () => m })),
  });
  return {
    box, chat, auth, transcript, status, send, input, writes, subscriptions, snapshot, network,
    submit(text) {
      input.value = text;
      form.dispatchEvent(new Event('submit', { cancelable: true }));
      return new Promise((done) => setImmediate(done));
    },
    fail(code) { failSend = Object.assign(new Error(code), { code }); },
  };
}

test('driver can only open its own chat; cache alone cannot open sending', async () => {
  const f = fixture('driver');
  f.chat.open('driver-b');
  assert.equal(f.box.hidden, true);
  assert.equal(f.subscriptions.length, 0);
  f.chat.open('driver-a');
  assert.equal(f.box.hidden, false);
  assert.equal(f.send.disabled, true);
  const [s] = f.subscriptions;
  assert.deepEqual(s.spec, {
    path: ['driverChats', 'driver-a', 'messages'], order: ['createdAt', 'desc'], count: 50,
  });
  f.snapshot(s, [], true);
  await f.submit('cached');
  assert.equal(f.writes.length, 0);
  f.snapshot(s);
  await f.submit('  Off duty, but I can reply  ');
  assert.deepEqual(f.writes, [{
    path: Object.assign(['driverChats', 'driver-a', 'messages', 'message-id'], {id:'message-id'}),
    data: { senderUid: 'driver-a', role: 'driver', text: 'Off duty, but I can reply', createdAt: 'server-timestamp' },
  },{
    path:['chatInbox','driver-a'],
    data:{messageId:'message-id',senderRole:'driver',updatedAt:'server-timestamp'},
  }]);
  assert.equal(f.input.value, '');
  f.chat.close();
  assert.equal(s.stopped, true);
  f.snapshot(s, [{ text: 'after close' }]);
  assert.equal(f.transcript.children.length, 0);
});

test('admin messages only the selected ready driver and drops old thread callbacks', async () => {
  const f = fixture('admin');
  f.chat.open('driver-a', { ready: false });
  const [a] = f.subscriptions;
  f.snapshot(a, [{ role: 'driver', senderUid: 'driver-a', text: '<b>Text only</b>' }]);
  assert.equal(f.transcript.children[0].children[1].textContent, '<b>Text only</b>');
  await f.submit('do not deliver');
  assert.equal(f.writes.length, 0);
  f.chat.open('driver-b', { ready: true });
  const [, b] = f.subscriptions;
  f.snapshot(a, [{ role: 'driver', senderUid: 'driver-a', text: 'private a' }]);
  assert.equal(f.transcript.children.length, 0);
  assert.equal(a.stopped, true);
  f.snapshot(b);
  await f.submit('trip available');
  assert.deepEqual([...f.writes[0].path], ['driverChats', 'driver-b', 'messages', 'message-id']);
  assert.deepEqual(f.writes[1].path,['chatInbox','driver-b']);
  assert.equal(f.writes[1].data.senderRole,'admin');
  assert.equal(f.writes[0].data.role, 'admin');
  f.chat.setReady(false);
  await f.submit('driver went off duty');
  assert.equal(f.writes.length, 2);
  f.chat.dispose();
  assert.equal(b.stopped, true);
  f.chat.open('driver-b', { ready: true });
  assert.equal(f.box.hidden, true);
});

test('offline, too-long, and denied messages are not reported as delivered', async () => {
  const f = fixture('driver');
  f.chat.open('driver-a');
  const [s] = f.subscriptions;
  f.snapshot(s);
  f.network.navigator.onLine = false;
  f.network.dispatchEvent(new Event('offline'));
  await f.submit('offline');
  assert.equal(f.writes.length, 0);
  f.network.navigator.onLine = true;
  f.network.dispatchEvent(new Event('online'));
  await f.submit('a'.repeat(1001));
  assert.equal(f.writes.length, 0);
  f.fail('permission-denied');
  await f.submit('not sent');
  assert.equal(f.writes.length, 0);
  assert.equal(f.input.value, 'not sent');
  assert.match(f.status.textContent, /not sent/i);
  s.deny();
  assert.equal(f.send.disabled, true);
  assert.equal(f.input.value, '');
});
