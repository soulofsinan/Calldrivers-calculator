const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright');
const fixture=fs.readFileSync('admin/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace('</body>',`<script type="module">
import {details} from './details.js';
const id=x=>document.getElementById(x);
id('boot').hidden=true;id('account').hidden=true;id('dashboard').hidden=false;
id('overviewNav').hidden=true;
const view=details({}, {currentUser:{uid:'admin-test'}},()=>{},()=>{},()=>{},true);
const d={name:'Synthetic Driver',username:'test_driver',phone:'9999999999',status:'approved',profileComplete:true,reviewedAt:{toMillis:()=>1}};
window.showDriver=(key)=>view.draw(key,d,null,true);
showDriver('short');
</script></body>`);
const mock=`
export const doc=(_,...parts)=>parts.join('/');
export const getDocFromServer=async path=>{
 const [,uid,,type]=path.split('/');
 const addresses={short:'Test Lane',long:'Synthetic Street\\n'+('A'.repeat(220)),legacy:null,missing:null};
 return {data:()=>type==='identity'?{address:addresses[uid]}:uid==='legacy'?{currentAddress:'Legacy Road'}:undefined};
};
export const serverTimestamp=()=>1,runTransaction=()=>{},updateDoc=()=>{},collection=()=>{},writeBatch=()=>{};
export const signInWithEmailAndPassword=()=>{},onAuthStateChanged=()=>{},sendEmailVerification=()=>{},sendPasswordResetEmail=()=>{},signOut=()=>{},reload=()=>{};
`;
const mime={html:'text/html',js:'text/javascript',css:'text/css',png:'image/png',svg:'image/svg+xml',webp:'image/webp'};
const server=http.createServer((req,res)=>{
 const p=new URL(req.url,'http://localhost').pathname;
 if(p==='/firebase.js'){res.setHeader('content-type',mime.js);return res.end(mock)}
 const file=p.slice(1);
 if(!/^(admin\/)?[\w.-]+\.(html|js|css|png|svg|webp)$/.test(file)||!fs.existsSync(file)){res.writeHead(404);return res.end()}
 res.setHeader('content-type',mime[file.split('.').pop()]);res.end(file==='admin/index.html'?fixture:fs.readFileSync(file));
});
(async()=>{
 let b;await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  b=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const page=await b.newPage({viewport:{width:320,height:840}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://**/*',r=>r.abort());
  await page.goto('http://127.0.0.1:'+server.address().port+'/admin/index.html');
  for(const width of [320,390,1100]){
   await page.setViewportSize({width,height:840});
   for(const theme of ['dark','light']){
    await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    for(const [key,value] of [['short','Test Lane'],['long','Synthetic Street\n'+'A'.repeat(220)],['legacy','Legacy Road'],['missing','Not supplied']]){
     await page.evaluate(key=>showDriver(key),key);
     await page.getByRole('button',{name:'Review driver profile'}).click();
     const card=page.locator('.driver-address-card');
     await card.waitFor();assert.equal(await card.locator('dt').textContent(),'Address');
     assert.equal(await card.locator('dd').textContent(),value);
     assert.equal(await page.getByText('No optional documents uploaded.').isVisible(),true);
     const geometry=await card.evaluate(el=>{const c=el.getBoundingClientRect(),v=el.querySelector('dd').getBoundingClientRect(),t=el.querySelector('dt').getBoundingClientRect();return{left:v.left-c.left,right:c.right-v.right,top:t.top-c.top,bottom:c.bottom-v.bottom,noOverflow:el.scrollWidth<=el.clientWidth,valueColor:getComputedStyle(el.querySelector('dd')).color,labelColor:getComputedStyle(el.querySelector('dt')).color,wrap:getComputedStyle(el.querySelector('dd')).overflowWrap};});
     assert.ok(geometry.left>=16&&geometry.right>=16&&geometry.top>=14&&geometry.bottom>=14);
     assert.equal(geometry.noOverflow,true);assert.equal(geometry.wrap,'anywhere');assert.notEqual(geometry.valueColor,geometry.labelColor);
     if(process.env.CD_ADDRESS_PREVIEW&&width===390&&key==='short')await page.screenshot({path:process.env.CD_ADDRESS_PREVIEW+'/address-'+theme+'.png'});
    }
   }
  }
  assert.deepEqual(errors,[]);console.log('Admin address: actual driver detail markup, short/long/legacy/missing address, 320/390/1100, light/dark, padding, contrast and wrapping PASS.');
 } finally {await b?.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
