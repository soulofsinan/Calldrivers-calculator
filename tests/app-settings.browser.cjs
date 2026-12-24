const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright');
const mime={js:'text/javascript',css:'text/css'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/'){
   const admin=url.searchParams.get('role')==='admin';
   res.setHeader('content-type','text/html');
   return res.end(`<!doctype html><html lang="en" data-theme="dark"><head><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/chat.css"><link rel="stylesheet" href="/app-settings.css"></head><body><button id="openSettings" aria-label="Settings"></button><footer class="version-footer">v3.3.12</footer><script type="module">
    import {mountAppSettings,setupAppearance} from './app-settings.js';
    import {mountPushSettings} from './push-settings.js';
    const settings=mountAppSettings({app:'${admin?'admin':'driver'}',onOpenProfile:()=>{window.profileOpened=true;},onOpenSupport:()=>{window.supportOpened=true;},getLocationStatus:()=>({title:'Off duty', detail:'GPS is not shared.'}),requestNotifications:()=>{window.promptCount++;return false;}});
    window.promptCount=0; settings.setAccess(true);
    settings.chatControls.innerHTML='<div class="chat-alert-controls"><button aria-pressed="false">Enable chat sound</button><button aria-pressed="false">Enable device alerts</button><button hidden>Retry chat alerts</button></div>';
    settings.chatControls.querySelector('button').onclick=e=>e.target.setAttribute('aria-pressed','true');
    const dialog=document.getElementById('appSettings');
    mountPushSettings(settings.backgroundControls,{role:'${admin?'admin':'driver'}',vapidKey:'',sdk:{},currentUid:()=> 'fixture'}).open('fixture');
    ${admin?`dialog.insertAdjacentHTML('beforeend','<section class="cd-settings-group"><h3>Export customer data</h3><button class="cd-settings-action">Export customer data (.csv)</button></section><section class="cd-settings-group cd-reset-zone"><h3>Reset data</h3><button disabled>Reset transactions</button></section>');`:''}
    setupAppearance('${admin?'admin':'driver'}');
    Object.defineProperty(navigator,'clipboard',{value:null});
    window.settings=setTimeout(()=>settings.showPermissions('test-user'),0);
    </script></body></html>`);
 }
 if(!/^\/(app-settings\.js|app-settings\.css|push-settings\.js|push-config\.js|cdp-push\.js|styles\.css|chat\.css)$/.test(url.pathname)){res.writeHead(404);return res.end();}
 res.setHeader('content-type',mime[url.pathname.split('.').at(-1)]);res.end(fs.readFileSync('.'+url.pathname));
});
(async()=>{
 let browser;
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const base='http://127.0.0.1:'+server.address().port;
  for(const role of ['driver','admin'])for(const width of [320,390,1100]){
   const ctx=await browser.newContext({viewport:{width,height:812}}),p=await ctx.newPage(),errors=[];
   p.on('pageerror',e=>errors.push(e.message));
   await p.goto(base+'/?role='+role);
   await p.getByRole('button',{name:'Open settings',exact:true}).click();
   const dlg=p.getByRole('dialog',{name:'Settings',exact:true});
   assert.equal(await dlg.isVisible(),true);
   assert.equal(await dlg.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
   assert.equal(await dlg.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(0, 0, 0)');
   await dlg.getByText('Notification settings guide').click();
   await dlg.getByLabel('Device',{exact:true}).selectOption('apple');
   await dlg.getByText(/Add to Home Screen/).waitFor();
   assert.equal(await p.evaluate(()=>promptCount),0);
   await dlg.getByLabel('Color theme').selectOption('light');
   assert.equal(await dlg.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(242, 242, 247)');
   await p.emulateMedia({colorScheme:'dark'});
   await dlg.getByLabel('Color theme').selectOption('system');
   assert.equal(await p.locator('html').getAttribute('data-theme'),'dark');
   await p.emulateMedia({colorScheme:'light'});
   await p.waitForFunction(()=>document.documentElement.dataset.theme==='light');
   await dlg.getByLabel('Color theme').selectOption('dark');
   await dlg.getByText('Notification settings guide').click();
   await dlg.getByRole('button',{name:'Enable chat sound'}).click();
   assert.equal(await dlg.getByRole('button',{name:'Enable chat sound'}).getAttribute('aria-pressed'),'true');
   assert.equal(await dlg.getByText(/Not configured for this deployment/).count(),1);
   assert.equal(await dlg.getByRole('button',{name:'Enable background alerts'}).count(),0);
   assert.equal(await dlg.getByRole('button',{name:'Open Ride',exact:true}).count(),role==='driver'?1:0);
   assert.equal(await dlg.getByText('GPS is not shared.').count(),role==='driver'?1:0);
   assert.equal(await dlg.getByRole('button',{name:/Allow location permission/}).count(),0);
   await dlg.getByRole('button',{name:'Check for updates'}).click();
   await dlg.getByText('This is the latest published version.').waitFor();
   await dlg.getByRole('button',{name:'Copy support report'}).click();
   const report=dlg.getByLabel('Support report text');
   const release=fs.readFileSync('index.html','utf8').match(/version-footer">(v[^<]+)/)[1];
   assert.ok((await report.inputValue()).includes('Version: '+release));
   assert.doesNotMatch(await report.inputValue(),/GPS is not shared/);
   assert.equal(await dlg.getByRole('button',{name:'Export customer data (.csv)',exact:true}).count(),role==='admin'?1:0);
   if(role==='admin')assert.equal(await dlg.getByRole('button',{name:'Reset transactions',exact:true}).isDisabled(),true);
   if(process.env.CD_SETTINGS_SCREENSHOTS)await p.screenshot({path:process.env.CD_SETTINGS_SCREENSHOTS+'/settings-'+role+'-'+width+'.png'});
   await p.keyboard.press('Escape');assert.equal(await dlg.isVisible(),false);
   await p.getByRole('button',{name:'Settings',exact:true}).click();
   if(role==='driver'){
    await dlg.getByRole('button',{name:'Contact Admin'}).click();
    assert.equal(await dlg.isVisible(),false);assert.equal(await p.evaluate(()=>supportOpened),true);
    await p.getByRole('button',{name:'Settings',exact:true}).click();
   }
   await dlg.getByRole('button',{name:/^Profile/}).click();
   assert.equal(await dlg.isVisible(),false);assert.equal(await p.evaluate(()=>profileOpened),true);
   assert.deepEqual(errors,[]);await ctx.close();
  }
  console.log('Passed: iPhone-style Settings, driver and admin, at 320/390/1100px; dark/light, optional profile, notification guide, push/export/reset controls, keyboard.');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
