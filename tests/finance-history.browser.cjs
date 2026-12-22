const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright');
const fixture=fs.readFileSync('admin/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace('</body>',`<script type="module">
import {drawFinanceList,matchFinanceRows} from './finance-history.js';
const id=s=>document.getElementById(s);
for(const s of ['boot','account','overview'])id(s).hidden=true;
for(const s of ['dashboard','report'])id(s).hidden=false;
const ts=iso=>({toMillis:()=>Date.parse(iso),toDate:()=>new Date(iso)});
const profiles=new Map([
 ['dia',{name:'Dia Thomas',username:'dia'}],
 ['nis',{name:'Nishad വളരെ നീളമുള്ള പേര്',username:'nishad'}]
]),displayName=p=>p?.name||'Driver';
const rows=[
 {id:'one',uid:'dia',number:3,status:'paid',amounts:[73000,30000],createdAt:ts('2026-12-31T18:00:00Z'),paidAt:ts('2026-12-31T19:00:00Z')},
 {id:'two',uid:'nis',number:4,status:'pending',amounts:[75000],createdAt:ts('2026-12-31T19:01:00Z')},
 {id:'three',uid:'dia',number:5,status:'paid',amounts:[30000],createdAt:ts('2027-01-01T15:00:00Z'),paidAt:ts('2027-01-03T02:00:00Z')},
];
const avatar=(uid,name)=>{
 const n=document.createElement(uid==='dia'?'img':'span');n.className='driver-avatar';
 if(uid==='dia'){n.alt='';n.src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="#8abaff"/><circle cx="12" cy="9" r="4" fill="#304069"/><path d="M4 23a8 8 0 1 1 16 0" fill="#304069"/></svg>');}
 else n.textContent=name.slice(0,2).toUpperCase();return n;
};
const renderActions=(target,row,amount,paid)=>{
 for(const label of [paid?'Mark pending':'Mark paid','Payment audit / receipt']){
  const element=document.createElement('button');element.textContent=label;
  element.onclick=()=>document.body.dataset.testFinance=row.id+':'+label;
  target.append(element);
 }
};
function render(){
 const field=id('basis').value,sort=id('financeSort').value;
 const relevant=rows.filter(row=>row[field]).sort((a,b)=>sort==='oldest'?a[field].toMillis()-b[field].toMillis():b[field].toMillis()-a[field].toMillis());
 const visible=matchFinanceRows(relevant,profiles,displayName,id('financeFilterStatus').value,id('financeSearch').value);
 drawFinanceList(id('records'),visible,{profiles,displayName,field,sort,avatar,renderActions,empty:'No transactions match your filters.'});
}
for(const s of ['basis','financeSort','financeFilterStatus'])id(s).onchange=render;
id('financeSearch').oninput=render;render();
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
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const page=await browser.newPage({viewport:{width:320,height:850}});
  await page.route('https://**/*',route=>route.abort());
  await page.goto('http://127.0.0.1:'+server.address().port+'/admin/index.html#history');
  const records=page.locator('#records');
  await records.locator('.finance-entry').first().waitFor();
  const groups=()=>records.locator('.finance-month-header h4').allTextContents();
  assert.deepEqual(await groups(),['January 2027','December 2026']);
  await records.getByText('+₹120.90',{exact:true}).waitFor();
  await records.getByText('₹91.00',{exact:true}).waitFor();
  await records.locator('img.driver-avatar').first().waitFor();
  await page.locator('#financeFilters > summary').click();
  await page.selectOption('#financeSort','oldest');
  assert.deepEqual(await groups(),['December 2026','January 2027']);
  await page.selectOption('#basis','paidAt');
  assert.deepEqual(await groups(),['January 2027']);
  await records.getByText('₹153.40 paid',{exact:true}).waitFor();
  await page.selectOption('#basis','createdAt');
  await page.selectOption('#financeFilterStatus','pending');
  await records.getByText('₹91.00 pending',{exact:true}).waitFor();
  await page.fill('#financeSearch','@nishad CD00000004');
  assert.equal(await records.locator('.finance-entry').count(),1);
  await page.fill('#financeSearch','@dia');
  assert.equal(await records.locator('.finance-entry').count(),0);
  await page.selectOption('#financeFilterStatus','paid');
  assert.equal(await records.locator('.finance-entry').count(),2);
  await page.fill('#financeSearch','');
  await page.selectOption('#financeFilterStatus','');
  await page.selectOption('#financeSort','newest');
  await page.locator('#financeFilters > summary').click();
  for(const theme of ['dark','light']){
   await page.locator('html').evaluate((e,t)=>e.dataset.theme=t,theme);
   for(const width of [320,390,1100]){
    await page.setViewportSize({width,height:850});
    assert.ok(await page.locator('#report').evaluate(el=>el.scrollWidth<=el.clientWidth));
    if(process.env.ARTIFACT_DIR)await page.screenshot({path:process.env.ARTIFACT_DIR+'/finance-'+theme+'-'+width+'.png'});
   }
  }
  const record=records.locator('[data-record="one"]');
  await record.locator('summary').click();
  await record.getByText('₹730.00 + ₹300.00',{exact:true}).waitFor();
  await record.getByRole('button',{name:'Mark pending'}).click();
  assert.equal(await page.locator('body').getAttribute('data-test-finance'),'one:Mark pending');
  await record.getByRole('button',{name:'Payment audit / receipt'}).click();
  assert.equal(await page.locator('body').getAttribute('data-test-finance'),'one:Payment audit / receipt');
  console.log('Passed browser finance: monthly IST grouping, timestamp basis, search/status, paid/pending amounts, avatars, row actions and responsive light/dark.');
 }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
