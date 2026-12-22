import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const source = await readFile(new URL('../location.js', import.meta.url), 'utf8');
const flush = () => new Promise((resolve) => setImmediate(resolve));
async function build() {
  const data = new Map(), warnings = [], ticks = [], callbacks = {};
  const controls = Object.fromEntries(['road','roadBadge','dutyToggle', 'duty', 'dutyState', 'gps', 'calculator'].map((id) => [id, {
    hidden: false,
    dataset: {}, querySelector:()=>({}), classList: { toggle() {},add(){},remove(){} },
    setAttribute() {},
  }]));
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
  return { gps, data, warnings, controls, requests, ticks, callbacks, values, document };
}

const point = () => ({ coords: { latitude: 11.2, longitude: 75.7, accuracy: 12 }, timestamp: Date.now() });

test('Ready invokes geolocation directly, shares only while on duty, and clears it', async () => {
  const {gps,data,controls,requests,ticks,document}=await build();
  gps.open();assert.equal(requests.length,0);assert.equal(controls.road.dataset.phase,'idle');
  controls.dutyToggle.onclick();assert.equal(requests.length,1);
  assert.equal(controls.road.dataset.phase,'starting');
  await flush();assert.equal(controls.roadBadge.textContent,'Connecting');assert.ok(data.has('availability/driver'));assert.ok(!data.has('locations/driver'));
  requests[0].success(point());await flush();assert.ok(data.has('locations/driver'));
  assert.equal(controls.road.dataset.phase,'online');
  document.hidden=true;await ticks[0]();assert.equal(requests.length,1);
  document.hidden=false;controls.dutyToggle.onclick();await flush();assert.equal(data.size,0);
});
test('denial keeps availability and next explicit Ready honors changed device settings',async()=>{
 const {gps,data,controls,requests,ticks}=await build();
 gps.open();controls.dutyToggle.onclick();requests[0].error({code:1});await flush();
 assert.ok(data.has('availability/driver'));assert.ok(!data.has('locations/driver'));
 assert.equal(controls.road.dataset.phase,'waiting');
 assert.match(controls.gps.textContent,/settings/i);await ticks[0]();assert.equal(requests.length,1);
 controls.dutyToggle.onclick();await flush();controls.dutyToggle.onclick();
 assert.equal(requests.length,2);requests[1].success(point());await flush();assert.ok(data.has('locations/driver'));
});
test('late GPS fix after leaving duty is ignored',async()=>{
 const {gps,data,controls,requests}=await build();gps.open();controls.dutyToggle.onclick();await flush();
 gps.end();requests[0].success(point());await flush();assert.equal(data.size,0);
});
test('a reopened page clears old duty without resuming it',async()=>{
 const {gps,data,values,requests}=await build();values.set('cd-duty-driver','1');data.set('availability/driver',{});data.set('locations/driver',{});
 gps.open();await flush();assert.equal(data.size,0);assert.equal(requests.length,0);assert.equal(values.has('cd-duty-driver'),false);
});
test('a fix arriving after the app is hidden is not transmitted',async()=>{
 const {gps,data,controls,requests,document}=await build();gps.open();controls.dutyToggle.onclick();await flush();document.hidden=true;requests[0].success(point());await flush();assert.ok(!data.has('locations/driver'));
});
test('trip GPS requires precise confirmed location and terminal state clears it',async()=>{
 const {gps,data,controls,requests,ticks,document}=await build();gps.open();
 const gate=gps.ensureTripLocation();assert.equal(requests.length,1);assert.equal(data.size,0);
 requests[0].success(point());assert.equal(await gate,true);assert.ok(data.has('locations/driver'));
 gps.onTripState('accepted');assert.equal(controls.dutyToggle.disabled,true);document.hidden=true;await ticks.filter(Boolean).at(-1)();assert.equal(requests.length,1);
 document.hidden=false;gps.onTripState('completed');await flush();assert.equal(data.size,0);assert.equal(controls.dutyToggle.disabled,false);
});
test('trip GPS rejects denied/stale/imprecise fixes before writing',async()=>{
 const {gps,data,requests}=await build();gps.open();
 let gate=gps.ensureTripLocation();requests[0].error({code:1});await assert.rejects(gate,/location/i);
 gate=gps.ensureTripLocation();requests[1].success({...point(),timestamp:Date.now()-90000});await assert.rejects(gate,/location/i);
 gate=gps.ensureTripLocation();const fix=point();fix.coords.accuracy=200;requests[2].success(fix);await assert.rejects(gate,/location/i);assert.equal(data.size,0);
});
test('failed acceptance clears provisional tracking, and signout ignores late GPS',async()=>{
 const {gps,data,requests,controls}=await build();gps.open();let gate=gps.ensureTripLocation();requests[0].success(point());await gate;
 gps.onTripMoveFailed();await flush();assert.equal(data.size,0);assert.equal(controls.dutyToggle.disabled,false);
 gate=gps.ensureTripLocation();gps.end();requests[1].success(point());await assert.rejects(gate,/foreground/i);assert.equal(data.size,0);
});
