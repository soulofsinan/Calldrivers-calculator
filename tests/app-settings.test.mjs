import { strict as assert } from 'node:assert';
import test from 'node:test';
import { mountAppSettings, permissionIntro, notificationPlatform } from '../app-settings.js';

test('the setup introduction is saved per app, user and browser and survives broken storage', () => {
  const entries = new Map();
  const store = { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => entries.set(key, value) };
  const driver = permissionIntro('driver', store);
  assert.equal(driver.shouldShow('one'), true);
  assert.equal(driver.shouldShow(''), false);
  driver.remember('one');
  assert.equal(permissionIntro('driver',store).shouldShow('one'), false);
  assert.equal(permissionIntro('driver',store).shouldShow('two'), true);
  assert.equal(permissionIntro('admin',store).shouldShow('one'), true);
  const broken = permissionIntro('driver', { getItem() { throw Error(); }, setItem() { throw Error(); } });
  assert.equal(broken.shouldShow('one'), true);
  broken.remember('one');
  assert.equal(broken.shouldShow('one'), false);
});

function fixture() {
  class DomNode {
    constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.attrs = {}; }
    append(...nodes) { this.children.push(...nodes); }
    replaceChildren(...nodes) { this.children = nodes; }
    setAttribute(name, val) { this.attrs[name] = val; }
    removeAttribute(name) { delete this.attrs[name]; delete this[name]; }
    showModal() { this.open = true; }
    close() { this.open = false; }
    addEventListener(key, fn) { this.events[key] = fn; }
  }
  const gear = new DomNode('button'), body = new DomNode('body');
  const d = {
    body, defaultView: {
      get localStorage() { throw Error('private'); },
      get Notification() { assert.fail('Settings must not access Notification before explicit click'); },
      navigator: { userAgent:'Desktop Browser', get geolocation() { assert.fail('Settings must not access geolocation'); } },
    },
    documentElement: { dataset: { theme: 'dark' } },
    getElementById: (id) => id === 'openSettings' ? gear : null,
    createElement: (tag) => new DomNode(tag),
  };
  return { gear, body, d };
}

test('driver Settings exposes appearance, alert mount and optional Ride navigation', () => {
  const { gear, body, d } = fixture();
  let rides = 0;
  const settings = mountAppSettings({app:'driver',hasLocation:true,onOpenRide:()=>rides++,document:d});
  const [dialog,intro] = body.children;
  settings.setAccess(false);
  assert.equal(dialog.children[3].children.at(-1).hidden,true);
  settings.setAccess(true);
  settings.showPermissions('one');
  assert.equal(intro.open,true);
  intro.children.at(-1).children[1].onclick();
  assert.equal(intro.open,false);
  assert.equal(dialog.open,true);
  assert.equal(dialog.children[1].children[1].children[1].attrs['aria-checked'],'true');
  assert.equal(settings.chatControls,dialog.children[2].children[1]);
  dialog.children[3].children.at(-1).onclick();
  assert.equal(dialog.open,false);
  assert.equal(rides,1);
  settings.showPermissions('one');
  assert.equal(intro.open,false);
  gear.onclick();
  assert.equal(dialog.open,true);
});

test('admin Settings contains no location UI', () => {
  const { body,d } = fixture();
  mountAppSettings({app:'admin',document:d});
  assert.equal(body.children[0].children.length,3);
});

test('notification settings guide selects a platform but never requests permission', () => {
  const { body, d } = fixture();
  let requested = 0;
  mountAppSettings({app:'admin',document:d,requestNotifications:()=>requested++});
  const guide = body.children[0].children[2].children.at(-1);
  const guideBody = guide.children[1];
  const platform = guideBody.children[2];
  const steps = guideBody.children[3];
  assert.equal(platform.value, 'desktop');
  assert.match(steps.children[1].textContent, /Safari/);
  platform.value = 'apple';
  platform.onchange();
  assert.match(steps.children[0].textContent, /Add to Home Screen/);
  platform.value = 'android';
  platform.onchange();
  assert.match(steps.children[0].textContent, /Permissions → Notifications/);
  assert.equal(requested,0);
  assert.equal(notificationPlatform('Mozilla iPhone'), 'apple');
  assert.equal(notificationPlatform('Mozilla Macintosh',5), 'apple');
  assert.equal(notificationPlatform('Mozilla Android',5), 'android');
  assert.equal(notificationPlatform('Mozilla Macintosh',0), 'desktop');
});

test('optional Profile row uses a real callback and follows account access', () => {
  const { gear, body, d } = fixture();
  let profiles = 0;
  const settings = mountAppSettings({ app:'driver',document:d,onOpenProfile:()=>profiles++,getProfile:()=>({name:'Demo',subtitle:'@demo',avatar:'blob:demo'}) });
  const [dialog] = body.children;
  const account = dialog.children[1];
  assert.equal(account.hidden,true);
  settings.setAccess(true);
  assert.equal(account.hidden,false);
  gear.onclick();
  assert.equal(account.children[0].attrs['aria-label'],'Profile Demo');
  account.children[0].onclick();
  assert.equal(dialog.open,false);
  assert.equal(profiles,1);
  settings.setAccess(false);
  assert.equal(account.hidden,true);
  assert.equal(account.children[0].attrs['aria-label'],'Profile');
});
