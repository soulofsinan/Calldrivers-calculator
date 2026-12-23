const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright');
// Render real Admin HTML and styles exactly as on Home, with no backend traffic.
const fixture=fs.readFileSync('admin/index.html','utf8')
 .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
 .replace(/<link\b[^>]*href="https:[^"]+"[^>]*>/gi,'')
 .replace('</body>',`<script>
const id=x=>document.getElementById(x);
id('boot').hidden=true;id('account').hidden=true;id('dashboard').hidden=false;
id('homeSummary').hidden=false;id('overviewNav').hidden=true;
id('homeSummary').querySelector('.shortcuts').append(id('showHistory'),id('showTrips'));
id('activeTrips').textContent='No confirmed active trips to show.';
</script></body>`);
const mime={html:'text/html',css:'text/css',png:'image/png',svg:'image/svg+xml',webp:'image/webp'};
const server=http.createServer((req,res)=>{
 const file=new URL(req.url,'http://localhost').pathname.slice(1);
 if(!/^(admin\/)?[\w.-]+\.(html|css|png|svg|webp)$/.test(file)||!fs.existsSync(file)) return res.writeHead(404).end();
 res.setHeader('content-type',mime[file.split('.').at(-1)]);
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'");
 res.end(file==='admin/index.html'?fixture:fs.readFileSync(file));
});
(async()=>{
 let browser;
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try {
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const page=await browser.newPage();
  await page.route('https://**/*',route=>route.abort());
  await page.goto('http://127.0.0.1:'+server.address().port+'/admin/index.html');
  for(const width of [320,390,768,1100]){
   await page.setViewportSize({width,height:840});
   for(const theme of ['dark','light']){
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    const rows=await page.locator('#homeSummary .shortcuts').evaluate(el=>[...el.children].map(row=>{
     const r=row.getBoundingClientRect(),s=row.querySelector('svg').getBoundingClientRect(),style=getComputedStyle(row);
     const range=document.createRange();range.selectNode(row.lastChild);const t=range.getBoundingClientRect();
     return {label:row.textContent.trim(),x:r.x,right:r.right,iconX:s.x,textX:t.x,paddingRight:parseFloat(style.paddingRight),height:r.height};
    }));
    assert.deepEqual(rows.map(x=>x.label),['Manage drivers','History','Trips']);
    for(const row of rows.slice(1)){
     for(const k of ['x','right','iconX','textX','paddingRight','height']){
      assert.ok(Math.abs(row[k]-rows[0][k])<=1.1,`${width}px ${theme}: ${row.label} ${k} mismatch: ${row[k]} vs ${rows[0][k]}`);
     }
    }
    if(process.env.CD_SHORTCUT_PREVIEW&&width===390)await page.locator('#homeSummary .shortcuts').screenshot({path:process.env.CD_SHORTCUT_PREVIEW+'/shortcuts-'+theme+'.png'});
   }
  }
  console.log('Admin Home shortcuts: icons, labels, row widths, chevron placement and heights align across four viewports and both themes.');
 }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
