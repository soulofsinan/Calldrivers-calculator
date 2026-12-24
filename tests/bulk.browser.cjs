const assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright');
const dashboard=fs.readFileSync('admin/dashboard.js','utf8');
const route=dashboard.slice(dashboard.indexOf('  function route() {'),dashboard.indexOf('  const current = (uid)'));
const fixture=fs.readFileSync('admin/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*href="https:[^"]+"[^>]*>/gi,'')
.replace('</body>',`<script type="module">
import {mountBulk} from './bulk.js';
const $=id=>document.getElementById(id),show=(id,yes)=>{$(id).hidden=!yes};
const profiles=new Map(),loaded=true,historyFor=()=>'',routeFor=()=>'',isFind=()=>location.hash==='#drivers'||location.hash==='#find',approved=()=>false;
const isSettingsHash=hash=>hash==='#settings'||hash==='#settings/profile'||hash==='#profile',driverDirectory=()=>false,settings={showPage(){}};
let wasProfile=false,wasDirectory=false,settingsReturnHash='#home',selectedId='',chatId='',mapMode,locateUid,pendingMapUid,reportStop,auditClose,reportGeneration=0,reportTrusted,rows,firstFix;
const managePanel=$('adminManagedDrivers'),clearManaged=()=>{},chat={close(){}},chatPage={render(){}},page={clear(){}},driverPins=null,map=null,focusedDriver=()=>'',draw=()=>{},watchCollections=()=>{},openChat=()=>{},report=()=>{},today=()=>'',noop=()=>{};
window.opened=[];
const bulk=mountBulk($('adminBulk'),{openDraft:url=>window.opened.push(url)});
${route}
$('boot').hidden=true;$('account').hidden=true;$('dashboard').hidden=false;
window.addEventListener('hashchange',route);window.closeBulk=()=>bulk.close();
route();
</script></body>`);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/tmp/chromium'});
 try{
  const p=await browser.newPage({viewport:{width:390,height:844}}),errors=[],outbound=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>{
   window.syntheticShares=[];
   Object.defineProperty(navigator,'canShare',{value:data=>data.files?.length===1});
   Object.defineProperty(navigator,'share',{value:async data=>{syntheticShares.push({type:data.files[0].type,name:data.files[0].name,text:data.text});}});
  });
  await p.route('**/*',r=>{
   const u=new URL(r.request().url());if(u.origin!=='https://bulk.test'){outbound.push(u.origin);return r.abort();}
   const path=u.pathname.slice(1);
   if(path==='admin/index.html')return r.fulfill({body:fixture,contentType:'text/html'});
   if(!/^(admin\/)?[\w.-]+\.(html|js|css|png|svg|webp)$/.test(path)||!fs.existsSync(path))return r.fulfill({status:404});
   return r.fulfill({body:fs.readFileSync(path),contentType:({js:'application/javascript',css:'text/css',svg:'image/svg+xml',png:'image/png',webp:'image/webp'})[path.split('.').at(-1)]});
  });
  await p.goto('https://bulk.test/admin/index.html#home');
  const dock=p.locator('#adminDock'),bulk=p.locator('#adminBulk');
  await dock.getByRole('link',{name:'Bulk',exact:true}).click();await bulk.waitFor();
  assert.equal(await dock.getByRole('link',{name:'Bulk'}).getAttribute('aria-current'),'page');
  assert.equal(await p.locator('#overview').isVisible(),false);
  const vcf=Array.from({length:12},(_,i)=>`BEGIN:VCARD\nFN:Test ${i}<img>\nTEL:+447700900${String(i).padStart(3,'0')}\n${i===0?'TEL:+919876543210\nTEL:+919876543210\n':''}END:VCARD`).join('\n');
  await p.locator('#bulkImport summary').click();
  await p.locator('#bulkFile').setInputFiles({name:'synthetic.vcf',mimeType:'text/vcard',buffer:Buffer.from(vcf)});
  await p.getByText('13 numbers added locally.',{exact:false}).waitFor();
  assert.equal(await bulk.locator('#bulkContacts li').count(),13);assert.equal(await bulk.locator('#bulkContacts img').count(),0);
  assert.equal(await bulk.locator('#bulkContacts input').count(),0);assert.equal(await bulk.locator('[data-open-draft]:visible').count(),13);
  await p.locator('#bulkPhone').fill('9876543210');await p.getByRole('button',{name:'Add contact'}).click();
  await p.getByText('Number already added',{exact:false}).waitFor();
  await p.locator('#bulkPhone').fill('9888888888');await p.locator('#bulkName').fill('Manual contact');await p.getByRole('button',{name:'Add contact'}).click();
  assert.equal(await bulk.locator('#bulkContacts li').count(),14);
  const open=bulk.locator('[data-open-draft]');
  assert.equal(await p.locator('#bulkCount').textContent(),'14 contacts');
  assert.equal(await bulk.locator('[data-open-draft]:visible').count(),14);assert.equal(await open.first().textContent(),'Send');
  assert.equal(await p.locator('#bulkLink').count(),0);
  await p.locator('#bulkMessage').fill('Hello & good morning\nhttps://example.test/info?a=1');
  assert.equal(await open.first().isDisabled(),true);
  await p.locator('#bulkConsent').check();assert.equal(await open.first().isDisabled(),false);
  await open.first().click();
  assert.equal(await p.locator('#bulkStatus').textContent(),'Draft opens in WhatsApp; tap Send there.');
  assert.deepEqual(await p.evaluate(()=>opened.map(link=>({phone:new URL(link).pathname,text:new URL(link).searchParams.get('text')}))),[{phone:'/447700900000',text:'Hello & good morning\nhttps://example.test/info?a=1'}]);
  await p.getByRole('button',{name:'Remove Manual contact'}).click();assert.equal(await p.locator('#bulkConsent').isChecked(),false);assert.equal(await open.nth(1).isDisabled(),true);
  await p.locator('#bulkPhone').fill('9888888888');await p.locator('#bulkName').fill('Manual contact');await p.getByRole('button',{name:'Add contact'}).click();
  assert.equal(await bulk.locator('#bulkContacts li').count(),14);
  await p.locator('#bulkConsent').check();await p.locator('#bulkMessage').fill('');assert.equal(await open.nth(1).isDisabled(),true);
  await p.locator('#bulkMessage').fill('Hello & good morning');
  await p.locator('#bulkPoster').setInputFiles({name:'bad.png',mimeType:'image/png',buffer:Buffer.from('not an image')});
  await p.getByText('Choose a JPG, PNG or WebP image.').waitFor();assert.equal(await p.locator('#bulkPosterBox').isVisible(),false);
  const tiny=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aR9sAAAAASUVORK5CYII=','base64');
  await p.locator('#bulkPoster').setInputFiles({name:'synthetic.png',mimeType:'image/png',buffer:tiny});
  await p.locator('#bulkPosterPreview').waitFor();assert.equal(await p.locator('#bulkPosterPreview').evaluate(img=>img.naturalWidth),1);
  assert.equal(await p.locator('#bulkConsent').isChecked(),false);
  const saved=p.waitForEvent('download');await p.getByRole('button',{name:'Save poster'}).click();assert.equal((await saved).suggestedFilename(),'poster.png');
  await p.locator('#bulkConsent').check();
  await p.getByRole('button',{name:'Share poster'}).click();
  assert.deepEqual(await p.evaluate(()=>syntheticShares),[{type:'image/png',name:'poster.png',text:'Hello & good morning'}]);
  assert.equal(await p.evaluate(()=>opened.length),1);
  await open.first().click();assert.equal(await p.evaluate(()=>opened.length),2);
  assert.match(await p.locator('#bulkStatus').textContent(),/Attach the saved poster/);
  for(const width of [320,390,820,1100]){
   await p.setViewportSize({width,height:844});
   assert.ok(await p.locator('#bulkPosterBox').evaluate(el=>el.scrollWidth<=el.clientWidth));
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  const blob=await p.locator('#bulkPosterPreview').getAttribute('src');
  await p.getByRole('button',{name:'Remove poster'}).click();assert.equal(await p.locator('#bulkPosterBox').isVisible(),false);
  assert.equal(await p.evaluate(url=>fetch(url).then(()=>false,()=>true),blob),true);
  for(const width of [320,390,820,1100]){
   await p.setViewportSize({width,height:844});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   assert.ok(await dock.evaluate(el=>el.scrollWidth<=el.clientWidth));
   assert.ok(await bulk.evaluate(el=>el.scrollWidth<=el.clientWidth));
  }
  await dock.getByRole('link',{name:'Home',exact:true}).click();assert.equal(await bulk.isVisible(),false);
  await dock.getByRole('link',{name:'Bulk',exact:true}).click();await bulk.waitFor();
  assert.equal(await bulk.locator('#bulkContacts li').count(),14);
  await p.getByRole('button',{name:'Clear all'}).click();
  assert.equal(await bulk.locator('#bulkContacts li').count(),0);assert.equal(await p.locator('#bulkMessage').inputValue(),'');
  await p.evaluate(()=>closeBulk());assert.deepEqual(await p.evaluate(()=>Object.keys(localStorage)),[]);
  assert.deepEqual(errors,[]);assert.deepEqual(outbound,[]);
  console.log('Bulk browser PASS: actual Admin markup/route, local VCF and manual entry, 14 contacts automatically added, native file chooser/save with mock share, consent reset, one mocked draft, safe preview, no outbound or storage, responsive dock.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
