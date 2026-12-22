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

function fixture(role, dom = document, init = () => {}, onBack = () => {}) {
  const box = dom.createElement();
  const network = new EventTarget();
  init(box,network);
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
  const chat = mountChat(box, { db, auth, sdk, role, network, onBack });
  const [, transcript, status, form] = box.children;
  const composer=form.children[2], capsule=composer.children[0];
  const [input]=capsule.children[1].children;
  const send=composer.children[1];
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


test('fullscreen moves chat to the viewport, follows keyboard size, and restores the tab on Back', () => {
  const props = new Map(), bodyClasses = new Set();
  const dom = {
    createElement: () => {
      const el = new Element(dom);
      el.focus = () => { dom.activeElement = el; };
      el.getClientRects = () => [1];
      el.contains = (other) => el.children.includes(other);
      el.append = (...children) => {
        for (const child of children) {
          if (child.parentNode) child.parentNode.children.splice(child.parentNode.children.indexOf(child),1);
          child.parentNode = el;
          el.children.push(child);
        }
      };
      return el;
    },
    createComment: () => ({
      replaceWith(el) {
        if (el.parentNode) el.parentNode.children.splice(el.parentNode.children.indexOf(el),1);
        el.parentNode = this.parentNode;
        this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1, el);
      },
    }),
  };
  dom.body = dom.createElement();
  dom.body.append = (el) => {
    el.parentNode.children.splice(el.parentNode.children.indexOf(el), 1);
    el.parentNode = dom.body;
    dom.body.children.push(el);
  };
  dom.body.classList = { add: (v) => bodyClasses.add(v), remove: (v) => bodyClasses.delete(v) };
  const tab = dom.createElement(), originalTab = dom.createElement(), dock = dom.createElement();
  originalTab.isConnected = true;
  dom.activeElement = originalTab;
  tab.insertBefore = (el, marker) => {
    el.parentNode = tab;
    tab.children.splice(tab.children.indexOf(marker),0,el);
  };
  tab.append(dock);
  dom.getElementById = (id) => id==='driverTabs' ? dock : null;
  const viewport = Object.assign(new EventTarget(),{width:375,height:780,offsetTop:0,offsetLeft:0});
  let backs = 0;
  const f = fixture('driver',dom,(box,network)=>{
    box.style = { setProperty:(k,v)=>props.set(k,v),removeProperty:(k)=>props.delete(k) };
    tab.append(box);
    box.parentNode = tab;
    network.visualViewport = viewport;
  },()=>backs++);
  f.chat.open('driver-a');
  assert.equal(f.box.parentNode,dom.body);
  assert.equal(bodyClasses.has('cd-chat-open'),true);
  assert.equal(dock.parentNode,f.box);
  assert.equal(f.box.children.at(-1),dock);
  assert.equal(props.get('--chat-height'),'780px');
  viewport.height = 420;
  viewport.dispatchEvent(new Event('resize'));
  assert.equal(props.get('--chat-height'),'420px');
  f.box.children[0].children[0].dispatchEvent(new Event('click'));
  assert.equal(backs,1);
  assert.equal(f.box.parentNode,tab);
  assert.equal(dock.parentNode,tab);
  assert.equal(tab.children[0],dock);
  assert.equal(f.box.hidden,true);
  assert.equal(bodyClasses.size,0);
  assert.equal(props.size,0);
  assert.equal(dom.activeElement,originalTab);
});
