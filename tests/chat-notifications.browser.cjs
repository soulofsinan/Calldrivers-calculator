// Browser regression for the exact shared alert widget used by Driver and
// Admin Settings. Transport and OS permission states are deliberately mocked.
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const p = await browser.newPage({ viewport: { width: 375, height: 667 } });
    const errors = [];
    p.on('pageerror', (e) => errors.push(String(e)));
    await p.route('https://chat-regression.test/**', async (r) => {
      if (r.request().url().endsWith('.js')) {
        await r.fulfill({ body: readFileSync('chat-notifications.js','utf8'), contentType: 'text/javascript' });
      } else {
        await r.fulfill({ body: '<!doctype html><section id="alerts"></section><section id="settings" aria-label="Settings"></section>', contentType: 'text/html' });
      }
    });
    await p.goto('https://chat-regression.test/');
    await p.evaluate(async () => {
      const { mountChatNotifications } = await import('/chat-notifications.js');
      const uid = 'synthetic-user';
      window.state = { listeners: [], prompts: 0, opened: [] };
      const auth = { currentUser: { uid } };
      localStorage.setItem('cd-alerts:driver:' + uid, 'enabled');
      const notification = {
        permission:'denied',
        async requestPermission() { window.state.prompts++; return 'denied'; },
      };
      const net = new EventTarget();
      Object.assign(net, { localStorage, Notification:notification });
      const sdk = { doc: () => ({}), onSnapshot(_ref,_opts,next,error) {
        const l = { next,error,closed:false };window.state.listeners.push(l);
        return () => { l.closed=true; };
      }};
      mountChatNotifications(document.querySelector('#alerts'),{
        db:{},auth,sdk,role:'driver',network:net,controlsParent:document.querySelector('#settings'),
        onOpen:(id) => window.state.opened.push(id),
      }).open(uid);
      window.setPermission = (p) => {
        notification.permission=p;
        net.dispatchEvent(new Event('focus'));
      };
      window.receive = (i,mid,ms) => window.state.listeners[i].next({
        id:uid,metadata:{fromCache:false,hasPendingWrites:false},exists:()=>true,
        data:()=>({messageId:mid,senderRole:'admin',updatedAt:{toMillis:()=>ms}}),
      });
    });
    await p.getByRole('button',{name:'Device alerts blocked'}).waitFor();
    await p.evaluate(() => window.setPermission('granted'));
    await p.getByRole('button',{name:'Turn off device alerts'}).waitFor();
    await p.evaluate(() => {
      window.receive(0,'seed',1);
      window.state.listeners[0].error({code:'unavailable'});
    });
    await p.getByRole('button',{name:'Retry chat alerts'}).click();
    await p.evaluate(() => {
      window.receive(1,'seed',1);
      window.receive(0,'stale-listener',3);
    });
    assert.equal(await p.locator('.chat-toast').isVisible(),false);
    await p.evaluate(() => window.receive(1,'fresh',2));
    await p.getByRole('button',{name:'Open chat'}).click();
    assert.deepEqual(await p.evaluate(() => [window.state.prompts,window.state.opened,window.state.listeners[0].closed]), [0,['synthetic-user'],true]);
    assert.deepEqual(errors,[]);
    console.log('Chat Settings in Chromium: permission refreshed without prompting, click Retry recovered, and a new message opened the correct chat.');
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode=1; });
