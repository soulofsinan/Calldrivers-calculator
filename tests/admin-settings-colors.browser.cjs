// Real Admin entry and CSS, synthetic auth/database fixture only.
const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright');
const source=fs.readFileSync('tests/admin-settings-route.browser.cjs','utf8');
const firebase=source.match(/const firebase=`([\s\S]*?)`;\nconst mime=/)[1];
const mime={js:'application/javascript',html:'text/html',css:'text/css',png:'image/png',svg:'image/svg+xml',webp:'image/webp',webmanifest:'application/manifest+json'};
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://localhost');let f=url.pathname.slice(1);if(f==='admin/')f+='index.html';
  if(!/^(?:admin\/)?[\w.-]+\.(?:html|js|css|png|svg|webmanifest|webp)$/.test(f)||!fs.existsSync(f)){res.writeHead(404);return res.end();}
  res.setHeader('content-type',mime[f.split('.').at(-1)]);res.setHeader('cache-control','no-store');
  res.end(f==='firebase.js'?firebase:fs.readFileSync(f));
});
const luminance=color=>{
  const channels=color.match(/\d+/g).slice(0,3).map(x=>Number(x)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
  return .2126*channels[0]+.7152*channels[1]+.0722*channels[2];
};
const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
(async()=>{
  let browser;await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try{
    const base='http://127.0.0.1:'+server.address().port+'/admin/';
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    const p=await browser.newPage({viewport:{width:390,height:840}});
    await p.route('**/*',r=>r.request().url().startsWith(base.replace('admin/',''))?r.continue():r.abort());
    await p.goto(base+'#home');
    await p.locator('#homeSummary').waitFor();
    const intro=p.locator('.cd-settings-intro').filter({hasText:'Set up this device'});
    if(await intro.isVisible())await intro.getByRole('button',{name:'Open settings',exact:true}).click();
    const settings=p.locator('#appSettings'),gear=p.locator('#openSettings');
    if(!await settings.isVisible())await gear.click();
    await settings.waitFor();
    for(const width of [320,390,820,1100]){
      await p.setViewportSize({width,height:840});
      for(const theme of ['dark','light']){
        await settings.getByLabel('Color theme').selectOption(theme);
        await p.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);
        const colors=await settings.evaluate(el=>{
          const row=el.querySelector('.cd-settings-account button.cd-settings-link');
          const card=row.closest('.cd-settings-group'),back=el.querySelector('.cd-settings-done');
          const alerts=[...el.querySelectorAll('.chat-alert-controls button:not([hidden])')];
          const style=x=>({bg:getComputedStyle(x).backgroundColor,color:getComputedStyle(x).color});
          const button=alerts[0],pressed=button?.getAttribute('aria-pressed');
          let on=null,off=null;
          if(button){
            button.setAttribute('aria-pressed','true');on=getComputedStyle(button,'::after').backgroundColor;
            button.setAttribute('aria-pressed','false');off=getComputedStyle(button,'::after').backgroundColor;
            if(pressed===null)button.removeAttribute('aria-pressed');else button.setAttribute('aria-pressed',pressed);
          }
          return {row:style(row),label:style(row.querySelector('.cd-setting-label')),card:style(card),back:style(back),alerts:alerts.map(style),on,off,overflows:el.scrollWidth>el.clientWidth};
        });
        const dark=theme==='dark',surface=dark?'rgb(28, 28, 30)':'rgb(255, 255, 255)',ink=dark?'rgb(248, 248, 250)':'rgb(16, 16, 20)';
        assert.equal(colors.card.bg,surface);assert.equal(colors.back.bg,surface);
        assert.equal(colors.row.bg,'rgba(0, 0, 0, 0)');assert.equal(colors.row.color,ink);
        assert.ok(colors.alerts.length,'notification rows must be present');
        for(const alert of colors.alerts){assert.equal(alert.bg,'rgba(0, 0, 0, 0)');assert.equal(alert.color,ink);assert.ok(contrast(alert.color,surface)>=4.5);}
        assert.ok(contrast(colors.label.color,surface)>=4.5);assert.ok(contrast(colors.back.color,surface)>=4.5);
        assert.equal(colors.on,'rgb(52, 199, 89)');assert.equal(colors.off,dark?'rgb(85, 85, 92)':'rgb(127, 129, 142)');
        assert.equal(colors.overflows,false);
        if(process.env.ARTIFACT_DIR)await p.screenshot({path:process.env.ARTIFACT_DIR+'/admin-settings-'+theme+'-'+width+'.png'});
      }
      await settings.getByRole('button',{name:/^Profile Settings/}).click();
      await p.locator('#adminProfilePage').waitFor();assert.equal(await settings.isVisible(),false);
      await p.locator('#backProfileSettings').click();await settings.waitFor();
      await settings.getByRole('button',{name:'Back to app pages'}).click();await p.locator('#homeSummary').waitFor();
      await gear.click();await settings.waitFor();
    }
    console.log('Admin inline Settings actual entry passes dark/light colors, contrast, switches and Profile/Back at 320/390/820/1100.');
  }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
