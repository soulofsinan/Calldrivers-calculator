const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright');
const mime={js:'text/javascript',css:'text/css',html:'text/html',png:'image/png',webmanifest:'application/manifest+json'};
const server=http.createServer((req,res)=>{
  let path=new URL(req.url,'http://localhost').pathname;
  if(path.endsWith('/'))path+='index.html';
  if(!/^\/(web\/[a-z0-9.-]+|admin\/calculator\.js|model\.js|read-more\.js|read-more\.css|sw\.js)$/.test(path)){res.writeHead(404);return res.end();}
  try{res.setHeader('content-type',mime[path.split('.').at(-1)]||'text/plain');res.end(fs.readFileSync('.'+path));}
  catch{res.writeHead(404);res.end();}
});
(async()=>{
  let browser;
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    const context=await browser.newContext({viewport:{width:320,height:720}});
    const page=await context.newPage(),base='http://127.0.0.1:'+server.address().port;
    const outside=[];
    page.on('request',req=>{if(!req.url().startsWith(base+'/'))outside.push(req.url());});
    await page.goto(base+'/web/');
    await page.getByText('Ready offline. No login. Amounts are never saved or sent.').waitFor();
    await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/web/sw.js'));
    await page.getByRole('textbox',{name:'Amounts (₹)'}).fill('730 + 300');
    assert.equal(await page.locator('output').textContent(),'₹279.00');
    assert.equal(await page.locator('[data-calc="gross"]').textContent(),'₹1030.00');
    assert.equal(await page.locator('[data-calc="deduction"]').textContent(),'₹100.00');
    assert.equal(await page.locator('[data-calc="net"]').textContent(),'₹930.00');
    const settings=page.locator('.calc-settings');
    await settings.locator('summary').click();
    await page.getByLabel('Deduction per amount (₹)').fill('25.50');
    await page.getByLabel('Percentage (%)').fill('12.75');
    await page.getByRole('button',{name:'Apply',exact:true}).click();
    assert.equal(await page.locator('output').textContent(),'₹124.82');
    assert.equal(await page.locator('#currentTerms').textContent(),'−₹25.5 · 12.75%');
    const theme=page.getByRole('switch',{name:'Night mode'});
    assert.equal(await theme.getAttribute('aria-checked'),'true');
    await theme.click();
    await context.setOffline(true);
    await page.reload();
    await page.waitForFunction(()=>document.documentElement.dataset.theme==='light' && document.querySelector('#appearance').getAttribute('aria-checked')==='false');
    await theme.click();
    assert.equal(await page.locator('#currentTerms').textContent(),'−₹25.5 · 12.75%');
    await page.getByRole('textbox',{name:'Amounts (₹)'}).fill('100 + 200');
    assert.equal(await page.locator('output').textContent(),'₹31.75');
    await settings.locator('summary').click();
    await page.getByRole('button',{name:'Reset default'}).click();
    assert.equal(await page.locator('output').textContent(),'₹60.00');
    assert.equal(await page.locator('#currentTerms').textContent(),'−₹50 · 30%');
    await settings.locator('summary').click();
    for(const width of [320,390,1100]){
      await page.setViewportSize({width,height:840});
      await page.reload();
      assert.equal(await page.locator('.brand img').evaluate(async img=>{await img.decode();return img.naturalWidth}),512);
      assert.match(await page.locator('.brand img').getAttribute('src'),/calculator-brand-512\.png/);
      const full=page.getByRole('button',{name:'Show full',exact:true});
      await full.waitFor();
      await full.click();
      assert.equal(await page.getByRole('button',{name:'Show less',exact:true}).isVisible(),true);
      assert.equal(await page.locator('p[data-read-more]').isVisible(),true);
      await page.getByRole('button',{name:'Show less',exact:true}).click();
      const input=page.getByRole('textbox',{name:'Amounts (₹)'});
      await input.fill('750');
      assert.equal(await page.locator('output').textContent(),'₹210.00');
      await input.fill('730,\n300');
      assert.equal(await page.locator('output').textContent(),'₹279.00');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await settings.locator('summary').click();
      assert.equal(await page.getByLabel('Percentage (%)').inputValue(),'30');
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      await settings.locator('summary').click();
      assert.equal(await page.locator('.workspace').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),width>700?2:1);
      if(process.env.CD_WEB_SCREENSHOTS)await page.screenshot({path:process.env.CD_WEB_SCREENSHOTS+'/calculator-'+width+'.png',fullPage:true});
      await input.fill('49.99');
      assert.equal(await input.getAttribute('aria-invalid'),'true');
      assert.equal(await page.locator('#adminCalcDetails').isVisible(),false);
      await page.getByRole('button',{name:'Clear'}).click();
      assert.equal(await page.locator('output').textContent(),'—');
      assert.equal(await input.inputValue(),'');
      assert.equal(await input.getAttribute('aria-invalid'),'false');
    }
    assert.deepEqual(outside,[]);
    console.log('Passed: standalone calculator installed and reloaded offline on 320/390/1100px, live multi-amount result, breakdown, validation, clear and no external requests.');
  }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
