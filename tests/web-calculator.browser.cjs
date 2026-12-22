const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const {chromium}=require('playwright');
const mime={js:'text/javascript',css:'text/css',html:'text/html',png:'image/png',webmanifest:'application/manifest+json'};
const server=http.createServer((req,res)=>{
  let path=new URL(req.url,'http://localhost').pathname;
  if(path.endsWith('/'))path+='index.html';
  if(!/^\/(web\/[a-z0-9.-]+|admin\/calculator\.js|model\.js|sw\.js)$/.test(path)){res.writeHead(404);return res.end();}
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
    await page.goto(base+'/web/');
    await page.getByText('Ready offline. No login. Nothing saved or sent.').waitFor();
    await page.waitForFunction(()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/web/sw.js'));
    await page.getByRole('textbox',{name:'Amounts (₹)'}).fill('730 + 300');
    assert.equal(await page.locator('output').textContent(),'₹120.90');
    await context.setOffline(true);
    await page.reload();
    await page.getByRole('textbox',{name:'Amounts (₹)'}).fill('750');
    assert.equal(await page.locator('output').textContent(),'₹91.00');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.getByRole('button',{name:'Clear'}).click();
    assert.equal(await page.locator('output').textContent(),'—');
    console.log('Passed: real standalone calculator loaded, installed service worker, reloaded offline and calculated on 320px viewport.');
  }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
