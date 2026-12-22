const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright');
const fixtures=new Set(['/admin/index.html','/admin/calculator.js','/admin/calculator.css','/admin/admin.css','/model.js']);
const app=fs.readFileSync('admin/index.html','utf8').replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace('</body>',`<script type="module">
import {mountAdminCalculator} from './calculator.js';
const panel=document.getElementById('adminCalculator'), dashboard=document.getElementById('dashboard');
dashboard.hidden=false;document.getElementById('account').hidden=true;document.getElementById('overview').hidden=true;mountAdminCalculator(panel);
const route=()=>panel.hidden=location.hash!=='#calculator';
window.addEventListener('hashchange',route);route();
</script></body>`);
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(!fixtures.has(url.pathname)&&!/^\/[\w-]+\.css$/.test(url.pathname)){res.writeHead(404);return res.end();}
 const ext=url.pathname.split('.').at(-1);
 res.setHeader('content-type',ext==='js'?'text/javascript':ext==='css'?'text/css':'text/html');
 res.end(url.pathname==='/admin/index.html'?app:fs.readFileSync('.'+url.pathname));
});
(async()=>{
 let browser;
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const page=await browser.newPage({viewport:{width:320,height:720}});
  await page.route('https://**/*',route=>route.abort());
  await page.goto('http://127.0.0.1:'+server.address().port+'/admin/index.html');
  assert.equal(await page.locator('#adminDock a').count(),6);
  await page.getByRole('link',{name:'Calculator'}).click();
  const panel=page.locator('#adminCalculator'),amounts=panel.getByRole('textbox',{name:'Amounts (₹)'});
  await amounts.fill('730 + 300');
  await panel.getByRole('button',{name:'Calculate'}).click();
  assert.equal(await panel.locator('output').textContent(),'₹120.90');
  assert.equal(await panel.locator('[data-calc="deduction"]').textContent(),'₹100.00');
  for(const width of [320,390,1100]){
   await page.setViewportSize({width,height:820});
   assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth),'calculator overflow at '+width);
   const columns=await panel.locator('.calc-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);
   assert.equal(columns,width>=700?2:1);
   assert.ok(await page.locator('#adminDock').evaluate(el=>el.scrollWidth<=el.clientWidth),'dock overflow at '+width);
   if(process.env.ARTIFACT_DIR)await page.screenshot({path:process.env.ARTIFACT_DIR+'/admin-calculator-'+width+'.png'});
  }
  await amounts.fill('49.99');assert.match(await panel.getByRole('alert').textContent(),/valid amounts/);
  await panel.getByRole('button',{name:'Clear'}).click();assert.equal(await amounts.inputValue(),'');
  console.log('Passed: real Admin markup and calculator at 320, 390 and 1100px in a synthetic offline browser fixture.');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
