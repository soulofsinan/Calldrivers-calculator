// Uses only local Auth/Firestore emulators and a local static preview.
const {chromium}=require('playwright'), fs=require('node:fs'), http=require('node:http'), assert=require('node:assert/strict');
const prefix='/Calldrivers-calculator/', origin='http://127.0.0.1:4582', project='demo-cd';
const authBase='http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:';
const firestore='http://127.0.0.1:8787/v1/projects/'+project+'/databases/(default)/documents/';
const repo={html:'text/html',css:'text/css',js:'application/javascript',webmanifest:'application/manifest+json',png:'image/png',webp:'image/webp',svg:'image/svg+xml'};
const client='https://www.gstatic.com/firebasejs/13.5.1/';
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,origin);
  let file=url.pathname.slice(prefix.length);
  if(!file||file.endsWith('/'))file+='index.html';
  if(!url.pathname.startsWith(prefix)||!/^(admin\/)?[a-zA-Z0-9_.-]+$/.test(file)||!fs.existsSync(file)){
    res.writeHead(404);return res.end();
  }
  res.setHeader('Content-Type',repo[file.split('.').pop()]||'text/plain');
  let body=fs.readFileSync(file);
  if(file==='firebase.js'){
    body=body.toString().replaceAll('call-drivers-app',project)
      .replace("const auth=initializeAuth(app,{persistence:inMemoryPersistence});","const auth=initializeAuth(app,{persistence:inMemoryPersistence});connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});")
      .replace('return { app, auth, db: getFirestore(app) };',"const db=initializeFirestore(app,{experimentalForceLongPolling:true});connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});connectFirestoreEmulator(db,'127.0.0.1',8787);return {app,auth,db};");
    assert.ok(body.includes('initializeFirestore(app'));
    assert.ok(body.includes('persistence:inMemoryPersistence});connectAuthEmulator'));
    body+="\nimport {connectAuthEmulator} from '"+client+"firebase-auth.js';import {connectFirestoreEmulator,initializeFirestore} from '"+client+"firebase-firestore.js';";
  }
  res.end(body);
});
async function mockOwner(url,data,method='POST'){
  const res=await fetch(url,{method,headers:{...(!data?.oobCode?{Authorization:'Bearer owner'}:{}),'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})});
  const json=await res.json();if(!res.ok)throw Error(JSON.stringify(json));return json;
}
async function setupPage(browser){
  const ctx=await browser.newContext({viewport:{width:390,height:740}});
  await ctx.route('https://**/*',async route=>{
    const url=route.request().url();
    if(url.startsWith(client)&&process.env.CD_TEST_CACHE){
      const path=process.env.CD_TEST_CACHE+'/'+url.slice(8).replaceAll('/','_');
      return route.fulfill({path,headers:{'access-control-allow-origin':'*'},contentType:'application/javascript'});
    }
    if(url.startsWith(client))return route.continue();
    return route.fulfill({status:204});
  });
  const page=await ctx.newPage();
  page.on('pageerror',error=>console.log('PAGE ERROR',String(error)));
  page.setDefaultTimeout(15000);
  return {ctx,page};
}
async function signIn(page,username,password){
  await page.locator('#email').fill(username);
  await page.locator('#password').fill(password);
  await page.locator('#authSubmit').click();
}
async function skipSetup(page){
  const later=page.locator('.cd-settings-intro').getByRole('button',{name:'Not now',exact:true});
  try{await later.waitFor({state:'visible',timeout:2500});await later.click();}catch{}
}
(async()=>{
  const seed=Date.now().toString(36);
  const adminMail='provision'+seed+'@example.test', adminPass=crypto.randomUUID(), username='cd'+seed;
  const admin=await mockOwner(authBase+'signUp?key=fake',{email:adminMail,password:adminPass,emailVerified:true,returnSecureToken:true});
  await mockOwner(firestore+'admins/'+admin.localId,{fields:{role:{stringValue:'admin'}}},'PATCH');
  await new Promise(resolve=>server.listen(4582,'127.0.0.1',resolve));
  let b;
  try{
    b=await chromium.launch({executablePath:process.env.CHROME_PATH});
    const {page:ops}=await setupPage(b);
    const opsUsername='ops'+seed;
    await ops.goto(origin+prefix+'admin/#profile');
    await ops.locator('#authForm').waitFor();
    await signIn(ops,adminMail,adminPass);
    await ops.locator('#dashboard').waitFor();
    await skipSetup(ops);
    await ops.locator('#adminAccountSettings > summary').click();
    await ops.locator('#adminUsername').fill(opsUsername);
    await ops.getByRole('button',{name:'Save username',exact:true}).click();
    await ops.getByText('Username saved. Use your email on a new device.',{exact:true}).waitFor();
    await ops.locator('#logout').click();
    await ops.locator('#authForm').waitFor();
    await signIn(ops,'@'+opsUsername,adminPass);
    await ops.locator('#dashboard').waitFor();
    await skipSetup(ops);
    await ops.locator('#adminDock a[href="#profile"]').click();
    await ops.locator('#adminManagedDrivers > summary').click();
    const form=ops.locator('#adminProvisionDriver');
    for(const [name,value] of Object.entries({username,password:'593218',name:'Demo Driver',phone:'9876543291',home:'15 Demo Home Road'}))
      await form.locator('[name="'+name+'"]').fill(value);
    await form.locator('[name="reviewed"]').check();
    await form.getByRole('button',{name:'Create approved driver'}).click();
    await form.getByRole('status').filter({hasText:'is ready'}).waitFor();
    assert.equal(await form.locator('[name="password"]').inputValue(),'');
    const lookup=await mockOwner(firestore+'provisionedLogins/'+username,undefined,'GET');
    assert.deepEqual(Object.keys(lookup.fields),['alias']);
    const alias=lookup.fields.alias.stringValue;
    assert.match(alias,/^d-[a-f0-9]{32}@drivers[.]calldrivers[.]invalid$/);
    const reservation=await mockOwner(firestore+'usernames/'+username,undefined,'GET');
    const uid=reservation.fields.uid.stringValue;
    assert.notEqual(uid,admin.localId);
    assert.equal(await ops.locator('#adminManagedDrivers').isVisible(),true);
    const driver=await setupPage(b); // separate browser context, no saved alias
    await driver.page.goto(origin+prefix);
    assert.equal(await driver.page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('cd-login:')).length),0);
    await signIn(driver.page,username,'593218');
    await driver.page.locator('#calculator').waitFor();
    await skipSetup(driver.page);
    assert.equal(await driver.page.locator('#verifyAgain').isVisible(),false);
    await driver.page.locator('#tab-profile').click();
    assert.equal(await driver.page.getByRole('button',{name:'Email me a password reset link'}).isVisible(),false);
    assert.equal(await driver.page.getByText('Contact your administrator to change the password.',{exact:false}).isVisible(),true);
    await driver.ctx.close();
    await ops.locator('#adminManagedDrivers details > summary').click();
    const rotate=ops.locator('#adminRotateDriver');
    await rotate.locator('[name="username"]').fill(username);
    await rotate.locator('[name="current"]').fill('593218');
    await rotate.locator('[name="password"]').fill('739581');
    await rotate.getByRole('button',{name:'Change driver password'}).click();
    await rotate.getByRole('status').filter({hasText:'Password changed.'}).waitFor();
    const second=await setupPage(b);
    await second.page.goto(origin+prefix);
    await signIn(second.page,username,'739581');
    await second.page.locator('#calculator').waitFor();
    await skipSetup(second.page);
    await second.page.locator('#tab-profile').click();
    await second.page.getByText('Add and verify my own email',{exact:true}).click();
    const ownEmail='converted'+seed+'@example.test';
    await second.page.getByLabel('Your email',{exact:true}).fill(ownEmail);
    await second.page.getByLabel('Current driver password',{exact:true}).fill('739581');
    await second.page.getByRole('button',{name:'Send verification link'}).click();
    await second.page.getByText('Verification link sent.',{exact:false}).waitFor();
    const allCodes=(await (await fetch('http://127.0.0.1:9099/emulator/v1/projects/'+project+'/oobCodes')).json()).oobCodes;
    const change=allCodes.find(c=>(c.email===ownEmail || c.newEmail===ownEmail || c.email===alias) &&
      (c.requestType==='VERIFY_AND_CHANGE_EMAIL' || c.requestType==='VERIFY_EMAIL'));
    assert.ok(change,'managed email change verification action not generated');
    await mockOwner(authBase+'update?key=fake',{oobCode:change.oobCode});
    const third=await setupPage(b);
    await third.page.goto(origin+prefix);
    await signIn(third.page,ownEmail,'739581');
    await third.page.locator('#calculator').waitFor();
    await skipSetup(third.page);
    const converted=await mockOwner(firestore+'drivers/'+uid,undefined,'GET');
    assert.equal(converted.fields.email.stringValue,ownEmail);
    assert.equal('adminProvisioned' in converted.fields,false);
    const gone=await fetch(firestore+'provisionedLogins/'+username,{headers:{Authorization:'Bearer owner'}});
    assert.equal(gone.status,404);
    await third.page.locator('#tab-profile').click();
    await third.page.getByText('Edit profile',{exact:true}).click();
    assert.equal(await third.page.getByRole('button',{name:'Email me a password reset link'}).isVisible(),true);
    const blocked=new URL(firestore+'drivers/'+uid);blocked.searchParams.set('updateMask.fieldPaths','status');
    await mockOwner(blocked,{fields:{status:{stringValue:'blocked'}}},'PATCH');
    await third.page.getByText('Account blocked. Contact Call Drivers.',{exact:true}).waitFor();
    assert.equal(await third.page.locator('#calculator').isVisible(),false);
    const ordinary=await setupPage(b);
    const ordinaryEmail='ordinary'+seed+'@example.test';
    await mockOwner(authBase+'signUp?key=fake',{email:ordinaryEmail,password:'ordinary-123',emailVerified:false,returnSecureToken:true});
    await ordinary.page.goto(origin+prefix);
    await signIn(ordinary.page,ordinaryEmail,'ordinary-123');
    await ordinary.page.getByText('Guest account',{exact:true}).first().waitFor();
    assert.equal(await ordinary.page.locator('#calculator').isVisible(),false);
    console.log('Auth + Firestore emulators: Admin email and saved username sign-in; Admin provisioned with six digits without disturbing own session; clean-device username sign-in; Admin rotated password, verified-email conversion preserved UID; blocked driver revoked; regular unverified login only Guest.');
  }finally{
    await b?.close();
    await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
