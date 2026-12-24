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
    if (process.env.CD_TEST_CACHE)
      await p.screenshot({ path: process.env.CD_TEST_CACHE + '/login.png' });
    await p.click('#switchAuth');

    await signIn(p, email);
    await p.waitForSelector('#guestWelcome');
    assert.equal(await p.isVisible('#complete'),false);
    await p.click('#guestApply');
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
    await p.locator('#optionalDocs summary').click();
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
    await a.locator('.cd-settings-intro').getByRole('button',{name:'Enable device alerts',exact:true}).click();
    await a.locator('.cd-settings-intro [role=status]').filter({hasText:/Device alerts (?:enabled|were not enabled)/}).waitFor();
    console.log('Browser permission:',await a.evaluate(()=>Notification.permission),await a.locator('.cd-settings-intro [role=status]').textContent());
    await dismissSetup(a);
    await a.waitForSelector('#fleet');
    a.on('dialog', (d) => d.type() === 'prompt' ? d.accept(d.message().includes('reversing')?'Corrected duplicate':'DELETE') : d.accept());
    await a.fill('#search', username);
    await a.locator('#drivers .driverLink').click();
    await a.getByRole('button',{name:'Review driver profile'}).click();
    await a.waitForSelector('#identity img');
    assert.equal(await a.locator('#identity img').count(),3);
    await a.getByRole('button',{name:'Approve driver',exact:true}).click();
    await p.waitForSelector('#calculator');
    assert.equal(await p.locator('.cd-settings-intro').getByRole('button',{name:'Allow location permission'}).count(),0);
    const uidForSetup=(await request(db+'usernames/'+username,undefined,'GET')).fields.uid.stringValue;
    for(const col of ['locations','availability'])assert.equal((await fetch(db+col+'/'+uidForSetup,{headers:{Authorization:'Bearer owner'}})).status,404);
    await dismissSetup(p);
    await p.click('#tab-profile');
    await p.locator('.profile-v25-edit > summary').click();
    await p.click('#manage summary');
    await p.fill('#managePhone','9876543211');
    await p.getByRole('button',{name:'Save profile'}).click();
    await p.getByText('Profile saved.').waitFor();
    await p.click('#tab-ride');
    await p.click('#dutyToggle');
    await p.waitForFunction(()=>document.querySelector('#gps').textContent.includes('Location shared at'));
    await a.locator('#contact').getByText('Ready for trip',{exact:true}).waitFor();
    await a.locator('#adminDock a[href="#home"]').click();
    await a.locator('#showTrips').click();
    await a.locator('#adminTrips select[name=driver]').selectOption(uidForSetup);
    await a.locator('#adminTrips input[name=customerPhone]').fill('9876543210');
    await a.locator('#adminTrips input[name=pickup]').fill('Synthetic pickup');
    await a.locator('#adminTrips input[name=dropoff]').fill('Synthetic destination');
    await a.locator('#adminTrips input[name=amount]').fill('850.25');
    await p.click('#tab-finance');
    assert.equal(await a.locator('#adminTrips .trip-filter').evaluate(e=>e.open),false);
    await a.locator('#adminTrips').getByRole('button',{name:'Offer trip'}).click();
    await p.locator('#tripOfferBanner').waitFor();await p.locator('#tripOfferBanner').click();
    await p.locator('#driverTrips').getByText('Pickup: Synthetic pickup').waitFor();
    await p.locator('#driverTrips').getByRole('button',{name:'Accept',exact:true}).click();
    await a.locator('#adminTrips').getByRole('button',{name:'Track on map'}).waitFor();
    await a.locator('#adminTrips').getByRole('button',{name:'Track on map'}).click();await a.locator('#findPanel').waitFor();
    assert.ok((await a.url()).includes('#find/'));await a.locator('#showTrips').click();
    await p.locator('#driverTrips').getByRole('button',{name:'Start trip',exact:true}).click();
    await p.locator('#driverTrips').getByRole('button',{name:'Complete trip',exact:true}).click();
    await a.locator('#adminTrips').getByRole('heading',{name:'Completed',exact:true}).waitFor();
    await a.locator('#adminTrips').getByText(/^Started:/).waitFor();await a.locator('#adminTrips').getByText(/^Ended:/).waitFor();
    await p.waitForFunction(()=>document.querySelector('#dutyToggle').textContent==='Ready for trip'&&!document.querySelector('#dutyToggle').disabled);
    await p.click('#dutyToggle');await p.waitForFunction(()=>document.querySelector('#gps').textContent.includes('Location shared at'));
    console.log('Trip assignment, acceptance, start and completion OK');
    await a.locator('#adminDock a[href="#drivers"]').click();
    await a.locator('#driverSectionNav a[href="#chat"]').click();
    await a.locator('#adminChatPage').getByRole('button',{name:/Dia Thomas/}).click();
    await a.locator('#driverChat textarea').fill('Synthetic admin message');
    await a.locator('#driverChat .chat-send').click();
    await p.getByText('New private message from Admin.').waitFor();
    await p.click('#tab-chat');
    await p.locator('#driverChat').getByText('Synthetic admin message').waitFor();
    assert.equal(await p.locator('#driverChat').getByRole('link',{name:'Call Call Drivers'}).getAttribute('href'),'tel:+919388813777');
    assert.equal(await a.locator('#driverChat .chat-call').count(),0);
    await p.locator('#driverChat textarea').fill('Synthetic driver reply');
    await p.locator('#driverChat .chat-send').click();
    await a.getByText('New private driver message.').waitFor();
    await a.locator('#driverChat').getByText('Synthetic driver reply').waitFor();
    await p.locator('#driverChat input[type=file]').setInputFiles('icon-512.png');
    await p.locator('#driverChat').getByRole('button',{name:'Send photo'}).click();
    await a.locator('#driverChat').getByRole('button',{name:'Enlarge chat photo'}).click();
    await a.locator('#driverChat .chat-media-view-content img').waitFor();
    await a.locator('#driverChat').getByRole('button',{name:'Close attachment'}).click();
    await p.locator('#driverChat').getByRole('button',{name:'Record voice'}).click();
    await p.locator('#driverChat').getByRole('button',{name:'Stop recording'}).waitFor();
    await p.waitForTimeout(900);
    await p.locator('#driverChat').getByRole('button',{name:'Stop recording'}).click();
    await p.locator('#driverChat').getByRole('button',{name:'Send voice note'}).click();
    await a.locator('#driverChat').getByRole('button',{name:'Load voice note'}).click();
    await a.locator('#driverChat .chat-media-view-content audio').waitFor();
    await a.locator('#driverChat').getByRole('button',{name:'Close attachment'}).click();
    console.log('Photo attachment, synthetic voice note and lazy playback verified');
    // Full-screen view covers viewport and returns using the in-chat Back control.
    for(const page of [p,a]){
      const bounds=await page.locator('#driverChat').boundingBox();
      assert.ok(bounds.width>=374&&bounds.height>=819);
      const dock=page===p?'#driverTabs':'#adminDock';
      assert.ok(await page.locator('#driverChat '+dock).isVisible());
      const navBounds=await page.locator(dock).boundingBox();
      const composer=await page.locator('#driverChat .chat-form').boundingBox();
      assert.ok(composer.y+composer.height<=navBounds.y+2);
      if(process.env.CD_TEST_CACHE)await page.screenshot({path:process.env.CD_TEST_CACHE+(page===p?'/driver-chat.png':'/admin-chat.png')});
      await page.locator('#driverChat').getByRole('button',{name:'Back from chat'}).click();
    }
    await p.evaluate(() => (navigator.geolocation.getCurrentPosition = (_, fail) => fail({ code: 1 })));
    await p.click('#tab-ride');
    await p.click('#dutyToggle');
    await p.getByText('Off duty',{exact:true}).waitFor();
    await p.click('#dutyToggle');
    await p.getByText(/Turn on Location Services/).first().waitFor();
    await p.reload();
    await p.waitForSelector('#calculator');
    await p.click('#tab-ride');
    await p.click('#dutyToggle');
    // Ready itself requests or reuses the OS location grant.
    assert.equal(await p.getByRole('button',{name:'Enable location',exact:true}).isVisible(),false);
    await p.waitForFunction(() => document.querySelector('#gps').textContent.includes('Location shared at'));
    await a.locator('#adminDock a[href="#home"]').click();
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
    assert.match(url.searchParams.get('text'), /Ref: CD[0-9]{8}_\n/);
    const id = (await request(db + 'usernames/' + username, undefined, 'GET')).fields.uid.stringValue;
    const records = await request(db + 'calculations', undefined, 'GET');
    const rec = records.documents.find((r) => r.fields.uid.stringValue === id);
    assert.equal(rec.fields.status.stringValue, 'pending');
    const code = 'CD' + rec.fields.number.integerValue.padStart(8, '0');
    assert.ok(url.searchParams.get('text').includes('Ref: ' + code + '_\n'));
    console.log('Calculation and direct WhatsApp handoff with username OK');
    await p.click('#past summary');
    await p.getByText('Pending', { exact: true }).waitFor();
    const retryLink=p.locator('#history .receipt-reopen').first();
    assert.equal(await retryLink.getAttribute('href'),url.href);
    assert.equal((await request(db + 'calculations', undefined, 'GET')).documents.filter(r=>r.fields.uid.stringValue===id).length,1);
    if (process.env.CD_TEST_CACHE)
      await p.screenshot({ path: process.env.CD_TEST_CACHE + '/driver.png', fullPage: true });
    assert.ok(await p.isVisible('#calculator'));
    const scopes = await p.evaluate(async () =>
      (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope).sort(),
    );
    assert.deepEqual(scopes, [src, src + 'admin/']);
    console.log('Isolated sessions, admin denial, scopes OK');

    assert.ok(!(await a.isVisible('#report')));
    assert.equal(await a.locator('#records .finance-entry').count(), 0);
    await a.click('#showHistory');
    await a.waitForSelector('#records .finance-entry');
    assert.equal(await a.inputValue('#period'), 'day');
    assert.equal(await a.inputValue('#driver'), '');
    assert.ok(!(await a.isVisible('#overview')));
    await a.click('#backHistory');
    await a.waitForSelector('#fleet');
    await a.waitForSelector('#overview');
    assert.equal(await a.locator('#records .finance-entry').count(), 0);
    await a.fill('#search', username);
    await a.locator('#drivers .badge').filter({hasText:'Ready for trip'}).waitFor();
    await a.locator('#adminDock a[href="#drivers"]').click();
    await a.waitForSelector('#map .driver-pin');
    await a.locator('#adminDock a[href="#home"]').click();
    if (process.env.CD_TEST_CACHE)
      await a.screenshot({ path: process.env.CD_TEST_CACHE + '/admin.png', fullPage: true });
    await a.locator('#drivers .driverLink').click();
    await a.getByRole('button',{name:'Review driver profile'}).click();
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
    assert.equal(await a.locator('#records .finance-entry').count(), 1);
    await a.locator('#records .finance-entry summary').click();
    await a.locator('#records').getByText('Mark paid').click();
    await p.getByText('Paid', { exact: true }).waitFor();
    await a.locator('#records').getByRole('button',{name:'Payment audit / receipt'}).click();
    await a.getByText('Audit matches recorded status and amount.').waitFor();
    await a.getByRole('dialog',{name:'Payment audit'}).getByRole('button',{name:'Close'}).click();
    const receiptDownload=p.waitForEvent('download');
    await p.locator('#history').getByRole('button',{name:'Download receipt'}).click();
    assert.match((await receiptDownload).suggestedFilename(),/^CD[0-9]{8}-receipt.txt$/);
    await a.locator('#financeFilters > summary').click();
    await a.selectOption('#period', 'day');
    await a.selectOption('#basis', 'paidAt');
    await a.locator('#records .finance-entry summary').waitFor();
    await a.locator('#records').getByText('+₹120.90', {exact:true}).waitFor();
    await a.selectOption('#financeFilterStatus','pending');
    assert.equal(await a.locator('#records .finance-entry').count(),0);
    assert.equal(await a.locator('#export').isDisabled(),true);
    await a.selectOption('#financeFilterStatus','paid');
    await a.fill('#financeSearch',code);
    await a.locator('#records').getByText('+₹120.90', {exact:true}).waitFor();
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
    await a.fill('#financeSearch','');
    await a.selectOption('#financeFilterStatus','');
    await a.selectOption('#basis', 'createdAt');
    await a.selectOption('#financeSort','largest');
    assert.equal(await a.locator('#report').evaluate(e=>Array.from(e.children).findIndex(x=>x.id==='records')<Array.from(e.children).findIndex(x=>x.classList.contains('finance-controls'))),true);
    await a.selectOption('#period','custom');
    await a.fill('#date',new Date(Date.now()+19800000).toISOString().slice(0,10));
    await a.fill('#endDate',new Date(Date.now()+19800000).toISOString().slice(0,10));
    await a.locator('#records .finance-entry summary').click();
    await a.locator('#records').getByText('Mark pending').click();
    await p.getByText('Pending', { exact: true }).waitFor();
    await a.click('#backHistory');
    await a.waitForSelector('#contact');
    await a.click('#openSettings');
    await a.getByRole('heading',{name:'Settings',exact:true}).waitFor();
    await a.locator('#adminDataManagement > summary').click();
    await a.getByRole('button',{name:'Download encrypted backup',exact:true}).click();
    const box=a.locator('dialog.cd-settings-intro').filter({hasText:'Encrypted operational backup'});
    await box.getByLabel('Admin password').fill(password);
    await box.getByLabel('New backup passphrase (12+ characters)').fill('synthetic-test-backup-passphrase');
    await box.getByLabel('Repeat backup passphrase').fill('synthetic-test-backup-passphrase');
    const archive=a.waitForEvent('download',{timeout:30000});await box.getByRole('button',{name:'Encrypt and download'}).click();
    const archiveFile=await archive;assert.match(archiveFile.suggestedFilename(),/\.cdbackup$/);
    const {decrypt}=require('../functions/local-backup');const payload=JSON.parse(decrypt(fs.readFileSync(await archiveFile.path()),'synthetic-test-backup-passphrase'));
    assert.equal(payload.project,'demo-cd');assert.ok(payload.documents.some(r=>r.path==='drivers/'+id));assert.ok(payload.documents.some(r=>r.path.startsWith('paymentAudit/')));assert.ok(payload.documents.some(r=>r.path.startsWith('trips/')));assert.ok(!payload.documents.some(r=>r.path.startsWith('admins/')));
    console.log('Manual encrypted backup downloaded and decrypted OK');
    const contactDownload=a.waitForEvent('download');
    await a.click('#contactsVcf');
    const contactFile=await contactDownload;
    assert.match(contactFile.suggestedFilename(),/\.vcf$/);
    const contactText=fs.readFileSync(await contactFile.path(),'utf8');
    assert.ok(contactText.includes('FN:Dia Thomas'));
    assert.ok(contactText.includes('TEL;TYPE=CELL:+919876543211'));
    assert.ok(!contactText.includes(email));
    await a.getByRole('button',{name:'Back to app pages',exact:true}).click();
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
    await p.waitForFunction(() => document.querySelector('#gps').textContent.includes('Location shared at'),{},{timeout:30000});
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
    await a.waitForURL(/#home$/,{timeout:20000});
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
      await page.click('#openSettings');
      await page.selectOption('#theme','light');
      if(process.env.CD_TEST_CACHE)await page.screenshot({path:process.env.CD_TEST_CACHE+(page===p?'/driver-settings.png':'/admin-settings.png')});
      await page.getByRole('button',{name:page===a?'Back to app pages':'Done',exact:true}).click();
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
    }
    console.log('Theme and viewport tests OK');
    const persistent=await ctx.newPage();
    await persistent.goto(src+'admin/');
    try{await persistent.waitForSelector('#dashboard',{timeout:25000});console.log('Admin survives reopening in a new tab');}finally{await persistent.close();}
    await a.click('#openSettings');
    await a.getByRole('button',{name:/^Profile Settings/}).click();
    await a.waitForSelector('#adminInviteForm');
    assert.ok(await a.isVisible('#logout'));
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
      await dismissSetup(invitePage);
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
    // Irreversible reset UI is tested only against the isolated demo emulator.
    await p.close();
    await a.click('#openSettings');
    await a.locator('#adminDangerZone > summary').click();
    await a.getByRole('button',{name:'Clear customer data',exact:true}).click();
    let resetDialog=a.locator('.cd-reset-confirm');
    await resetDialog.locator('input[type=text]').fill('CLEAR CUSTOMER DATA');
    await resetDialog.locator('input[type=password]').fill(password);
    await resetDialog.getByRole('button',{name:'Permanently clear'}).click();
    await a.getByText(/Reset completed/).waitFor({timeout:25000});
    const readStatus=async path=>(await fetch(db+path,{headers:{Authorization:'Bearer owner'}})).status;
    assert.equal(await readStatus('calculations/'+rec.name.split('/').pop()),404);
    assert.equal(await readStatus('drivers/'+id),200);
    await a.getByRole('button',{name:'Clear all data',exact:true}).click();
    resetDialog=a.locator('.cd-reset-confirm');
    await resetDialog.locator('input[type=text]').fill('CLEAR ALL DATA');
    await resetDialog.locator('input[type=password]').fill(password);
    await resetDialog.getByRole('button',{name:'Permanently clear'}).click();
    await a.getByText(/Reset completed/).waitFor({timeout:25000});
    assert.equal(await readStatus('drivers/'+id),404);
    assert.equal(await readStatus('usernames/'+username),404);
    assert.equal(await readStatus('admins/'+acct.localId),200);
    assert.equal(await readStatus('counters/calculations'),200);
    assert.equal(await readStatus('maintenance/dataReset'),404);
    await a.getByRole('button',{name:'Back to app pages',exact:true}).click();
    console.log('Original-admin authenticated data reset controls and scope OK');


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
