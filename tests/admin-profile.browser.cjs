const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright');
const app=fs.readFileSync('admin/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace('</body>',`<script type="module">
import {adminAccount} from './account.js';
const id=s=>document.getElementById(s);
id('dashboard').hidden=false;id('account').hidden=true;id('overview').hidden=true;
for(const k of ['adminProfileSession','adminAccountSettings','adminManagedDrivers','adminTeam','sessionUI'])id(k).hidden=false;
id('adminAccountSettings').open=true;id('adminProfileSignout').append(id('sessionUI'));
id('sessionName').textContent='Administrator';
window.cleanup=adminAccount({}, {currentUser:{uid:'test',email:'private@example.test'}});
</script></body>`);
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(!/^\/(?:admin\/)?[\w.-]+\.(css|js|html)$/.test(url.pathname)||!fs.existsSync('.'+url.pathname)){res.writeHead(404);return res.end();}
 const ext=url.pathname.split('.').at(-1);
 res.setHeader('content-type',ext==='js'?'text/javascript':ext==='css'?'text/css':'text/html');
 if(url.pathname==='/firebase.js')return res.end(`export const doc=(...args)=>args, getDocFromServer=async()=>({data:()=>({username:'sinan',photo:{toUint8Array:()=>Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2sAAAAASUVORK5CYII='),x=>x.charCodeAt(0))}})}), writeBatch=()=>({set(){},delete(){},async commit(){}}), updateDoc=async()=>{},sendPasswordResetEmail=null,signInWithEmailAndPassword=null,onAuthStateChanged=null,sendEmailVerification=null,signOut=null,reload=null,serverTimestamp=()=>null,collection=null,onSnapshot=null,setDoc=null,deleteDoc=null,deleteField=()=>null,Bytes={};`);
 res.end(url.pathname==='/admin/index.html'?app:fs.readFileSync('.'+url.pathname));
});
(async()=>{
 let browser;
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const page=await browser.newPage({viewport:{width:320,height:820}});
  await page.route('https://**/*',route=>route.abort());
  await page.goto('http://127.0.0.1:'+server.address().port+'/admin/index.html#profile');
  await page.locator('#adminPhotoPreview').waitFor();
  await page.waitForFunction(()=>document.querySelector('#adminHeroAvatar').naturalWidth>0);
  const avatar=page.locator('#adminHeroAvatar');
  const saved=await avatar.getAttribute('src');
  assert.equal(await page.locator('#adminHeroName').textContent(),'@sinan');
  await page.locator('#adminPhotoFile').setInputFiles({name:'draft.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2sAAAAASUVORK5CYII=','base64')});
  assert.notEqual(await page.locator('#adminPhotoPreview').getAttribute('src'),saved);
  assert.equal(await avatar.getAttribute('src'),saved);
  await page.locator('#adminAccountSettings > summary').click();
  assert.equal(await avatar.isVisible(),true);
  assert.equal(await avatar.getAttribute('src'),saved);
  for(const width of [320,390,1100]){
   await page.setViewportSize({width,height:850});
   assert.ok(await page.locator('.admin-profile-layout').evaluate(el=>el.scrollWidth<=el.clientWidth),'profile overflow at '+width);
   const bounds=await avatar.boundingBox();
   assert.ok(bounds&&bounds.width===bounds.height,'saved avatar displays at '+width);
   if(process.env.ARTIFACT_DIR)await page.screenshot({path:process.env.ARTIFACT_DIR+'/admin-profile-'+width+'.png'});
  }
  await page.getByRole('button',{name:'Edit',exact:true}).focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('#adminAccountSettings').evaluate(el=>el.open),true);
  assert.equal(await page.locator('#adminAccountSettings > summary').evaluate(el=>el===document.activeElement),true);
  await page.locator('#adminUsername').fill('new_name');
  await page.getByRole('button',{name:'Save username'}).click();
  await page.waitForFunction(()=>document.querySelector('#adminHeroName').textContent==='@new_name');
  assert.equal(await avatar.getAttribute('src'),saved);
  await page.locator('#adminManagedDrivers > summary').click();
  await page.getByRole('button',{name:'Create approved driver'}).waitFor();
  await page.locator('#adminManagedDrivers details > summary').click();
  await page.getByRole('button',{name:'Change driver password'}).waitFor();
  await page.locator('#adminTeam > summary').click();
  await page.getByRole('button',{name:'Save invitation'}).waitFor();
  await page.getByRole('button',{name:'Change password by email'}).waitFor();
  await page.getByRole('button',{name:'Sign out'}).waitFor();
  assert.equal(await page.locator('#homeAddDriver').textContent(),'Add driver account');
  await page.locator('html').evaluate(el=>el.dataset.theme='light');
  if(process.env.ARTIFACT_DIR)await page.screenshot({path:process.env.ARTIFACT_DIR+'/admin-profile-light.png'});
  await page.evaluate(()=>window.cleanup());
  assert.equal(await avatar.isVisible(),false);
  assert.equal(await avatar.getAttribute('src'),null);
  assert.equal(await page.locator('#adminHeroName').textContent(),'Profile');
  assert.equal(await page.evaluate(async url=>{try{await fetch(url);return false;}catch{return true;}},saved),true);
  console.log('Passed: Admin profile avatar, layout and retained controls at 320, 390 and 1100px in an offline browser fixture.');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
