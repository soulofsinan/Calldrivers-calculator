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
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  const ctx = await b.newContext({
    viewport: { width: 375, height: 820 },
    geolocation: { latitude: 10.12, longitude: 76.33, accuracy: 7 },
    permissions: ['geolocation','notifications'],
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
    const acct=await request(endpoint+'signUp?key=fake',{email:ops,password,emailVerified:true,returnSecureToken:true});
    await request(db+'admins/'+acct.localId,{fields:{role:{stringValue:'admin'}}},'PATCH');
    await request(db+'drivers/synthetic',{fields:{status:{stringValue:'guest'},email:{stringValue:'synthetic@example.org'}}},'PATCH');
    await request(db+'calculations/cd-1',{fields:{uid:{stringValue:'synthetic'},number:{integerValue:'1'},amounts:{arrayValue:{values:[{integerValue:'58000'}]}},status:{stringValue:'pending'},createdAt:{timestampValue:new Date().toISOString()}}},'PATCH');
    await request(db+'counters/calculations',{fields:{number:{integerValue:'1'}}},'PATCH');
    await request(db+'trips/synthetic-trip',{fields:{driverUid:{stringValue:'synthetic'},createdBy:{stringValue:acct.localId},customerPhone:{stringValue:'9876543210'},pickup:{stringValue:'Demo pickup'},dropoff:{stringValue:'Demo dropoff'},amountPaise:{integerValue:'85025'},amountNotes:{stringValue:'Cash'},notes:{stringValue:'Synthetic test'},status:{stringValue:'offered'},createdAt:{timestampValue:new Date().toISOString()},updatedAt:{timestampValue:new Date().toISOString()}}},'PATCH');
    await request(db+'tripAssignments/synthetic',{fields:{tripId:{stringValue:'synthetic-trip'}}},'PATCH');
    await request(db+'paymentAudit/synthetic-audit',{fields:{calculationId:{stringValue:'cd-1'},driverUid:{stringValue:'synthetic'},number:{integerValue:'1'},amountPaise:{integerValue:'6890'},status:{stringValue:'paid'},previousStatus:{stringValue:'pending'},changedAt:{timestampValue:new Date().toISOString()},adminUid:{stringValue:acct.localId},note:{stringValue:'Demo audit'}}},'PATCH');
    await a.goto(src+'admin/');
    await a.waitForSelector('#authForm');
    await signIn(a,ops);
    await a.waitForSelector('#dashboard');await dismissSetup(a);
    await a.click('#openSettings');
    await a.locator('#adminDataManagement > summary').click();
    a.once('dialog',dialog=>dialog.accept());
    const customerDownload=a.waitForEvent('download',{timeout:30000});
    await a.getByRole('button',{name:'Export customer data (.csv)',exact:true}).click();
    const customerFile=await customerDownload,customerCSV=fs.readFileSync(await customerFile.path(),'utf8');
    assert.match(customerCSV,/Demo pickup/);assert.match(customerCSV,/9876543210/);assert.match(customerCSV,/850\.25/);assert.match(customerCSV,/CD00000001/);assert.match(customerCSV,/Demo audit/);assert.doesNotMatch(customerCSV,/synthetic@example.org/);
    console.log('Private customer trip, calculation and audit CSV downloaded.');
    await a.getByRole('button',{name:'Download encrypted backup',exact:true}).click();
    const backupDialog=a.locator('dialog.cd-settings-intro').filter({hasText:'Encrypted operational backup'});
    await backupDialog.getByLabel('Admin password').fill(password);
    await backupDialog.getByLabel('New backup passphrase (12+ characters)').fill('synthetic-test-backup-passphrase');
    await backupDialog.getByLabel('Repeat backup passphrase').fill('synthetic-test-backup-passphrase');
    const archive=a.waitForEvent('download',{timeout:30000});
    await backupDialog.getByRole('button',{name:'Encrypt and download'}).click();
    const file=await archive;
    const data=JSON.parse(require('../functions/local-backup').decrypt(fs.readFileSync(await file.path()),'synthetic-test-backup-passphrase'));
    assert.equal(data.project,'demo-cd');assert.ok(data.documents.some(x=>x.path==='drivers/synthetic'));assert.ok(data.documents.some(x=>x.path==='calculations/cd-1'));assert.ok(!data.documents.some(x=>x.path.startsWith('admins/')));
    assert.equal((await fetch(db+'maintenance/dataReset',{headers:{Authorization:'Bearer owner'}})).status,404);
    console.log('Free-plan encrypted backup downloaded and decrypted, lease released.');
    await a.locator('#adminDangerZone > summary').click();
    await a.getByRole('button',{name:'Clear customer data',exact:true}).click();
    let dialog=a.locator('.cd-reset-confirm');
    await dialog.locator('input[type=text]').fill('CLEAR CUSTOMER DATA');
    await dialog.locator('input[type=password]').fill(password);
    await dialog.getByRole('button',{name:'Permanently clear'}).click();
    try{await a.getByText(/Reset completed/).waitFor({timeout:18000})}catch(e){console.log('Reset dialog:',await dialog.innerText().catch(()=>''));console.log('Reset zone:',await a.locator('.cd-reset-zone').innerText().catch(()=>''));console.log('marker',(await fetch(db+'maintenance/dataReset',{headers:{Authorization:'Bearer owner'}})).status);throw e}
    const readStatus=async path=>(await fetch(db+path,{headers:{Authorization:'Bearer owner'}})).status;
    assert.equal(await readStatus('calculations/cd-1'),404);assert.equal(await readStatus('trips/synthetic-trip'),404);assert.equal(await readStatus('tripAssignments/synthetic'),404);assert.equal(await readStatus('paymentAudit/synthetic-audit'),404);assert.equal(await readStatus('drivers/synthetic'),200);
    await a.getByRole('button',{name:'Clear all data',exact:true}).click();
    dialog=a.locator('.cd-reset-confirm');
    await dialog.locator('input[type=text]').fill('CLEAR ALL DATA');
    await dialog.locator('input[type=password]').fill(password);
    await dialog.getByRole('button',{name:'Permanently clear'}).click();
    try{await a.getByText(/Reset completed/).waitFor({timeout:18000})}catch(e){console.log('Reset dialog:',await dialog.innerText().catch(()=>''));console.log('Reset zone:',await a.locator('.cd-reset-zone').innerText().catch(()=>''));console.log('marker',(await fetch(db+'maintenance/dataReset',{headers:{Authorization:'Bearer owner'}})).status);throw e}
    assert.equal(await readStatus('drivers/synthetic'),404);assert.equal(await readStatus('admins/'+acct.localId),200);assert.equal(await readStatus('counters/calculations'),200);assert.equal(await readStatus('maintenance/dataReset'),404);
    console.log('Both protected reset buttons passed against demo Firebase');
  } catch (e) {
    for (const page of [p, a]) {if(page.isClosed())continue;console.log((await page.locator('body').innerText()).slice(0, 900));console.log('Setup:',await page.locator('.cd-settings-intro').textContent().catch(()=>''));}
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
