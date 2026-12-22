import { strict as assert } from 'node:assert';
import test from 'node:test';
import { mountAppSettings, permissionIntro, notificationPlatform, setupAppearance, supportReport, versionCompare } from '../app-settings.js';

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
    constructor(tag) { this.tag = tag; this.children = []; this.events = {}; this.attrs = {}; this.dataset = {}; }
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
  const settings = mountAppSettings({app:'driver',onOpenRide:()=>rides++,getLocationStatus:()=>({title:'Off duty',detail:'GPS paused'}),document:d});
  const [dialog,intro] = body.children;
  settings.setAccess(false);
  assert.equal(dialog.children[3].children.at(-1).hidden,true);
  settings.setAccess(true);
  settings.showPermissions('one');
  assert.equal(intro.open,true);
  intro.children.at(-1).children[1].onclick();
  assert.equal(intro.open,false);
  assert.equal(dialog.open,true);
  assert.equal(dialog.children[1].children[1].children[1].value,'dark');
  assert.equal(dialog.children[3].children[3].textContent,'GPS paused');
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
  assert.equal(body.children[0].children[3].children.length,2);
  assert.equal(body.children[0].children[3].children[0].textContent,'Connection');
});

test('notification settings guide selects a platform but never requests permission', () => {
  const { body, d } = fixture();
  let requested = 0;
  mountAppSettings({app:'admin',document:d,requestNotifications:()=>requested++});
  const guide = body.children[0].children[2].children.at(-2);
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

test('System follows device changes; report and version check are sanitized', () => {
  const {d} = fixture();
  const picker=d.createElement('select');
  d.getElementById = id => id === 'theme' ? picker : null;
  const store = new Map([['driver','system'],['admin','dark']]);
  const media = {matches:false,addEventListener(_,fn){this.change=fn;}};
  d.defaultView = {matchMedia:()=>media,localStorage:{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)}};
  const prefs=setupAppearance('driver',d);
  assert.equal(picker.value,'system');
  assert.equal(d.documentElement.dataset.theme,'light');
  media.matches=true; media.change();
  assert.equal(d.documentElement.dataset.theme,'dark');
  prefs.choose('light'); media.change();
  assert.equal(d.documentElement.dataset.theme,'light');
  assert.equal(store.get('admin'),'dark');
  assert.equal(store.get('driver'),'light');
  const report=supportReport({app:'driver',version:'v3.3.7',online:false,appearance:'system',uid:'PRIVATE_UID',coords:'PRIVATE_GPS'});
  assert.match(report,/CD Drivers.*v3\.3\.7.*Offline/s);
  assert.doesNotMatch(report,/PRIVATE/);
  assert.equal(versionCompare('v3.3.9','v3.3.10'),1);
  assert.equal(versionCompare('v3.3.7','3.3.7'),0);
  assert.equal(versionCompare('v4.0.0','v3.4.0'),-1);
  assert.equal(versionCompare('unknown','v3.4.0'),null);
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
