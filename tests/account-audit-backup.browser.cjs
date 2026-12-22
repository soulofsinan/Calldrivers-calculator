// Local Chromium. The backup uses real WebCrypto with empty emulator-like data;
// no user files, production services, credentials or records are touched.
const {chromium}=require('playwright'), fs=require('node:fs'), assert=require('node:assert/strict');

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try{
    const page=await browser.newPage({viewport:{width:390,height:740}});
    const origin='https://audit-settings.test';
    await page.route(origin+'/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(/^\/admin\/(manual-backup|driver-admin-audit)\.js$/.test(path))
        return route.fulfill({body:fs.readFileSync('.'+path),contentType:'application/javascript'});
      await route.fulfill({body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><main id="settings"></main>',contentType:'text/html'});
    });
    await page.goto(origin);
    await page.evaluate(async()=>{
      const {mountManualBackup}=await import('/admin/manual-backup.js');
      const {mountDriverAdminAudit}=await import('/admin/driver-admin-audit.js');
      const user={uid:'owner',email:'owner@demo.test',emailVerified:true,getIdToken:async()=>''},
        auth={currentUser:user},host=document.querySelector('main'),app={options:{projectId:'demo-audit-backup'}},db={};
      let marker;
      const exists=(snapshot)=>({exists:()=>!!snapshot,data:()=>snapshot});
      const sdk={
        doc:(_, ...args)=>args.join('/'),collection:(_, ...args)=>args.join('/'),
        query:(...args)=>args,orderBy:()=>null,limit:num=>num,startAfter:()=>true,documentId:()=>null,
        serverTimestamp:()=>0,Timestamp:{fromMillis:value=>({toMillis:()=>value})},
        getDocFromServer:async path=>exists(path==='maintenance/dataReset'?marker:undefined),
        getDocsFromServer:async ([path,,cursor])=>{
          if(path!=='driverAdminAudit')return {docs:[],size:0};
          const n=cursor===true?1:25;
          return {docs:Array.from({length:n},()=>({data:()=>({driverUid:'driver',adminUid:'owner',action:'approved',changedAt:{toDate:()=>new Date(0)}})}))};
        },
        runTransaction:async(_,runner)=>runner({
          get:async()=>exists(marker),set:(_,value)=>{marker=value;},delete:()=>{marker=null;},
        }),
        EmailAuthProvider:{credential:(...values)=>values},reauthenticateWithCredential:async()=>{},
      };
      window.audit=mountDriverAdminAudit(host,{auth,db,sdk});
      window.backup=mountManualBackup(host,{auth,app,db,sdk});
      window.audit.open(user);window.backup.open(user,true);window.owner=user;
    });
    await page.getByText('No backup date recorded on this device.',{exact:true}).waitFor();
    const activity=page.locator('.cd-account-activity');
    await activity.locator('summary').click();
    await activity.getByText('Showing 25 recent account changes.').waitFor();
    await activity.getByRole('button',{name:'Load older activity'}).click();
    await activity.getByText('Showing 26 recent account changes.').waitFor();
    assert.equal(await activity.locator('li').count(),26);
    assert.equal(await activity.locator('time').first().getAttribute('datetime'),'1970-01-01T00:00:00.000Z');
    await activity.locator('summary').click();
    await page.getByRole('button',{name:'Download encrypted backup'}).click();
    await page.getByLabel('Admin password',{exact:true}).fill('demo-only-admin');
    await page.getByLabel('New backup passphrase (12+ characters)',{exact:true}).fill('demo-backup-passphrase');
    await page.getByLabel('Repeat backup passphrase',{exact:true}).fill('demo-backup-passphrase');
    const downloading=page.waitForEvent('download');
    await page.getByRole('button',{name:'Encrypt and download'}).click();
    const file=await downloading;
    assert.match(file.suggestedFilename(),/^CallDrivers-\d{4}-\d{2}-\d{2}\.cdbackup$/);
    await page.getByText('Last backup prepared on this device:',{exact:false}).waitFor();
    await page.evaluate(()=>{window.backup.close();window.backup.open(window.owner,true);});
    await page.getByText('Last backup prepared on this device:',{exact:false}).waitFor();
    await page.getByText('The app cannot verify completed restores.',{exact:false}).waitFor();
    console.log('Browser: audited list paging, encrypted download, last backup date retained locally, restore limitation displayed.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
