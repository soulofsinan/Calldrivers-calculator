const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright');
const injected={
 '/accounts.js':`
 import {onboarding} from './profile.js'; import {driverNavigation} from './navigation.js';
 const $=id=>document.getElementById(id);
 const auth={currentUser:null}, profile=onboarding({},auth);
 const nav=driverNavigation($('driverWorkspace'),(page,previous)=>{if(previous==='profile')profile.onLeave()});
 $('boot').hidden=true;$('sessionUI').hidden=false;
 window.paint=(state)=>{
  profile.close();
  const managed=state==='managed',guest=state==='guest',pending=state==='pending',blocked=state==='blocked';
  const email=managed?'d-'+'ab'.repeat(16)+'@drivers.calldrivers.invalid':'synthetic@example.test';
  const user={uid:state,email,emailVerified:!managed};
  auth.currentUser=user;
  const ready=profile.render({email,status:guest?'guest':pending?'pending':blocked?'blocked':'approved',name:guest?'': 'Synthetic Driver',phone:'9999999999',username:guest?undefined:'test_driver',reviewedAt:guest||pending||blocked?undefined:{toMillis:()=>1},profileComplete:!guest,adminProvisioned:managed},user,true);
  $('calculator').hidden=!ready;
  nav.show(ready?'approved':blocked?'off':'pending');
  if(ready)nav.select('profile');
 };
 paint('ordinary');
 `,
 '/session.js':`export const $=id=>document.getElementById(id);export const show=(id,on)=>$(id).hidden=!on;export const message=()=>{};export const attempt=async(_,fn)=>fn();`,
 '/firebase.js':`
 const raw=await (await fetch('/calculator-branding-placeholder.png')).arrayBuffer();
 export const Bytes={fromUint8Array:bytes=>({toUint8Array:()=>bytes})};
 const image=Bytes.fromUint8Array(new Uint8Array(raw));
 const data=new Map();
 export const doc=(_, ...parts)=>parts.join('/');
 export const serverTimestamp=()=>({toMillis:()=>Date.now()});
 export const deleteField=()=>null;
 export async function getDocFromServer(path){return{data:()=>data.get(path)|| (path.startsWith('driverAvatars/')?{photo:image}:path.endsWith('/identity')?{address:'Synthetic Test Address',front:image,portrait:image}:path.endsWith('/supplemental')?{licenceSheet:image}:undefined),exists:()=>data.has(path)};}
 export async function runTransaction(_,fn){return fn({get:async path=>({data:()=>data.get(path)||({status:'approved'})}),update:(path,p)=>data.set(path,{status:'approved',...data.get(path),...p}),set:(path,p)=>data.set(path,p),delete:path=>data.delete(path)});}
 export const sendPasswordResetEmail=async()=>{};export const EmailAuthProvider={credential(){return {}}};export const reauthenticateWithCredential=async()=>{};export const verifyBeforeUpdateEmail=async()=>{};export const reload=async()=>{};
 `
};
const mime={js:'text/javascript',css:'text/css',html:'text/html',png:'image/png',svg:'image/svg+xml',webp:'image/webp'};
const server=http.createServer((req,res)=>{
 const path=new URL(req.url,'http://127.0.0.1').pathname;
 if(injected[path]){res.setHeader('content-type','text/javascript');return res.end(injected[path]);}
 const file=path==='/'?'index.html':path==='/calculator-branding-placeholder.png'?'web/calculator-brand-512.png':path.slice(1);
 if(!/^(?:web\/)?[\w.-]+$/.test(file)||!fs.existsSync(file)){res.writeHead(404);return res.end();}
 res.setHeader('content-type',mime[file.split('.').at(-1)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
(async()=>{
 let browser;await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const base='http://127.0.0.1:'+server.address().port;
  for(const width of [320,390,1100]){
   const ctx=await browser.newContext({viewport:{width,height:925}}),p=await ctx.newPage(),errors=[];
   p.on('pageerror',e=>errors.push(e.message));
   await p.goto(base);
   const panel=p.locator('#panel-profile');
   await panel.getByRole('heading',{name:'Synthetic Driver',exact:true}).waitFor();
   const hero=panel.locator('.profile-avatar-circle img');
   await hero.waitFor();
   const old=await hero.getAttribute('src');
   const cover=await panel.locator('.driver-profile-cover').boundingBox(),portrait=await hero.boundingBox();
   assert.ok(portrait.y<cover.y+cover.height && portrait.y+portrait.height>cover.y+cover.height);
   assert.equal(await panel.getByText('@test_driver',{exact:true}).first().isVisible(),true);
   assert.equal(await panel.getByRole('button',{name:'Calculator and history'}).count(),1);
   assert.equal(await panel.getByRole('button',{name:'Chat with admin'}).count(),1);
   assert.equal(await panel.getByRole('button',{name:'Sign out'}).isVisible(),true);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   if(process.env.CD_PROFILE_SCREENSHOTS)await p.screenshot({path:process.env.CD_PROFILE_SCREENSHOTS+'/driver-profile-'+width+'.png',fullPage:true});
   await panel.getByRole('button',{name:'Edit driver profile'}).click();
   assert.equal(await panel.locator('#profileUsername').isEnabled(),true);
   assert.equal(await panel.getByRole('button',{name:'Email me a password reset link'}).isVisible(),true);
   await panel.locator('#manage summary').click();
   assert.equal(await panel.locator('#manageName').inputValue(),'Synthetic Driver');
   assert.equal(await panel.locator('#managePhone').inputValue(),'9999999999');
   assert.equal(await panel.locator('#manageName').evaluate(el=>getComputedStyle(el).fontSize),'16px');
   await panel.getByText('Address and optional documents',{exact:true}).click();
   const address=panel.locator('#profileAddress');
   await address.waitFor();
   assert.equal(await address.inputValue(),'Synthetic Test Address');
   assert.equal(await panel.getByText('Contact address',{exact:true}).count(),0);
   assert.equal(await panel.locator('.driver-detail-address label').textContent(),'Address');
   assert.equal(await address.evaluate(el=>getComputedStyle(el).fontSize),'16px');
   assert.ok((await address.boundingBox()).height>=84);
   assert.equal(await address.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
   assert.equal(await panel.getByText(/licence sheet/i).count(),0);
   assert.equal(await panel.locator('.driver-detail-documents input[type=file]').count(),4);
   const edit=panel.locator('.driver-profile-edit-content');
   assert.equal(await edit.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
   await panel.getByRole('button',{name:'View saved licence front'}).click();
   const photoDialog=panel.getByRole('dialog',{name:'Saved licence front'});
   assert.equal(await photoDialog.isVisible(),true);
   await photoDialog.getByRole('button',{name:'Done'}).click();
   assert.equal(await photoDialog.isVisible(),false);
   if(process.env.CD_PROFILE_SCREENSHOTS)await p.screenshot({path:process.env.CD_PROFILE_SCREENSHOTS+'/driver-interior-dark-'+width+'.png',fullPage:true});
   await p.evaluate(()=>document.documentElement.dataset.theme='light');
   assert.equal(await edit.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
   if(process.env.CD_PROFILE_SCREENSHOTS)await p.screenshot({path:process.env.CD_PROFILE_SCREENSHOTS+'/driver-interior-light-'+width+'.png',fullPage:true});
   await p.evaluate(()=>document.documentElement.dataset.theme='dark');
   if(width===390){
     const png=await p.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=160;const g=c.getContext('2d');for(let y=0;y<160;y++)for(let x=0;x<160;x++){g.fillStyle='rgb('+((x*41+y*23)%256)+','+((x*13+y*67)%256)+','+((x*31+y*79)%256)+')';g.fillRect(x,y,1,1)}return c.toDataURL('image/png').split(',')[1]});
     const file={name:'test.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')};
     const upload=panel.locator('.profile-avatar-row input[type=file]');
     await upload.setInputFiles(file);
     await panel.getByRole('button',{name:'Save profile photo'}).waitFor();
     assert.equal(await hero.getAttribute('src'),old,'draft must not modify hero');
     await panel.getByRole('button',{name:'Remove selected profile photo'}).click();
     assert.equal(await hero.getAttribute('src'),old,'discarding a draft retains saved hero');
     assert.equal(await panel.getByRole('button',{name:'Save profile photo'}).isVisible(),false);
     await upload.setInputFiles(file);
     await panel.getByRole('button',{name:'Save profile photo'}).click();
     await panel.getByText('Profile photo updated.').waitFor();
     assert.notEqual(await hero.getAttribute('src'),old,'confirmed save changes hero');
     p.once('dialog',d=>d.accept());
     await panel.getByRole('button',{name:'Remove saved photo'}).click();
     await panel.getByText('Profile photo removed.').waitFor();
     assert.equal(await hero.isVisible(),false);
   }
   await p.evaluate(()=>paint('managed'));
   await panel.getByRole('button',{name:'Edit driver profile'}).click();
   assert.equal(await panel.locator('#profileUsername').isDisabled(),true);
   assert.equal(await panel.getByRole('button',{name:'Email me a password reset link'}).isVisible(),false);
   const emailEdit=panel.getByText('Add and verify my own email',{exact:true});
   assert.equal(await emailEdit.isVisible(),true);
   await emailEdit.click();
   assert.equal(await panel.getByLabel('Your email',{exact:true}).getAttribute('autocomplete'),'email');
   assert.equal(await panel.getByLabel('Current driver password',{exact:true}).getAttribute('type'),'password');
   if(process.env.CD_PROFILE_SCREENSHOTS)await p.screenshot({path:process.env.CD_PROFILE_SCREENSHOTS+'/driver-interior-managed-'+width+'.png',fullPage:true});
   await p.evaluate(()=>paint('guest'));
   await panel.getByText('Guest',{exact:true}).waitFor();
   assert.equal(await panel.getByRole('button',{name:'Ready for trip'}).isVisible(),false);
   await panel.getByRole('button',{name:'Apply to be a driver'}).click();
   assert.equal(await panel.locator('#complete').isVisible(),true);
   assert.equal(await panel.locator('#applicationUsername').getAttribute('required'),'');
   assert.equal(await panel.locator('#profilePhone').getAttribute('required'),'');
   const appAddress=panel.locator('#address');
   assert.equal(await appAddress.evaluate(el=>el.tagName),'TEXTAREA');
   assert.equal(await appAddress.getAttribute('maxlength'),'400');
   assert.equal(await appAddress.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
   await panel.getByText('Optional licence & photos',{exact:true}).click();
   assert.equal(await panel.locator('#complete').getByText(/licence sheet/i).count(),0);
   assert.equal(await panel.locator('#complete').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
   if(process.env.CD_PROFILE_SCREENSHOTS)await p.screenshot({path:process.env.CD_PROFILE_SCREENSHOTS+'/driver-interior-guest-'+width+'.png',fullPage:true});
   await panel.getByRole('button',{name:'Cancel application'}).click();
   await p.evaluate(()=>paint('pending'));await panel.getByText('Pending review',{exact:true}).waitFor();
   assert.equal(await panel.getByRole('button',{name:'Chat with admin'}).isVisible(),false);
   await p.evaluate(()=>paint('blocked'));
   assert.equal(await panel.isVisible(),false);
   assert.equal(await p.getByText('Account blocked. Contact Call Drivers.',{exact:true}).isVisible(),true);
   assert.deepEqual(errors,[]);await ctx.close();
  }
  console.log('Passed: actual Driver markup/Profile logic, 320/390/1100px; saved avatar, real upload, role/access states, application, managed edit restrictions.');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
