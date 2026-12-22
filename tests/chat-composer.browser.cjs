// Exercising both roles' shared composer against real Chromium with fake media
// and Firestore. No real microphone or network data is used.
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({
    executablePath:process.env.CHROME_PATH,
    args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'],
  });
  try{
    const page=await browser.newPage({viewport:{width:320,height:650}});
    page.setDefaultTimeout(12000);
    const errors=[];
    page.on('pageerror',e=>errors.push(String(e)));
    await page.route('https://composer.test/**',async route=>{
      const pathname=new URL(route.request().url()).pathname.slice(1);
      if(['chat.js','chat-media.js','styles.css','chat.css','interface.css','ios.css'].includes(pathname)){
        return route.fulfill({body:readFileSync(pathname,'utf8'),contentType:pathname.endsWith('.css')?'text/css':'application/javascript'});
      }
      return route.fulfill({body:'<!doctype html><html data-theme="dark"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/chat.css"><link rel="stylesheet" href="/interface.css"><link rel="stylesheet" href="/ios.css"><body class="cd-app"><div id="host"><section id="room"></section><nav id="driverTabs"><button>Profile</button></nav><nav id="adminDock"><a href="#home">Home</a></nav></div>',contentType:'text/html'});
    });
    await page.goto('https://composer.test/');
    for(const role of ['driver','admin']){
      await page.evaluate(async role=>{
        window.chatWidget?.dispose();
        window.transactions=[];
        const {mountChat}=await import('/chat.js');
        const auth={currentUser:{uid:role==='admin'?'ops':'driver'}};
        const sdk={
          collection:()=>({}), doc:(_, ...args)=>({path:args.join('/')||'messages/fake',id:'fake'}),
          limit:()=>{},orderBy:()=>{},query:()=>{},serverTimestamp:()=>null,
          Bytes:{fromUint8Array:a=>a},getDocFromServer:async()=>({data:()=>null}),
          onSnapshot(_query,_options,f){queueMicrotask(()=>f({metadata:{fromCache:false},docs:[]}));return ()=>{};},
          async runTransaction(_db,fn){const writes=[];await fn({set:(ref,data)=>writes.push([ref.path,data.text])});window.transactions.push(writes);},
        };
        window.chatWidget=mountChat(document.querySelector('#room'),{db:{},auth,sdk,role});
        window.chatWidget.open('driver',{ready:true,name:'Driver'});
      },role);
      for(const [width,height] of [[320,650],[390,740],[1100,840]]){
        await page.setViewportSize({width,height});
        await page.waitForFunction(()=>Math.abs(document.querySelector('#room').getBoundingClientRect().width-visualViewport.width)<1);
        const capsule=await page.locator('.chat-compose-capsule').boundingBox();
        const entry=await page.getByRole('textbox',{name:'Message'}).boundingBox();
        const emoji=await page.getByRole('button',{name:'Choose emoji'}).boundingBox();
        const clip=await page.getByRole('button',{name:'Add photo'}).boundingBox();
        const camera=await page.getByRole('button',{name:'Take photo'}).boundingBox();
        const mic=await page.getByRole('button',{name:'Record voice'}).boundingBox();
        assert.equal(await page.getByRole('textbox',{name:'Message'}).evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
        assert.equal(await page.getByRole('textbox',{name:'Message'}).evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
        assert.ok(emoji.x>=capsule.x && emoji.x+emoji.width<=entry.x);
        assert.ok(entry.x+entry.width<=clip.x && clip.x+clip.width<=camera.x);
        assert.ok(camera.x+camera.width<=capsule.x+capsule.width);
        assert.ok(mic.x>=capsule.x+capsule.width && mic.x+mic.width<=width);
        assert.ok(Math.abs(mic.width-mic.height)<1);
        assert.equal(await page.getByRole('button',{name:'Send',exact:true}).isVisible(),false);
        await page.getByRole('textbox',{name:'Message'}).fill('draft');
        assert.equal(await page.getByRole('button',{name:'Record voice'}).isVisible(),false);
        assert.equal((await page.getByRole('button',{name:'Send',exact:true}).boundingBox()).x,mic.x);
        await page.getByRole('textbox',{name:'Message'}).fill('');
      }
      await page.getByRole('button',{name:'Choose emoji'}).click();
      await page.getByRole('button',{name:'👍',exact:true}).click();
      assert.equal(await page.getByRole('textbox',{name:'Message'}).inputValue(),'👍');
      await page.getByRole('button',{name:'Send',exact:true}).click();
      assert.equal(await page.evaluate(()=>window.transactions[0][0][1]),'👍');
      const chooser=page.waitForEvent('filechooser');
      await page.getByRole('button',{name:'Take photo'}).click();
      assert.equal(await page.locator('input[type="file"]').getAttribute('capture'),'environment');
      await (await chooser).setFiles('icon-512.png');
      const sendPhoto=page.getByRole('button',{name:'Send photo'});
      await sendPhoto.waitFor();
      assert.equal(await page.getByText('Photo preview',{exact:true}).isVisible(),true);
      assert.equal((await sendPhoto.locator('..').getAttribute('class')),'chat-compose-row');
      assert.equal(await page.evaluate(()=>window.transactions.length),1);
      await page.getByRole('button',{name:'Discard',exact:true}).click();
      assert.equal(await sendPhoto.isVisible(),false);
      assert.equal(await page.getByRole('button',{name:'Record voice'}).isVisible(),true);
    }
    assert.deepEqual(errors,[]);
    console.log('Admin and Driver composer: 320px, 390px and desktop layout; emoji, text/mic swap, camera staging/discard; mock Firestore only.');
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
