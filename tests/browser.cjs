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
        `const db=initializeFirestore(app,{experimentalForceLongPolling:true});connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});connectFirestoreEmulator(db,'127.0.0.1',8787);return {auth,db}`,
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
    if (process.env.CD_TEST_CACHE)
      await p.screenshot({ path: process.env.CD_TEST_CACHE + '/login.png' });
    await p.click('#switchAuth');

    await signIn(p, email);
    await p.waitForSelector('#verifyAgain');
    assert.equal(await p.isVisible('#calculator'), false);
    await verify(email);
    await p.click('#refreshAccount');
    await request(db+'usernames/alice',{fields:{uid:{stringValue:'test-reservation'}}},'PATCH');
    await p.waitForSelector('#panel-profile');
    assert.ok(!(await p.isVisible('#calculator')));
    await p.locator('.profile-v25-edit > summary').click();
    await p.fill('#profileUsername', 'Alice');
    await p.getByRole('button',{name:'Save username'}).click();
    await p.getByText(/Username unavailable/).waitFor();
    const username = 'dia' + run;
    await p.fill('#profileUsername', username);
    await p.getByRole('button',{name:'Save username'}).click();
    await p.getByText(/Username saved/).waitFor();
    await p.click('#applyDriver');
    await p.fill('#profileName', 'Dia Thomas');
    await p.fill('#profilePhone', '9876543210');
    await p.fill('#address', '123 Sample Street, Kochi');
    await p.fill('#onboardingCurrentAddress', '456 Current Street, Kozhikode');
    for (const key of ['portrait', 'front', 'back']) await p.setInputFiles('#' + key, 'icon-512.png');
    if (process.env.CD_TEST_CACHE)
      await p.screenshot({ path: process.env.CD_TEST_CACHE + '/onboarding.png', fullPage: true });
    await p.locator('#complete button[type=submit],#complete button.primary').first().click();
    await p.getByText(/Awaiting admin approval/).waitFor();
    assert.ok(!(await p.isVisible('#calculator')));
    assert.ok(!(await p.isVisible('#driverChat')));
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
    a.on('dialog', (d) => d.type() === 'prompt' ? d.accept('DELETE') : d.accept());
    await a.fill('#search', username);
    await a.locator('#drivers .driverLink').click();
    await a.getByRole('button',{name:'Inspect licence and profile'}).click();
    await a.waitForSelector('#identity img');
    assert.equal(await a.locator('#identity img').count(),3);
    await a.getByRole('button',{name:'Approve driver',exact:true}).click();
    await p.waitForSelector('#calculator');
    await p.click('#tab-profile');
    await p.locator('.profile-v25-edit > summary').click();
    await p.click('#manage summary');
    await p.fill('#managePhone','9876543211');
    await p.getByRole('button',{name:'Save profile'}).click();
    await p.getByText('Profile saved.').waitFor();
    await p.click('#tab-ride');
    await p.click('#dutyToggle');
    await p.click('#consent [value="skip"]');
    await a.getByText(/Ready for trip/).first().waitFor();
    await a.getByRole('button',{name:'Open private chat'}).click();
    await a.locator('#driverChat textarea').fill('Synthetic admin message');
    await a.locator('#driverChat button').click();
    await p.getByText('New private message from Admin.').waitFor();
    await p.click('#tab-chat');
    await p.locator('#driverChat').getByText('Synthetic admin message').waitFor();
    await p.locator('#driverChat textarea').fill('Synthetic driver reply');
    await p.locator('#driverChat button').click();
    await a.getByText('New private driver message.').waitFor();
    await a.locator('#driverChat').getByText('Synthetic driver reply').waitFor();
    await p.evaluate(() => (navigator.geolocation.getCurrentPosition = (_, fail) => fail({ code: 1 })));
    await p.click('#tab-ride');
    await p.click('#gpsEnable');
    await p.click('#consent [value="allow"]');
    await p.getByText(/Turn on Location Services/).first().waitFor();
    await p.reload();
    await p.waitForSelector('#calculator');
    await p.click('#tab-ride');
    await p.click('#dutyToggle');
    await p.click('#consent [value="allow"]');
    await p.waitForFunction(() => document.querySelector('#gps').textContent.includes('Location shared at'));
    await a.locator('#driverDetails a.back').click();
    console.log('Registration and verification OK');
    await p.click('#tab-finance');
    await p.fill('#amount', '730');
    await p.click('.entry button');
    await p.fill('#amount', '300');
    assert.equal(await p.textContent('#result'), '₹120.90');
    await p.click('.chip button');
    assert.equal(await p.textContent('#result'), '₹32.50');
    await p.click('#reset');
    assert.equal(await p.textContent('#result'), '₹0.00');
    await p.fill('#amount', '730 + 300');
    const direct = p.waitForRequest('https://wa.me/**');
    await p.click('#wa1');
    const url = new URL((await direct).url());
    assert.equal(url.pathname, '/919388813777');
    assert.match(url.searchParams.get('text'), /\*TOTAL = ₹120.90\*/);
    assert.ok(url.searchParams.get('text').includes('@' + username));
    assert.match(url.searchParams.get('text'), /Ref: CD[0-9]{8}$/);
    const id = (await request(db + 'usernames/' + username, undefined, 'GET')).fields.uid.stringValue;
    const records = await request(db + 'calculations', undefined, 'GET');
    const rec = records.documents.find((r) => r.fields.uid.stringValue === id);
    assert.equal(rec.fields.status.stringValue, 'pending');
    const code = 'CD' + rec.fields.number.integerValue.padStart(8, '0');
    assert.ok(url.searchParams.get('text').endsWith('Ref: ' + code));
    console.log('Calculation and direct WhatsApp handoff with username OK');
    await p.click('#past summary');
    await p.getByText('Pending', { exact: true }).waitFor();
    if (process.env.CD_TEST_CACHE)
      await p.screenshot({ path: process.env.CD_TEST_CACHE + '/driver.png', fullPage: true });
    assert.ok(await p.isVisible('#calculator'));
    const scopes = await p.evaluate(async () =>
      (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope).sort(),
    );
    assert.deepEqual(scopes, [src, src + 'admin/']);
    console.log('Isolated sessions, admin denial, scopes OK');

    assert.ok(!(await a.isVisible('#report')));
    assert.equal(await a.locator('#records .record').count(), 0);
    await a.click('#showHistory');
    await a.waitForSelector('#records .record');
    assert.equal(await a.inputValue('#period'), 'day');
    assert.equal(await a.inputValue('#driver'), '');
    assert.ok(!(await a.isVisible('#overview')));
    await a.click('#backHistory');
    await a.waitForSelector('#overview');
    assert.equal(await a.locator('#records .record').count(), 0);
    await a.fill('#search', username);
    await a.locator('#drivers .badge').filter({hasText:'Ready for trip'}).waitFor();
    await a.locator('#adminDock a[href="#find"]').click();
    await a.waitForSelector('#map .driver-pin');
    await a.locator('#adminDock a[href="#drivers"]').click();
    if (process.env.CD_TEST_CACHE)
      await a.screenshot({ path: process.env.CD_TEST_CACHE + '/admin.png', fullPage: true });
    await a.locator('#drivers .driverLink').click();
    await a.getByRole('button',{name:'Inspect licence and profile'}).click();
    await a.waitForSelector('#identity img');
    assert.equal(await a.locator('#identity img').count(), 3);
    assert.ok(a.url().includes('#driver/'));
    await a.getByText(/123 Sample Street/).waitFor();
    if (process.env.CD_TEST_CACHE)
      await a.screenshot({ path: process.env.CD_TEST_CACHE + '/details.png', fullPage: true });
    assert.ok(!(await a.isVisible('#report')));
    await a.locator('#contact').getByText('History').click();
    await a.locator('#records').getByText('₹120.90', { exact: true }).waitFor();
    assert.equal(await a.inputValue('#driver'), id);
    assert.equal(await a.locator('#records .record').count(), 1);
    await a.locator('#records').getByText('Mark paid').click();
    await p.getByText('Paid', { exact: true }).waitFor();
    await a.selectOption('#period', 'day');
    await a.selectOption('#basis', 'paidAt');
    await a.locator('#records').getByText('Mark pending').waitFor();
    if (process.env.CD_TEST_CACHE)
      await a.screenshot({ path: process.env.CD_TEST_CACHE + '/history.png', fullPage: true });
    const download = a.waitForEvent('download');
    await a.click('#export');
    const xlsx = await download;
    assert.match(xlsx.suggestedFilename(), /^CD-Payments-.*\.xlsx$/);
    const data = fs.readFileSync(await xlsx.path());
    assert.equal(data.subarray(0, 2).toString(), 'PK');
    assert.ok(data.includes('Dia Thomas'));
    assert.ok(data.includes(code));
    if (process.env.CD_TEST_CACHE) fs.writeFileSync(process.env.CD_TEST_CACHE + '/report.xlsx', data);
    await a.selectOption('#basis', 'createdAt');
    await a.locator('#records').getByText('Mark pending').click();
    await p.getByText('Pending', { exact: true }).waitFor();
    await a.click('#backHistory');
    await a.waitForSelector('#contact');
    console.log('Separate dashboard and driver history, payment dates and Excel OK');
    await a.getByRole('button',{name:'Lock profile edits'}).click();
    await p.click('#tab-profile');
    await p.locator('.profile-v25-edit > summary').click();
    await p.getByText(/locked/i).first().waitFor();
    assert.equal(await p.locator('#profileUsername').isDisabled(),true);
    await a.getByRole('button',{name:'Unlock profile edits'}).click();
    await a.locator('#contact').getByText('Block', { exact: true }).click();
    await p.getByText(/Account blocked/).waitFor();
    await a.locator('#contact').getByText('Unblock', { exact: true }).click();
    await p.waitForSelector('#calculator');
    await p.click('#tab-ride');
    await p.click('#dutyToggle');
    await p.click('#consent [value="allow"]');
    await p.waitForFunction(() => document.querySelector('#gps').textContent.includes('Location shared at'));
    await p.click('#tab-profile');
    await p.click('#logout');
    await p.waitForSelector('#email');
    assert.equal(
      (await fetch(db + 'locations/' + id, { headers: { Authorization: 'Bearer owner' } })).status,
      404,
    );
    await p.fill('#email', email);
    await p.click('#forgot');
    await p.getByText('If the email is registered, check its inbox for a reset link.').waitFor();
    assert.ok(
      (await (await fetch(codes)).json()).oobCodes.some(
        (c) => c.email === email && c.requestType === 'PASSWORD_RESET',
      ),
    );
    await signIn(p, username.toUpperCase());
    await p.waitForSelector('#calculator');
    await a.getByRole('button',{name:'Delete driver',exact:true}).click();
    await a.waitForURL(/#overview$/,{timeout:20000});
    await p.bringToFront();
    await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    const deleted = await request(db+'drivers/'+id,undefined,'GET');
    assert.equal(deleted.fields.status.stringValue,'deleted');
    console.log('Backend deletion tombstone verified');
    // Reopen as the existing device may have a disconnected watch after sign-out/re-login.
    await p.reload();
    await p.getByText(/Driver profile removed/).waitFor({timeout:25000});
    assert.ok(!(await p.isVisible('#calculator')));
    assert.ok(!(await p.isVisible('#driverChat')));
    console.log('Username login, profile approval, private chat, and profile removal OK');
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
    const persistent=await ctx.newPage();
    await persistent.goto(src+'admin/');
    try{await persistent.waitForSelector('#dashboard',{timeout:25000});console.log('Admin survives reopening in a new tab');}finally{await persistent.close();}
    await a.locator('#adminDock a[href="#profile"]').click();
    await a.waitForSelector('#adminInviteForm');
    const invitedEmail='invited'+run+'@example.org',invitedUsername='ops'+run;
    await a.fill('#inviteEmail',invitedEmail);
    await a.fill('#inviteUsername',invitedUsername);
    await a.getByRole('button',{name:'Save invitation'}).click();
    await a.getByText('Invitation for @'+invitedUsername).waitFor();
    const inviteContext=await b.newContext();
    try{
      const invitePage=await inviteContext.newPage();
      await inviteContext.route('https://**/*',async route=>{
        const url=route.request().url();
        if(url.startsWith('https://www.gstatic.com/firebasejs/')||url.startsWith('https://unpkg.com/leaflet@')){
          if(!process.env.CD_TEST_CACHE)return route.continue();
          return route.fulfill({path:process.env.CD_TEST_CACHE+'/'+url.slice(8).replaceAll('/','_'),headers:{'access-control-allow-origin':'*'},contentType:url.endsWith('css')?'text/css':'application/javascript'});
        }return route.abort();
      });
      invitePage.setDefaultTimeout(18000);
      await invitePage.goto(src+'admin/');
      await invitePage.getByRole('button',{name:'Accept admin invitation'}).click();
      await signIn(invitePage,invitedEmail);
      await invitePage.waitForSelector('#verifyAgain');
      await verify(invitedEmail);
      await invitePage.click('#refreshAccount');
      await invitePage.waitForSelector('#dashboard');
      await a.getByText('@'+invitedUsername,{exact:true}).waitFor();
      assert.equal(await invitePage.getByText(ops,{exact:true}).count(),0);
      await a.getByRole('button',{name:'Remove admin',exact:true}).click();
      await a.getByRole('button',{name:'Remove admin',exact:true}).waitFor({state:'hidden'});
      const inviteAuth=await request('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake',{email:invitedEmail,password,returnSecureToken:true});
      let revoked=false;for(let i=0;i<10;i++){const res=await fetch(db+'admins/'+inviteAuth.localId,{headers:{Authorization:'Bearer owner'}});if(res.status===404){revoked=true;break;}await new Promise(r=>setTimeout(r,150));}assert.ok(revoked,'admin role removed in database');
      await invitePage.reload();
      await invitePage.getByText('Administrator access required.').waitFor({timeout:25000});
      console.log('Verified admin invitation and revocation OK');
    }finally{await inviteContext.close();}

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
