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
        /return\s*\{\s*app,\s*auth,\s*db\s*:\s*getFirestore\(app\)\s*,?\s*\}/,
        `const db=initializeFirestore(app,{experimentalForceLongPolling:true});connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});connectFirestoreEmulator(db,'127.0.0.1',8787);return {app,auth,db}`,
      );
    if (!body.includes('connectAuthEmulator')) throw Error('Configuration mismatch');
    body +=
      "\nimport {connectAuthEmulator} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';import {initializeFirestore,connectFirestoreEmulator} from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';";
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
async function dismissSetup(page){
 const later=page.locator('.cd-settings-intro').getByRole('button',{name:'Not now',exact:true});
 try{await later.waitFor({state:'visible',timeout:5000});await later.click()}catch{}
}
async function main() {
  await new Promise((r) => server.listen(4581, '127.0.0.1', r));
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'] });
  const ctx = await b.newContext({
    viewport: { width: 375, height: 820 },
    geolocation: { latitude: 10.12, longitude: 76.33, accuracy: 7 },
    permissions: ['geolocation','notifications','microphone'],
  });
  await ctx.route('https://**/*', async (route) => {
    const url = route.request().url();
    if (url.startsWith('https://wa.me/')) return route.fulfill({ status: 204 });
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
    page.setDefaultTimeout(12000);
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
    await p.click('#switchAuth');
    await signIn(p,email);
    await p.waitForSelector('#guestWelcome');
    assert.equal(await p.isVisible('#complete'),false);
    await p.reload();await p.waitForSelector('#guestWelcome');assert.equal(await p.isVisible('#authForm'),false);
    await p.click('#guestApply');await p.waitForSelector('#verifyAgain');
    await verify(email);await p.click('#refreshAccount');await p.waitForSelector('#applyDriver');
    assert.equal(await p.isVisible('#complete'),false);await p.click('#applyDriver');
    await p.fill('#applicationUsername','dia'+run);
    await p.fill('#profileName','Dia Thomas');await p.fill('#profilePhone','9876543210');
    await p.fill('#address','123 Sample Street, Kochi');await p.fill('#onboardingCurrentAddress','456 Current Street, Kozhikode');
    for(const k of ['portrait','front','back'])await p.setInputFiles('#'+k,'icon-512.png');
    await p.locator('#complete button.primary').click();await p.getByText(/Awaiting admin approval/).waitFor();
    await p.reload();await p.getByText(/Awaiting admin approval/).waitFor();assert.equal(await p.isVisible('#authForm'),false);
    const acct=await request(endpoint+'signUp?key=fake',{email:ops,password,emailVerified:true,returnSecureToken:true});
    await request(db+'admins/'+acct.localId,{fields:{role:{stringValue:'admin'}}},'PATCH');
    await a.goto(src+'admin/');await a.waitForSelector('#authForm');await signIn(a,ops);
    await a.waitForSelector('#dashboard');await dismissSetup(a);await a.reload();await a.waitForSelector('#dashboard');assert.equal(await a.isVisible('#authForm'),false);
    await p.goto(src);await p.getByText(/Awaiting admin approval/).waitFor();
    assert.equal(await p.isVisible('#calculator'),false);
    console.log('Actual driver and admin applications signed in and remained signed in after reload, guest application and pending state verified against isolated Firebase emulators.');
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
