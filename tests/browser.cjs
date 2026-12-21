const { chromium } = require('playwright'),
  http = require('http'),
  fs = require('fs'),
  assert = require('node:assert/strict');
const prefix = '/Calldrivers-calculator/',
  src = 'http://127.0.0.1:4581' + prefix;
const server = http.createServer((req, res) => {
  const path = new URL(req.url, src).pathname;
  let file = path.slice(prefix.length);
  if (!file || file.endsWith('/')) file += 'index.html';
  if (
    !path.startsWith(prefix) ||
    !/^(admin\/)?[\w.-]+\.(js|css|html|png|webmanifest|webp)$/.test(file) ||
    !fs.existsSync(file)
  ) {
    res.writeHead(404);
    res.end();
    return;
  }
  const types = {
    html: 'text/html',
    webmanifest: 'application/manifest+json',
    js: 'application/javascript',
    css: 'text/css',
    png: 'image/png',
    webp: 'image/webp',
  };
  res.setHeader('Content-Type', types[file.split('.').pop()]);
  let body = fs.readFileSync(file);
  if (file === 'firebase.js') {
    body = body
      .toString()
      .replaceAll('call-drivers-app', 'demo-cd')
      .replace(
        /return\s*\{\s*auth,\s*db\s*:\s*getFirestore\(app\)\s*,?\s*\}/,
        `const db=getFirestore(app);connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});connectFirestoreEmulator(db,'127.0.0.1',8787);return {auth,db}`,
      );
    if (!body.includes('connectAuthEmulator')) throw Error('Configuration mismatch');
    body +=
      "\nimport {connectAuthEmulator} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';import {connectFirestoreEmulator} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';";
  }
  res.end(body);
});
const endpoint = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:';
const codes = 'http://127.0.0.1:9099/emulator/v1/projects/demo-cd/oobCodes';
const request = async (url, data, method = 'POST') => {
  const r = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(data?.oobCode ? {} : { Authorization: 'Bearer owner' }),
    },
    body: JSON.stringify(data),
  });
  const body = await r.json();
  if (!r.ok) throw Error(JSON.stringify(body));
  return body;
};
const db = 'http://127.0.0.1:8787/v1/projects/demo-cd/databases/(default)/documents/';
const run = Date.now(),
  password = crypto.randomUUID(),
  email = 'driver' + run + '@example.org',
  ops = 'ops' + run + '@example.org';
const signIn = async (p, mail) => {
  await p.fill('#email', mail);
  await p.fill('#password', password);
  await p.click('#authSubmit');
};
async function verify(mail) {
  const code = (await (await fetch(codes)).json()).oobCodes.find((c) => c.email === mail);
  assert.ok(code);
  await request(endpoint + 'update?key=fake', { oobCode: code.oobCode });
}
async function main() {
  await new Promise((r) => server.listen(4581, '127.0.0.1', r));
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const ctx = await b.newContext({
    viewport: { width: 375, height: 820 },
    geolocation: { latitude: 10.12, longitude: 76.33, accuracy: 7 },
    permissions: ['geolocation'],
  });
  await ctx.route('https://**/*', async (route) => {
    const url = route.request().url();
    if (
      url.startsWith('https://www.gstatic.com/firebasejs/') ||
      url.startsWith('https://unpkg.com/leaflet@')
    ) {
      if (!process.env.CD_TEST_CACHE) return route.continue();
      const path = process.env.CD_TEST_CACHE + '/' + url.slice(8).replaceAll('/', '_');
      return route.fulfill({
        path,
        headers: { 'access-control-allow-origin': '*' },
        contentType: url.endsWith('css') ? 'text/css' : 'application/javascript',
      });
    }
    return route.abort();
  });
  const p = await ctx.newPage(),
    a = await ctx.newPage();
  for (const page of [p, a]) {
    page.setDefaultTimeout(6000);
    page.on('pageerror', (e) => console.log('JS ERROR', e));
    page.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('Failed to load resource'))
        console.log(m.text().slice(0, 300));
    });
    page.on('response', (res) => {
      if (res.status() >= 400) console.log(res.status(), res.url().split('?')[0]);
    });
  }
  try {
    await p.goto(src);
    await p.waitForSelector('#switchAuth');
    if (process.env.CD_TEST_CACHE)
      await p.screenshot({ path: process.env.CD_TEST_CACHE + '/login.png' });
    await p.click('#switchAuth');
    await p.fill('#fullName', 'Dia Thomas');
    await p.fill('#phone', '9876543210');
    await signIn(p, email);
    await p.waitForSelector('#verifyAgain');
    assert.equal(await p.isVisible('#calculator'), false);
    await verify(email);
    await p.click('#refreshAccount');
    await p.waitForSelector('#calculator');
    console.log('Registration and verification OK');
    await p.fill('#amount', '730');
    await p.click('.entry button');
    await p.fill('#amount', '300');
    assert.equal(await p.textContent('#result'), '₹120.90');
    await p.click('.chip button');
    assert.equal(await p.textContent('#result'), '₹32.50');
    await p.click('#reset');
    assert.equal(await p.textContent('#result'), '₹0.00');
    await p.fill('#amount', '730 + 300');
    await p.click('#wa1');
    await p.waitForSelector('#continueWA');
    const url = new URL(await p.getAttribute('#continueWA', 'href'));
    assert.equal(url.pathname, '/919388813777');
    assert.match(url.searchParams.get('text'), /\*TOTAL = ₹120.90\*/);
    const ref = url.searchParams.get('text').split('Ref: ')[1];
    const rec = await request(db + 'calculations/' + ref, undefined, 'GET');
    assert.equal(rec.fields.status.stringValue, 'pending');
    const id = rec.fields.uid.stringValue;
    console.log('Calculation and pending WhatsApp save OK');
    await p.click('#past summary');
    await p.getByText('Pending', { exact: true }).waitFor();
    let consent = false;
    p.on('dialog', (dialog) => (consent ? dialog.accept() : dialog.dismiss()));
    await p.click('#start');
    assert.equal(await p.isVisible('#end'), false);
    await p.evaluate(() => {
      window.realFix = navigator.geolocation.getCurrentPosition.bind(navigator.geolocation);
      navigator.geolocation.getCurrentPosition = (_, reject) => reject({ code: 1 });
    });
    consent = true;
    await p.click('#start');
    await p.getByText(/Location permission denied/).waitFor();
    assert.equal(await p.isVisible('#end'), false);
    await p.evaluate(() => (navigator.geolocation.getCurrentPosition = window.realFix));
    console.log('Denied GPS permission OK');
    consent = true;
    await p.click('#start');
    await p.waitForFunction(() => document.querySelector('#gps').textContent.includes('Updated'));
    if (process.env.CD_TEST_CACHE)
      await p.screenshot({ path: process.env.CD_TEST_CACHE + '/driver.png', fullPage: true });
    await p.click('#end');
    await p.waitForFunction(() => document.querySelector('#gps').textContent.includes('sharing is off'));
    assert.equal(
      (await fetch(db + 'locations/' + id, { headers: { Authorization: 'Bearer owner' } })).status,
      404,
    );
    console.log('Consent and End Duty OK');
    await a.goto(src + 'admin/');
    await a.waitForSelector('#authForm');
    if (process.env.CD_TEST_CACHE)
      await a.screenshot({ path: process.env.CD_TEST_CACHE + '/admin-login.png' });
    await a.waitForSelector('#authForm');
    await signIn(a, email);
    await a.getByText('Administrator access required.').waitFor();
    await a.click('#logout');
    await a.waitForSelector('#email');
    const acct = await request(endpoint + 'signUp?key=fake', {
      email: ops,
      password,
      emailVerified: true,
      returnSecureToken: true,
    });
    await request(
      db + 'admins/' + acct.localId,
      { fields: { role: { stringValue: 'admin' } } },
      'PATCH',
    );
    await signIn(a, ops);
    await a.waitForSelector('#dashboard');
    assert.ok(await p.isVisible('#calculator'));
    const scopes = await p.evaluate(async () =>
      (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope).sort(),
    );
    assert.deepEqual(scopes, [src, src + 'admin/']);
    console.log('Isolated sessions, admin denial, scopes OK');
    await p.click('#start');
    await a.fill('#search', '9876543210');
    await a.locator('#drivers .Sharing').first().waitFor();
    await a.waitForSelector('#map .leaflet-interactive');
    if (process.env.CD_TEST_CACHE)
      await a.screenshot({ path: process.env.CD_TEST_CACHE + '/admin.png', fullPage: true });
    await a.locator('#drivers .Sharing').first().locator('..').getByText('History').click();
    await a.locator('#records').getByText('₹120.90', { exact: true }).waitFor();
    a.on('dialog', (d) => d.accept());
    await a.locator('#records').getByText('Mark paid').click();
    await p.getByText('Paid', { exact: true }).waitFor();
    await a.locator('#records').getByText('Mark pending').click();
    await p.getByText('Pending', { exact: true }).waitFor();
    await a.selectOption('#period', 'day');
    const download = a.waitForEvent('download');
    await a.click('#export');
    assert.match(fs.readFileSync(await (await download).path(), 'utf8'), /120.90/);
    console.log('Map marker, driver history, payment and CSV OK');
    await a.locator('#drivers .Sharing').first().locator('..').getByText('Block').click();
    await p.getByText(/Account blocked/).waitFor();
    await a.locator('#drivers .Blocked').first().locator('..').getByText('Unblock').click();
    await p.waitForSelector('#calculator');
    await p.click('#start');
    await p.waitForFunction(() => document.querySelector('#gps').textContent.includes('Updated'));
    await p.click('#logout');
    await p.waitForSelector('#email');
    assert.equal(
      (await fetch(db + 'locations/' + id, { headers: { Authorization: 'Bearer owner' } })).status,
      404,
    );
    await p.fill('#email', email);
    await p.click('#forgot');
    await p.getByText(/reset link/).waitFor();
    assert.ok(
      (await (await fetch(codes)).json()).oobCodes.some(
        (c) => c.email === email && c.requestType === 'PASSWORD_RESET',
      ),
    );
    assert.ok(await a.isVisible('#dashboard'));
    console.log('Block, unblock, sign-out cleanup and password recovery OK');
    for (const page of [p, a]) {
      await page.click('#theme');
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
    }
    console.log('Theme and viewport tests OK');
  } catch (e) {
    for (const page of [p, a]) console.log((await page.locator('body').innerText()).slice(0, 600));
    throw e;
  } finally {
    await b.close();
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => server.close());
