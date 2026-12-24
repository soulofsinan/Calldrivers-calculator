// Exercise the actual Admin entry point with isolated, synthetic Firebase state.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright');
const firebase=`
const user={uid:'mock-admin',email:'mock-admin@example.test',emailVerified:true,getIdToken:async()=>{}};
export const auth={currentUser:null},connect=()=>({app:{},auth,db:{}}),supportsProfiles=async()=>true;
const meta={fromCache:false,hasPendingWrites:false};
let profile={username:'demo_admin'};
const docSnap=(path,data)=>({id:path.split('/').at(-1),ref:path,metadata:meta,data:()=>data,exists:()=>!!data});
const dataFor=path=>path==='admins/mock-admin'?{managed:false}:path==='adminProfiles/mock-admin'?profile:undefined;
const empty={metadata:meta,docs:[],empty:true,size:0,forEach:fn=>{}};
const ts={toMillis:()=>Date.now(),toDate:()=>new Date()};
const rows={
 drivers:[docSnap('drivers/ready-demo',{status:'approved',profileComplete:true,username:'ready_demo',name:'Ready Demo',phone:'9876543210',reviewedAt:ts}),docSnap('drivers/pending-demo',{status:'pending',profileComplete:true,username:'pending_demo',name:'Pending Demo',phone:'9876543211'})],
 availability:[docSnap('availability/ready-demo',{updatedAt:ts})],
 calculations:[docSnap('calculations/demo-paid',{uid:'ready-demo',amounts:[73000],status:'paid',createdAt:ts,number:1}),docSnap('calculations/demo-pending',{uid:'ready-demo',amounts:[30000],status:'pending',createdAt:ts,number:2})]
};
const collectionSnap=path=>{const docs=rows[path]||[];return {...empty,docs,empty:!docs.length,size:docs.length,forEach:fn=>docs.forEach(fn)};};
export const doc=(_,...parts)=>parts.join('/'), collection=(_,...parts)=>parts.join('/'), query=(ref,...args)=>ref;
export const getDocFromServer=async path=>docSnap(path,dataFor(path)),getDocsFromServer=async path=>empty;
export function onSnapshot(path, opts, callback) {
 const cb=typeof opts==='function'?opts:callback;
 let active=true;
 queueMicrotask(()=>{if(active)cb(path.includes('/')&&!path.endsWith('/messages')?docSnap(path,dataFor(path)):collectionSnap(path))});
 return ()=>{active=false};
}
let authListener;
export function onAuthStateChanged(a,fn){authListener=fn;a.currentUser=localStorage.getItem('fixture-signed-out')?null:user;queueMicrotask(()=>fn(a.currentUser));}
export async function signOut(a){localStorage.setItem('fixture-signed-out','yes');a.currentUser=null;authListener(null);}
export const signInWithEmailAndPassword=async()=>{},createUserWithEmailAndPassword=async()=>{},sendEmailVerification=async()=>{},reload=async()=>{},sendPasswordResetEmail=async()=>{window.mockReset=true;};
export const EmailAuthProvider={credential:()=>{}},reauthenticateWithCredential=async()=>{},createProvisioningAuth=()=>({}),verifyBeforeUpdateEmail=async()=>{};
export const serverTimestamp=()=>new Date(),deleteField=()=>null,limit=()=>{},orderBy=()=>{},where=()=>{},startAfter=()=>{},documentId=()=>'id';
export const Bytes={fromUint8Array:x=>({toUint8Array:()=>x})},Timestamp={fromMillis:x=>new Date(x),fromDate:x=>x},GeoPoint=class{};
export const setDoc=async()=>{},deleteDoc=async()=>{},updateDoc=async(path,data)=>{if(path==='adminProfiles/mock-admin')profile={...profile,...data};};
export const writeBatch=()=>{let writes=[];return {set(path,data){writes.push([path,data]);},delete(){},update(){},async commit(){for(const [path,data] of writes)if(path==='adminProfiles/mock-admin')profile={...profile,...data};}}};
export const runTransaction=async(_,fn)=>fn({get:getDocFromServer,set(){},update(){},delete(){}});
`;
const mime={js:'application/javascript',html:'text/html',css:'text/css',png:'image/png',svg:'image/svg+xml',webp:'image/webp',webmanifest:'application/manifest+json'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');let f=url.pathname.slice(1);if(f==='admin/')f+='index.html';
 if(!/^(?:admin\/)?[\w.-]+\.(?:html|js|css|png|svg|webmanifest|webp)$/.test(f)||!fs.existsSync(f)){res.writeHead(404);return res.end();}
 res.setHeader('content-type',mime[f.split('.').at(-1)]);res.setHeader('cache-control','no-store');
 res.end(f==='firebase.js'?firebase:fs.readFileSync(f));
});
// Exactly four equally wide occupied tracks. Measuring overflow alone failed
// to catch the two empty tracks left by the old six-tab calculator stylesheet.
async function checkDock(dock, width, theme, inChat=false) {
 const result=await dock.evaluate(el=>{
  const style=getComputedStyle(el),rect=el.getBoundingClientRect(),num=p=>parseFloat(style[p])||0;
  const left=rect.left+num('borderLeftWidth')+num('paddingLeft'),right=rect.right-num('borderRightWidth')-num('paddingRight');
  const center=rect=>(rect.left+rect.right)/2;
  return {cols:style.gridTemplateColumns.split(/\s+/).map(parseFloat),left,right,outerLeft:rect.left,outerRight:rect.right,
   gap:num('columnGap'),overflow:el.scrollWidth>el.clientWidth,deviceWidth:innerWidth,theme:document.documentElement.dataset.theme,
   links:[...el.querySelectorAll(':scope > a')].map(a=>{const r=a.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,height:r.height,
    iconCenter:center(a.querySelector('svg').getBoundingClientRect()),labelCenter:center(a.querySelector('span').getBoundingClientRect())};})};
 });
 const where=`${width}px ${theme}${inChat?' chat':''}`,near=(a,b,what)=>assert.ok(Math.abs(a-b)<1.1,`${where}: ${what} ${a} != ${b}`);
 assert.equal(result.theme,theme);
 assert.equal(result.cols.length,4,where+': exactly four tracks');
 assert.equal(result.links.length,4,where+': exactly four occupied tracks');
 assert.equal(result.overflow,false,where+': no overflow');
 assert.ok(result.outerLeft>=0&&result.outerRight<=result.deviceWidth+.5,where+': within viewport');
 near(result.outerLeft,result.deviceWidth-result.outerRight,'balanced outer margins');
 const track=(result.right-result.left-3*result.gap)/4;
 for(const [i,link] of result.links.entries()){
  near(result.cols[i],track,'equal computed track width');
  near(link.width,track,'equal tab width');
  near(link.left,result.left+i*(track+result.gap),'no vacant or drifting tracks');
  near(link.iconCenter,(link.left+link.right)/2,'centered icon');
  near(link.labelCenter,(link.left+link.right)/2,'centered text');
  assert.ok(link.height>=44,where+': touch target');
 }
 near(result.links[3].right,result.right,'last tab reaches usable end');
}
(async()=>{
 let browser;
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  const base='http://127.0.0.1:'+server.address().port+'/admin/';
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const p=await browser.newPage({viewport:{width:390,height:840}});
  await p.route('**/*',r=>r.request().url().startsWith(base.replace('admin/',''))?r.continue():r.abort());
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.goto(base+'#home');await p.locator('#homeSummary').waitFor();await p.locator('#adminHeroName').filter({hasText:'@demo_admin'}).waitFor({state:'attached'});
  const intro=p.locator('.cd-settings-intro').filter({hasText:'Set up this device'});
  if(await intro.isVisible())await intro.getByRole('button',{name:'Open settings',exact:true}).click();
  const dock=p.locator('#adminDock'), settings=p.getByRole('button',{name:'Settings',exact:true}), page=p.locator('#appSettings'), profile=p.locator('#adminProfilePage');
  const tabs=await dock.getByRole('link').allTextContents();
  assert.deepEqual(tabs,['Home','Drivers','Accounts','Bulk']);
  for(const width of [320,390,820,1100]){
   await p.setViewportSize({width,height:840});
   await settings.click();await page.waitFor();
   assert.equal(await p.locator('#dashboard').isVisible(),true);
   assert.equal(await dock.isVisible(),true);
   assert.equal(await settings.getAttribute('aria-current'),'page');
   assert.equal(await dock.locator('[aria-current="page"]').count(),0);
   assert.equal(await p.locator('#logout').isVisible(),false);
   assert.equal(await page.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
   assert.equal(await dock.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
   await page.getByLabel('Color theme').selectOption('light');
   await checkDock(dock,width,'light');
   await page.getByLabel('Color theme').selectOption('dark');
   await checkDock(dock,width,'dark');
   await page.getByRole('button',{name:/^Profile Settings/}).click();
   await profile.waitFor();
   assert.equal(await page.isVisible(),false);
   assert.equal(await settings.getAttribute('aria-current'),'page');
   assert.equal(await p.getByRole('heading',{name:'Profile Settings',exact:true}).isVisible(),true);
   assert.equal(await p.locator('#logout').isVisible(),true);
   assert.equal(await profile.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
   await p.locator('#backProfileSettings').click();await page.waitFor();
   assert.equal(await profile.isVisible(),false);
   await page.getByRole('button',{name:'Back to app pages'}).click();await p.locator('#homeSummary').waitFor();
  }
  await settings.click();await page.getByRole('button',{name:/^Profile Settings/}).click();await profile.waitFor();
  await p.getByRole('button',{name:'Edit',exact:true}).click();
  await p.locator('.admin-editor-username > summary').click();
  await p.locator('#adminUsername').fill('renamed_admin');await p.getByRole('button',{name:'Save username'}).click();
  await p.getByText('Username saved. Use your email on a new device.').waitFor();
  p.once('dialog',dialog=>dialog.accept());
  await p.getByRole('button',{name:'Change password by email'}).click();
  await p.getByText('Password change link sent. Open your admin inbox.').waitFor();
  assert.equal(await p.evaluate(()=>mockReset),true);
  await p.locator('#backProfileSettings').click();await page.waitFor();
  assert.equal(await page.getByText('@renamed_admin',{exact:true}).isVisible(),true);
  await page.getByRole('button',{name:'Manage added drivers'}).click();
  await p.locator('#adminManagedCredentials').waitFor();
  assert.equal(await p.locator('#adminManagedCredentials').evaluate(el=>el.open),true);
  await p.locator('#backProfileSettings').click();await page.waitFor();
  for(const [label,id] of [['Home','homeSummary'],['Accounts','report'],['Drivers','findPanel'],['Bulk','adminBulk']]){
   await dock.getByRole('link',{name:label,exact:true}).click();
   await p.locator('#'+id).waitFor();
   assert.equal(await page.isVisible(),false);assert.equal(await profile.isVisible(),false);assert.equal(await p.locator('#logout').isVisible(),false);
  }
  await dock.getByRole('link',{name:'Drivers',exact:true}).click();await p.locator('#findPanel').waitFor();
  await p.locator('#driverSectionNav').getByRole('link',{name:'Chats',exact:true}).click();await p.locator('#adminChatPage').waitFor();
  assert.equal(await dock.getByRole('link',{name:'Drivers'}).getAttribute('aria-current'),'page');
  await p.evaluate(()=>location.hash='#chat/ready-demo');await p.locator('.driver-chat #adminDock').waitFor();
  for(const width of [320,390,820,1100]) {
   await p.setViewportSize({width,height:840});
   for(const theme of ['light','dark']) {
    await p.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    await checkDock(dock,width,theme,true);
   }
  }
  await dock.getByRole('link',{name:'Drivers',exact:true}).click();await p.locator('#findPanel').waitFor();
  assert.equal(await p.locator('#dashboard > #adminDock').count(),1);
  await dock.getByRole('link',{name:'Accounts',exact:true}).click();await p.locator('#report').waitFor();
  assert.equal(await p.locator('#adminCalculator').isVisible(),true);
  assert.equal(await p.locator('#adminCalculator').evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('#report'))&Node.DOCUMENT_POSITION_FOLLOWING)),true);
  await p.locator('#adminCalculator').getByRole('textbox',{name:'Amounts (₹)'}).fill('730 + 300');
  await p.locator('#adminCalculator').getByRole('button',{name:'Calculate'}).click();
  assert.equal(await p.locator('#adminCalculator output').textContent(),'₹120.90');
  for(const alias of ['#calculator','#history','#finance']){
   await p.evaluate(hash=>location.hash=hash,alias);await p.waitForFunction(hash=>location.hash===hash,alias);
   assert.equal(await p.locator('#adminCalculator').isVisible(),true);assert.equal(await p.locator('#report').isVisible(),true);
   assert.equal(await dock.getByRole('link',{name:'Accounts'}).getAttribute('aria-current'),'page');
  }
  await settings.click();await page.waitFor();
  await page.getByRole('button',{name:'Back to app pages'}).click();await p.locator('#report').waitFor();assert.ok(p.url().endsWith('#finance'));
  await p.getByRole('link',{name:'CD Admin Home'}).click();await p.locator('#homeSummary').waitFor();
  await p.locator('#stats .metric-link[href="#drivers/ready"] strong').filter({hasText:'1'}).waitFor();
  await p.locator('#stats').getByRole('link',{name:/Ready for trip/}).click();await p.waitForFunction(()=>document.querySelector('#driverReadiness').value==='ready');
  assert.equal(await p.locator('#drivers').getByText('Ready Demo',{exact:true}).isVisible(),true);
  assert.equal(await p.locator('#drivers').getByText('Pending Demo',{exact:true}).count(),0);
  await p.locator('#drivers').getByRole('button',{name:'Assign trip'}).click();await p.locator('#tripPanel').waitFor();
  assert.equal(await p.locator('#adminTrips select[name=driver]').inputValue(),'ready-demo');
  await p.getByRole('link',{name:'CD Admin Home'}).click();await p.locator('#homeSummary').waitFor();
  await p.locator('#stats').getByRole('link',{name:/Pending review/}).click();await p.waitForFunction(()=>document.querySelector('#driverReadiness').value==='pending');
  assert.equal(await p.locator('#drivers').getByText('Pending Demo',{exact:true}).isVisible(),true);
  assert.equal(await p.locator('#drivers').getByText('Ready Demo',{exact:true}).count(),0);
  await p.getByRole('link',{name:'CD Admin Home'}).click();await p.locator('#homeSummary').waitFor();
  for(const [status,id,amount] of [['paid','demo-paid','₹88.40'],['pending','demo-pending','₹32.50']]){
   await p.locator('#dailyMoney .metric-link[href="#accounts/'+status+'"]').click();
   await p.locator('#records [data-record="'+id+'"]').waitFor();
   assert.equal(await p.locator('#financeFilterStatus').inputValue(),status);
   assert.equal(await p.locator('#records [data-record]').count(),1);
   assert.ok((await p.locator('#totals').innerText()).includes(amount));
   await p.getByRole('link',{name:'CD Admin Home'}).click();await p.locator('#homeSummary').waitFor();
  }
  await p.evaluate(()=>location.hash='#profile');await profile.waitFor();
  assert.ok(p.url().endsWith('#settings/profile'));
  await p.locator('#logout').click();await p.locator('#authForm').waitFor();
  assert.equal(await profile.isVisible(),false);assert.equal(await page.isVisible(),false);assert.equal(await dock.isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log('Actual Admin entry: equal four-tab dock across 4 widths and 2 themes in normal and chat views; Settings/Profile, account edits, KPI routes, sign-out passed.');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
