const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright');
const fixture=fs.readFileSync('admin/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace('</body>',`<script type="module">
import {mountProvisionDriver} from './provision-driver.js';
const id=s=>document.getElementById(s);
id('account').hidden=true;id('dashboard').hidden=false;id('overview').hidden=true;
id('adminProfilePage').hidden=false;id('adminProfileSession').hidden=false;id('adminManagedDrivers').hidden=false;id('adminManagedCredentials').hidden=false;
const auth={currentUser:{uid:'test-admin',emailVerified:true}};
window.manage=mountProvisionDriver(id('adminProvisionDriver'),{auth,db:{},rotateForm:id('adminRotateDriver'),renameForm:id('adminRenameDriver'),list:id('adminManagedList'),count:id('adminManagedCount'),editor:id('adminManagedEditor'),selectedTitle:id('adminManagedSelected'),selectionStatus:id('adminManagedStatus')});
const managed=(name,username,status='approved')=>({name,username,status,email:'d-'+('ab'.repeat(16))+'@drivers.calldrivers.invalid',adminProvisioned:true});
window.profiles=new Map([['one',managed('Alpha Driver','alpha')],['two',managed('Beta Long Driver Name for testing wrap on mobile','beta','blocked')],['third',{...managed('Converted','converted'),email:'driver@example.test'}],['deleted',managed('Deleted','deleted','deleted')],['regular',{name:'Regular Driver',username:'regular',status:'approved'}]]);
window.manage.renderAccounts(window.profiles);window.fixtureReady=true;
</script></body>`);
const mock=`export const doc=()=>{},collection=()=>{},getDocFromServer=async()=>({exists:()=>true}),createProvisioningAuth=()=>{},serverTimestamp=()=>1,runTransaction=()=>{};`;
const mime={html:'text/html',js:'text/javascript',css:'text/css',png:'image/png',svg:'image/svg+xml',webp:'image/webp'};
const server=http.createServer((req,res)=>{
 const p=new URL(req.url,'http://localhost').pathname;
 if(p==='/firebase.js'){res.setHeader('content-type',mime.js);return res.end(mock)}
 if(!/^\/(admin\/)?[\w.-]+\.(html|js|css|png|svg|webp)$/.test(p)||!fs.existsSync('.'+p)){res.writeHead(404);return res.end()}
 res.setHeader('content-type',mime[p.split('.').at(-1)]);res.end(p==='/admin/index.html'?fixture:fs.readFileSync('.'+p));
});
(async()=>{
 let browser;await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const p=await browser.newPage({viewport:{width:390,height:840}}),errors=[];p.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message);});p.setDefaultTimeout(8000);
  await p.route('https://**/*',r=>r.abort());
  for(const width of [320,390,1100]){
   await p.setViewportSize({width,height:840});await p.goto('http://127.0.0.1:'+server.address().port+'/admin/index.html?width='+width+'#settings/profile');
   await p.waitForFunction(()=>window.fixtureReady);
   const manage=p.locator('#adminManagedDrivers');await manage.locator(':scope>summary').click();
   const added=manage.locator('#adminManagedCredentials');
   assert.match(await added.locator(':scope>summary').textContent(),/Added Drivers\s*2/);
   await added.locator(':scope>summary').click();
   const list=added.locator('#adminManagedList'),one=list.locator('[data-uid=one]'),two=list.locator('[data-uid=two]');
   assert.equal(await list.getByRole('button').count(),2);
   await one.click();assert.equal(await one.getAttribute('aria-pressed'),'true');
   assert.equal(await added.locator('#adminManagedSelected').textContent(),'Manage @alpha');
   await added.getByText("Change a managed driver's password",{exact:true}).click();
   const pw=added.locator('#adminRotateDriver [name=password]');await pw.fill('test-pass');
   await two.click();assert.equal(await pw.inputValue(),'');
   await p.evaluate(()=>{profiles.get('two').username='beta_renamed';window.manage.renderAccounts(window.profiles);});
   assert.equal(await two.getAttribute('aria-pressed'),'true');assert.equal(await added.locator('#adminManagedSelected').textContent(),'Manage @beta_renamed');
   assert.equal(await list.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
   if(width===390&&process.env.ARTIFACT_DIR)await p.screenshot({path:process.env.ARTIFACT_DIR+'/managed-drivers.png'});
   await p.evaluate(()=>{profiles.get('two').email='verified@example.test';window.manage.renderAccounts(window.profiles);});
   assert.equal(await two.count(),0);assert.equal(await added.locator('#adminManagedEditor').isVisible(),false);
   assert.equal(await added.locator('#adminManagedCount').textContent(),'1');
   await manage.locator('#adminAddDriverDisclosure > summary').click();
   assert.equal(await manage.locator('#adminProvisionDriver').isVisible(),true);
   await p.evaluate(()=>window.manage.close());
   assert.equal(await list.getByRole('button').count(),0);
  }
  assert.deepEqual(errors,[]);console.log('Admin Added Drivers: list filters, 3 screen widths, stable selection, draft password reset, conversion removal, Add Driver form PASS.');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
