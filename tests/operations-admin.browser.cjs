const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright');
const fixture=fs.readFileSync('admin/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace('</body>',`<script type="module">
import {mountTrips} from '../trip.js';
import {driverBucket,matchesDriver,driverBucketOrder} from './operations-filters.js';
import {drawFinanceList,matchFinanceRows} from './finance-history.js';
const id=s=>document.getElementById(s),auth={currentUser:{uid:'owner'}};
for(const s of ['boot','account','homeSummary','findPanel','overviewNav'])id(s).hidden=true;
for(const s of ['dashboard','overview','fleet'])id(s).hidden=false;
const ts=s=>({toMillis:()=>Date.parse(s),toDate:()=>new Date(s)});
const profiles=new Map([['a',{name:'Dia Thomas',username:'dia',phone:'9876543210',status:'approved'}],['b',{name:'Nishad R',username:'nishad',phone:'9012345678',status:'approved'}],['c',{name:'Pending driver',username:'newdriver',phone:'9090909090',status:'pending'}]]);
const displayName=d=>d?.name||'Driver';
const base={pickup:'Kozhikode',dropoff:'Feroke',driverUid:'a',amountPaise:90000};
const docs=[
 {id:'active',trip:{...base,status:'started',customerPhone:'9876540001',updatedAt:ts('2027-01-01T10:00:00Z')}},
 {id:'complete',trip:{...base,driverUid:'b',status:'completed',customerPhone:'9876540002',updatedAt:ts('2026-12-31T18:30:00Z')}},
 {id:'cancel',trip:{...base,status:'cancelled',customerPhone:'9876540003',updatedAt:ts('2026-12-29T01:00:00Z')}},
];
const signalled=new Map();
const sdk={collection:(_,name)=>({name}),doc:()=>({}),query:(ref,...filters)=>({...ref,filters}),where:(field,op,val)=>({field,op,val}),orderBy:()=>({}),limit:()=>({}),onSnapshot(ref,options,fn){queueMicrotask(()=>fn({metadata:{fromCache:false,hasPendingWrites:false},docs:docs.filter(x=>!ref.filters?.some(f=>f.field==='status')||x.id==='active').map(x=>({id:x.id,data:()=>x.trip}))}));return()=>{};}};
const tripUi=mountTrips(id('adminTrips'),{db:{},auth,sdk,role:'admin',onSummary:trusted=>{signalled.clear();for(const {trip} of trusted||[])signalled.set(trip.driverUid,trip.status);drawHome();}});
tripUi.open();tripUi.setDrivers([...profiles].map(([uid,d])=>({uid,name:d.name,ready:uid==='b'})));
function homeStatus(){return id('driverReadiness').value;}
function drawHome(){
 const rows=[...profiles].map(([uid,d])=>({d,label:driverBucket(d,d.status==='approved',uid==='b',signalled.get(uid))})).sort((a,b)=>driverBucketOrder(a.label)-driverBucketOrder(b.label));
 const out=rows.filter(({d,label})=>(!homeStatus()||homeStatus()==='all'||homeStatus()===label)&&matchesDriver(d,d.name,id('search').value));
 id('drivers').replaceChildren(...out.map(({d,label})=>{const e=document.createElement('p');e.textContent=d.name;e.dataset.bucket=label;return e;}));
}
id('driverReadiness').onchange=id('search').oninput=drawHome;
const rows=[{uid:'a',id:'1',number:3,amounts:[73000,30000],status:'paid',createdAt:ts('2027-01-01T01:00:00Z'),paidAt:ts('2027-01-01T13:00:00Z')},{uid:'b',id:'2',number:4,amounts:[75000],status:'pending',createdAt:ts('2027-01-01T03:00:00Z')}];
function drawReport(){
 const field=id('basis').value;
 drawFinanceList(id('records'),matchFinanceRows(rows.filter(r=>r[field]),profiles,displayName,id('financeFilterStatus').value,id('financeSearch').value),{field,sort:id('financeSort').value,profiles,displayName,avatar:()=>document.createElement('span'),renderActions:()=>{},empty:'No matching transactions.'});
}
id('financeFilterStatus').onchange=id('basis').onchange=id('financeSearch').oninput=drawReport;
window.showPage=name=>{id('fleet').hidden=name!=='home';id('tripPanel').hidden=name!=='trips';id('overview').hidden=name==='finance';id('report').hidden=name!=='finance';if(name==='finance')drawReport()};
drawHome();window.ready=true;
</script></body>`);
const server=http.createServer((req,res)=>{
 const {pathname}=new URL(req.url,'http://localhost');
 if(!/^\/(?:admin\/)?[\w.-]+\.(html|css|js|png|svg|webp)$/.test(pathname)||!fs.existsSync('.'+pathname)){res.writeHead(404);return res.end();}
 res.setHeader('content-type',({html:'text/html',css:'text/css',js:'text/javascript',png:'image/png',svg:'image/svg+xml',webp:'image/webp'})[pathname.split('.').at(-1)]);
 res.end(pathname==='/admin/index.html'?fixture:fs.readFileSync('.'+pathname));
});
(async()=>{
 let browser;
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 try{
 const page=await (browser=await chromium.launch({executablePath:process.env.CHROME_PATH})).newPage({viewport:{width:320,height:850}});
 page.setDefaultTimeout(7000);page.on('pageerror',e=>console.error('Page error:',e));
 await page.route('https://**/*',route=>route.abort());
 await page.goto('http://127.0.0.1:'+server.address().port+'/admin/index.html');
 await page.waitForFunction(()=>window.ready&&document.querySelector('#drivers [data-bucket="on-trip"]'));
 assert.equal(await page.locator('#fleetModes').count(),0);
 assert.equal(await page.locator('#drivers p').first().textContent(),'Pending driver');
 await page.selectOption('#driverReadiness','on-trip');
 await page.fill('#search','@dia');assert.deepEqual(await page.locator('#drivers p').allTextContents(),['Dia Thomas']);
 await page.fill('#search','9876543');assert.deepEqual(await page.locator('#drivers p').allTextContents(),['Dia Thomas']);
 await page.evaluate(()=>window.showPage('trips'));
 const trips=page.locator('#adminTrips');
 await trips.locator('.trip-filter summary').click();
 await trips.locator('[name=tripStatus]').selectOption('completed');
 await trips.getByRole('heading',{name:'Completed',exact:true}).waitFor();
 await trips.locator('[name=tripCustomerSearch]').fill('9876540002');
 await trips.locator('[name=tripFrom]').fill('2027-01-01');await trips.locator('[name=tripThrough]').fill('2027-01-01');
 assert.equal(await trips.locator('.trip-card').count(),1);
 await trips.locator('[name=tripThrough]').fill('2026-12-31');
 assert.equal(await trips.locator('.trip-card').count(),0);
 await trips.locator('[name=tripFrom]').fill('');await trips.locator('[name=tripThrough]').fill('');await trips.locator('[name=tripCustomerSearch]').fill('');
 await trips.locator('[name=tripStatus]').selectOption('cancelled');
 await trips.getByRole('heading',{name:'Cancelled',exact:true}).waitFor();
 await trips.locator('[name=tripStatus]').selectOption('active');
 await trips.getByRole('heading',{name:'In progress',exact:true}).waitFor();
 await page.evaluate(()=>window.showPage('finance'));
 await page.locator('#financeFilters > summary').click();
 for(const id of ['period','date','driver','financeFilterStatus','financeSort','basis'])assert.equal(await page.locator('#financeFilters #'+id).isVisible(),true);
 await page.selectOption('#financeFilterStatus','paid');await page.getByText('+₹120.90',{exact:true}).waitFor();assert.equal(await page.locator('#records .finance-entry').count(),1);
 await page.fill('#financeSearch','@nishad');assert.equal(await page.locator('#records .finance-entry').count(),0);
 await page.fill('#financeSearch','');
 assert.equal(await page.locator('#records').evaluate(el=>!!(el.compareDocumentPosition(document.querySelector('#export'))&Node.DOCUMENT_POSITION_FOLLOWING)),true);
 for(const width of [320,390,1100]){
  await page.setViewportSize({width,height:850});
  for(const [name,id] of [['home','fleet'],['trips','tripPanel'],['finance','report']]){
   await page.evaluate(name=>window.showPage(name),name);
   assert.ok(await page.locator('#'+id).evaluate(el=>el.scrollWidth<=el.clientWidth),'horizontal overflow on '+name+' at '+width);
   if(process.env.ARTIFACT_DIR)await page.screenshot({path:process.env.ARTIFACT_DIR+'/operations-'+name+'-'+width+'.png'});
  }
 }
 console.log('Admin Home/Trips/Finance operations fixtures passed at 320/390/1100.');
 }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
