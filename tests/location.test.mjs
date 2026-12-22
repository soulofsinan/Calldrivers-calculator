import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const source = await readFile(new URL('../location.js', import.meta.url), 'utf8');
const flush = () => new Promise((resolve) => setImmediate(resolve));
async function build() {
  const data = new Map(), warnings = [], ticks = [], callbacks = {};
  const controls = Object.fromEntries(['consent', 'dutyToggle', 'gpsEnable', 'duty', 'dutyState', 'gps', 'calculator'].map((id) => [id, {
    hidden: false,
    classList: { toggle() {} },
    setAttribute() {},
  }]));
  const allow = {};
  Object.assign(controls.consent, {
    querySelector: () => allow,
    showModal() { this.open = true; },
    close() { this.open = false; },
  });
  const values = new Map();
  const localStorage = {
    setItem: (k,v) => values.set(k,v),
    removeItem: (k) => values.delete(k),
    getItem: (k) => values.get(k),
  };
  const auth = { currentUser: { uid: 'driver' } };
  const requests = [];
  const navigator = { onLine: true, geolocation: {
    getCurrentPosition: (success, error) => requests.push({ success, error }),
  }};
  const window = { isSecureContext: true, addEventListener: (k,v) => (callbacks[k] = v) };
  const document = { hidden: false, addEventListener: (k,v) => (callbacks[k] = v) };
  const make = new Function(
    'doc', 'runTransaction', 'serverTimestamp', 'writeBatch', '$', 'message',
    'window', 'document', 'navigator', 'localStorage', 'setInterval', 'clearInterval',
    source.replace(/^import .*;$/gm, '').replace('export function locationSharing','return function locationSharing')
  );
  const gps = make(
    (_, ...p) => p.join('/'),
    async (_, fn) => fn({ set: (path, value) => data.set(path, value) }),
    () => Date.now(),
    () => { const keys = []; return { delete: (key) => keys.push(key), commit: async () => keys.forEach((k) => data.delete(k)) }; },
    (id) => controls[id],
    (msg) => warnings.push(msg),
    window, document, navigator, localStorage,
    (fn) => (ticks.push(fn), ticks.length - 1),
    (i) => { ticks[i] = null; },
  )({}, auth);
  return { gps, data, warnings, controls, allow, requests, ticks, callbacks, values };
}

const point = () => ({ coords: { latitude: 11.2, longitude: 75.7, accuracy: 12 }, timestamp: Date.now() });
test('does not go on duty or prompt on open; ready publishes availability, button requests GPS', async () => {
  const { gps, data, controls, allow, requests, ticks } = await build();
  gps.open();
  assert.equal(requests.length, 0);
  assert.equal(data.size, 0);
  controls.dutyToggle.onclick();
  assert.equal(controls.consent.open, true);
  await flush();
  assert.ok(data.has('availability/driver'));
  assert.equal(data.has('locations/driver'), false);
  assert.equal(requests.length, 0);
  allow.onclick({ preventDefault() {} });
  assert.equal(requests.length, 1, 'request begins inside the click handler');
  requests[0].success(point());
  await flush();
  assert.equal(data.get('locations/driver').latitude, 11.2);
  controls.dutyToggle.onclick();
  await flush();
  assert.equal(data.size, 0);
  assert.equal(ticks[0], null);
  assert.equal(controls.dutyToggle.textContent, 'Ready for trip');
});

test('denying GPS keeps availability and enables retry; stopping ignores a late GPS fix', async () => {
  const { gps, data, controls, allow, requests } = await build();
  gps.open();
  controls.dutyToggle.onclick();
  allow.onclick({ preventDefault() {} });
  requests[0].error({ code: 1 });
  await flush();
  assert.ok(data.has('availability/driver'));
  assert.ok(!data.has('locations/driver'));
  assert.equal(controls.gpsEnable.hidden, false);
  controls.gpsEnable.onclick();
  allow.onclick({ preventDefault() {} });
  await flush();
  gps.end();
  requests[1].success(point());
  await flush();
  assert.equal(data.size, 0);
});

test('a reopened page clears old duty without resuming it', async () => {
  const { gps, data, values, requests } = await build();
  values.set('cd-duty-driver', '1');
  data.set('availability/driver', {});
  data.set('locations/driver', {});
  gps.open();
  await flush();
  assert.equal(data.size, 0);
  assert.equal(requests.length, 0);
  assert.equal(values.has('cd-duty-driver'), false);
});

test('on-duty heartbeat continues without GPS, then stops on leaving duty', async () => {
  const { gps, data, controls, ticks, requests } = await build();
  gps.open();
  controls.dutyToggle.onclick();
  controls.consent.close();
  await flush();
  assert.ok(data.has('availability/driver'));
  data.delete('availability/driver');
  await ticks[0]();
  assert.ok(data.has('availability/driver'));
  assert.equal(requests.length, 0);
  await gps.logout();
  assert.equal(data.size, 0);
  assert.equal(ticks[0], null);
});

test('remembering a declined grant avoids unsolicited prompts after duty restarts', async () => {
  const { gps, data, controls, allow, requests, values } = await build();
  gps.open();
  controls.dutyToggle.onclick();
  allow.onclick({ preventDefault() {} });
  assert.equal(requests.length, 1);
  requests[0].error({ code: 1 });
  await flush();
  assert.equal(values.get('cd-location-choice:driver'), 'denied');
  controls.dutyToggle.onclick();
  await flush();
  controls.dutyToggle.onclick();
  await flush();
  assert.ok(data.has('availability/driver'));
  assert.equal(controls.consent.open, false);
  assert.equal(requests.length, 1);
});

test('skip is remembered and a Settings visit/off-duty open never collects a position', async () => {
  const { gps, data, controls, requests, values } = await build();
  gps.open();
  assert.equal(requests.length, 0);
  controls.dutyToggle.onclick();
  controls.consent.close();
  controls.consent.onclose();
  await flush();
  assert.equal(values.get('cd-location-choice:driver'), 'skipped');
  await gps.logout();
  assert.equal(data.size, 0);
  controls.dutyToggle.onclick();
  await flush();
  assert.equal(controls.consent.open, false);
  assert.equal(requests.length, 0);
});

test('optional first setup checks permission once and discards the off-duty fix', async () => {
  const { gps, data, controls, requests, values, ticks } = await build();
  assert.equal(await gps.requestPermission(), false, 'only an approved open account may ask');
  gps.open();
  assert.equal(requests.length, 0);
  const grant = gps.requestPermission();
  assert.equal(requests.length, 1, 'permission begins synchronously in the explicit gesture');
  requests[0].success(point());
  assert.equal(await grant, true);
  assert.equal(data.size, 0, 'no location or availability write');
  assert.equal(ticks.length, 0, 'no sample loop');
  assert.equal(values.get('cd-location-choice:driver'), 'granted');
  assert.equal(controls.dutyToggle.textContent, 'Ready for trip');
  assert.equal(await gps.requestPermission(), true);
  assert.equal(requests.length, 1, 'a repeated setup action cannot call the location API');
});
