const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright');
const paths=['/index.html','/admin/index.html'];
const server=http.createServer((req,res)=>{
 const {pathname}=new URL(req.url,'http://localhost');
 if(!/^\/(admin\/)?[\w.-]+\.(html|css|png|svg|webp)$/.test(pathname)||!fs.existsSync('.'+pathname)){res.writeHead(404);return res.end();}
 const ext=pathname.split('.').at(-1);
 res.setHeader('content-type',({html:'text/html',css:'text/css',png:'image/png',svg:'image/svg+xml',webp:'image/webp'})[ext]);
 const data=fs.readFileSync('.'+pathname);
 res.end(ext==='html'&&!new URL(req.url,'http://localhost').searchParams.has('startup-error')?data.toString().replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,''):data);
});
(async()=>{
 let browser;
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const page=await browser.newPage({viewport:{width:320,height:720},reducedMotion:'no-preference'});
  await page.route('https://**/*',route=>route.abort());
  for(const path of paths){
   await page.goto('http://127.0.0.1:'+server.address().port+path);
   const boot=page.locator('#boot'),car=boot.locator('.cd-boot-car');
   await boot.waitFor();
   const brand=path.startsWith('/admin')?'admin':'driver';
   const logo=boot.locator('.cd-boot-logo');
   assert.ok((await logo.getAttribute('src')).includes(brand+'-brand-512.png'));
   assert.equal(await logo.evaluate(async img=>{await img.decode();return img.naturalWidth}),512);
   assert.match(await boot.getAttribute('role'),/^status$/);
   assert.equal(await boot.locator('p').textContent(),'Connecting to Call Drivers…');
   const colors=[];
   for(const theme of ['dark','light']){
    await page.locator('html').evaluate((el,value)=>el.dataset.theme=value,theme);
    colors.push(await boot.evaluate(el=>getComputedStyle(el).getPropertyValue('--boot-ink')));
    for(const width of [320,390,1100]){
     await page.setViewportSize({width,height:720});
     const card=await boot.locator('.cd-boot-card').boundingBox();
     assert.ok(card.x>=0&&card.x+card.width<=width&&Math.abs(card.x+card.width/2-width/2)<1);
     if(process.env.ARTIFACT_DIR&&width===390)await page.screenshot({path:process.env.ARTIFACT_DIR+'/boot-'+(path.startsWith('/admin')?'admin':'driver')+'-'+theme+'.png'});
    }
   }
   assert.notEqual(...colors);
   const bounds=await car.evaluate(el=>{
    const anim=el.getAnimations()[0];anim.pause();
    anim.currentTime=100;const a=el.getBoundingClientRect().left;
    anim.currentTime=2300;const b=el.getBoundingClientRect().left;
    const track=el.parentNode.getBoundingClientRect();
    return {a,b,trackLeft:track.left,trackRight:track.right,carWidth:el.offsetWidth};
   });
   assert.ok(bounds.b-bounds.a>100&&bounds.a>=bounds.trackLeft&&bounds.b+bounds.carWidth<=bounds.trackRight);
   await page.emulateMedia({reducedMotion:'reduce'});
   assert.equal(await car.evaluate(el=>el.getAnimations().length),0);
   await page.emulateMedia({reducedMotion:'no-preference'});
   await boot.evaluate(el=>el.hidden=true);
   await boot.waitFor({state:'hidden'});
   assert.equal(await car.evaluate(el=>el.getAnimations().length),0);
   await page.locator('#authUI').evaluate(el=>el.hidden=false);
   assert.ok((await page.locator('#authUI').evaluate(el=>getComputedStyle(el,'::before').backgroundImage)).includes(brand+'-brand-512.png'));
   const headerLogo=page.locator('.brand-logo');
   assert.equal(await headerLogo.isVisible(),true);
   assert.ok((await headerLogo.getAttribute('src')).includes(brand+'-brand-512.png'));
   if(process.env.ARTIFACT_DIR)await page.screenshot({path:process.env.ARTIFACT_DIR+'/login-'+brand+'.png'});
   // Server deliberately doesn't serve modules: exercise the actual startup catch.
   await page.goto('http://127.0.0.1:'+server.address().port+path+'?startup-error=1');
   await boot.getByText('Unable to load. Check your connection and reload.').waitFor();
   assert.equal(await car.count(),0);
  }
  console.log('Passed: both sign-in waiting screens, three widths, dark/light, side-to-side animation, motion reduction and status removal.');
 }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
