// Actual login, navigation and profile UI against isolated in-memory Firebase stubs.
// Separate real Firestore rules tests cover authorization; this never reaches production.
const {chromium}=require('playwright'),fs=require('fs'),assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--no-sandbox']});
 try{
 const p=await b.newPage({viewport:{width:390,height:844}});p.setDefaultTimeout(9000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const firebase=`
 export const EmailAuthProvider={credential:()=>{}},reauthenticateWithCredential=()=>{},verifyBeforeUpdateEmail=()=>{};
 export const doc=(_,...p)=>p.join('/'),serverTimestamp=()=>1,deleteField=()=>null,Bytes={fromUint8Array:x=>({toUint8Array:()=>x})};
 export const auth={currentUser:null};let listen,driver={status:'guest',email:'guest@example.test'};
 const user=(verified=false)=>({uid:'guest',email:'guest@example.test',emailVerified:verified,getIdToken:async()=>{}});
 export function onAuthStateChanged(a,cb){listen=cb;let saved=localStorage.getItem('test-auth');a.currentUser=saved?user(saved==='verified'):null;queueMicrotask(()=>cb(a.currentUser));}
 export async function signInWithEmailAndPassword(a,email,password){if(!password)throw Error('Missing password');a.currentUser=user(false);localStorage.setItem('test-auth','guest');listen(a.currentUser);}
 export async function reload(u){u.emailVerified=localStorage.getItem('test-auth')==='verified';}
 export const sendEmailVerification=async()=>{},sendPasswordResetEmail=async()=>{};
 export async function signOut(a){a.currentUser=null;localStorage.removeItem('test-auth');listen(null);}
 export const getDocFromServer=async path=>({data:()=>path==='drivers/guest'?driver:undefined});
 export async function runTransaction(db,fn){const writes=[];await fn({get:async path=>({data:()=>path==='drivers/guest'?driver:undefined}),set:(path,data)=>writes.push([path,data]),update:(path,data)=>writes.push([path,data]),delete:()=>{}});window.writes=writes.map(([path,data])=>({path,keys:Object.keys(data),username:data.username}));}
 `;
 await p.route('https://login-cd.test/**',async r=>{
 const path=new URL(r.request().url()).pathname, file=path.endsWith('/')?path.slice(1)+'index.html':path.slice(1);
 if(file==='firebase.js')return r.fulfill({body:firebase,contentType:'application/javascript'});
 if(/\.(html|js|css|png|webp)$/.test(file)&&fs.existsSync(file)){
 let body=fs.readFileSync(file);
 if(file.endsWith('.html')){
 body=body.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'');
 body=body.replace('</body>',`<script type="module">
 import {auth} from '/firebase.js';import {setup,$,show} from '/session.js';import {driverNavigation} from '/navigation.js';import {onboarding,resolveEmail} from '/profile.js';
 const driver=!location.pathname.startsWith('/admin');let nav,profile;
 if(driver){nav=driverNavigation($('driverWorkspace'),()=>{});profile=onboarding({},auth);$('guestApply').onclick=()=>{show('verifyAgain',true);show('refreshAccount',true);};}
 setup(auth,{themeKey:'test',resolveEmail:driver?resolveEmail:undefined,close(){if(driver){nav.show('off');profile.close();show('guestWelcome',false);}},
 openGuest:driver?(u)=>{nav.show('pending');show('guestWelcome',true);show('verifyAgain',false);show('refreshAccount',false);}:undefined,
 open(u){if(driver){nav.show('pending');profile.render({status:'guest',email:u.email},u,true);}else{$('dashboard').hidden=false;}},
 });
 </script></body>`);}
 return r.fulfill({body,contentType:file.endsWith('.html')?'text/html':file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':file.endsWith('.png')?'image/png':'image/webp'});
 }
 return r.fulfill({status:404});
 });
 await p.goto('https://login-cd.test/');
 await p.fill('#email','guest@example.test');await p.fill('#password','test-password');await p.click('#authSubmit');
 await p.locator('#guestWelcome').waitFor();assert.equal(await p.locator('#complete').isVisible(),false);
 await p.reload();await p.locator('#guestWelcome').waitFor();assert.equal(await p.locator('#authForm').isVisible(),false);
 await p.click('#guestApply');await p.locator('#verifyAgain').waitFor();await p.evaluate(()=>localStorage.setItem('test-auth','verified'));await p.click('#refreshAccount');
 await p.locator('#applyDriver').waitFor();assert.equal(await p.locator('#complete').isVisible(),false);await p.click('#applyDriver');
 await p.locator('#applicationUsername').waitFor();await p.fill('#applicationUsername','guestname');await p.fill('#profileName','Guest Example');await p.fill('#profilePhone','9876543210');await p.fill('#address','Test permanent address');
 assert.equal(await p.locator('#optionalDocs').evaluate(el=>el.open),false);
 await p.locator('#complete button.primary').click();await p.waitForFunction(()=>window.writes?.length>0);const writes=await p.evaluate(()=>window.writes);
 assert.ok(writes.find(w=>w.path==='usernames/guestname'));assert.ok(writes.find(w=>w.path==='drivers/guest'&&w.username==='guestname'));
 const identity=writes.find(w=>w.path==='drivers/guest/private/identity');assert.deepEqual(identity.keys.sort(),['address','submittedAt']);assert.ok(!writes.some(w=>w.path==='drivers/guest/private/supplemental'));
 await p.goto('https://login-cd.test/admin/');await p.locator('#dashboard').waitFor();assert.equal(await p.locator('#authForm').isVisible(),false);await p.reload();await p.locator('#dashboard').waitFor();assert.equal(await p.locator('#authForm').isVisible(),false);
 assert.deepEqual(errors,[]);
 console.log('Guest enters without documents, explicit application collects username and address without photos, session restoration UI and reload tested at 390px (mock auth).');
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
