// Real browser through the shared Driver chat UI. Firestore and microphone
// hardware are synthetic; no external writes or recording of a real person.
const {chromium}=require('playwright');
const fs=require('node:fs');
const assert=require('node:assert/strict');
(async()=>{
  const browser=await chromium.launch({
    executablePath:process.env.CHROME_PATH,
    args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'],
  });
  try{
    const p=await browser.newPage({viewport:{width:375,height:667},permissions:['microphone']});
    p.setDefaultTimeout(15000);
    const errors=[];
    p.on('pageerror',e=>errors.push(String(e)));
    await p.route('https://chat-media.test/**',async r=>{
      const path=new URL(r.request().url()).pathname.slice(1);
      if(['chat.js','chat-media.js','chat.css'].includes(path))
        return r.fulfill({body:fs.readFileSync(path,'utf8'),contentType:path.endsWith('.css')?'text/css':'application/javascript'});
      return r.fulfill({body:'<!doctype html><link rel="stylesheet" href="/chat.css"><main><section id="chat"></section></main>',contentType:'text/html'});
    });
    await p.goto('https://chat-media.test/');
    await p.evaluate(async()=>{
      const {mountChat}=await import('/chat.js');
      const auth={currentUser:{uid:'driver'}};
      let receive, n=0;
      const state=window.state={writes:[],reads:0,permissions:0,stopped:0,revoked:[]};
      const revoke=URL.revokeObjectURL.bind(URL);
      URL.revokeObjectURL=(url)=>{state.revoked.push(url);revoke(url);};
      const blobs=new Map(),messages=[];
      const original=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia=async (...args)=>{
        state.permissions++;
        const stream=await original(...args);
        for(const track of stream.getTracks()){
          const stop=track.stop.bind(track);
          track.stop=()=>{if(track.readyState!=='ended')state.stopped++;stop();};
        }
        return stream;
      };
      const sdk={
        Bytes:{fromUint8Array(a){return {toUint8Array:()=>a};}},
        doc(first,...parts){return parts.length?{path:parts.join('/')}:{id:'m'+(++n),path:'messages/m'+n};},
        collection:()=>{},query:()=>{},limit:()=>{},orderBy:()=>{},serverTimestamp:()=>({toDate:()=>new Date('2026-12-22T10:00:00Z')}),
        onSnapshot(...args){receive=args[2];queueMicrotask(()=>refresh());return ()=>{};},
        async getDocFromServer(ref){state.reads++;return {data:()=>blobs.get(ref.path)};},
        async runTransaction(db, handler){
          await handler({set(ref,data){
            if(ref.path.startsWith('messages/'))messages.unshift({id:ref.id,metadata:{hasPendingWrites:false},data:()=>data});
            if(ref.path.includes('/media/'))blobs.set(ref.path,data);
            state.writes.push({path:ref.path,text:data.text,mime:data.mime,size:data.bytes?.toUint8Array().byteLength});
          }});
          refresh();
        },
      };
      function refresh(){receive({metadata:{fromCache:false},docs:messages});}
      window.repeatSnapshot=refresh;
      window.seedOlder=()=>{
        for(let i=0;i<18;i++){
          const id='old'+i;
          const createdAt={toDate:()=>new Date('2026-12-22T08:00:00Z')};
          messages.push({id,metadata:{hasPendingWrites:false},
            data:()=>({kind:'photo',senderUid:'driver',role:'driver',text:'Photo',createdAt})});
        }
        refresh();
      };
      window.chat=mountChat(document.querySelector('#chat'),{db:{},auth,sdk,role:'driver'});
      window.chat.open('driver');
    });
    assert.equal(await p.evaluate(()=>window.state.permissions),0);
    await p.locator('input[type=file]').setInputFiles('icon-512.png');
    await p.getByRole('button',{name:'Send photo'}).waitFor();
    const photoPreview=p.locator('.chat-media-preview img');
    const firstPreview=await photoPreview.getAttribute('src');
    const choose=p.waitForEvent('filechooser');
    await p.getByRole('button',{name:'Replace photo'}).click();
    await (await choose).setFiles('icon-192.png');
    await p.waitForFunction(url=>document.querySelector('.chat-media-preview img')?.src!==url,firstPreview);
    assert.deepEqual(await p.evaluate(()=>window.state.writes),[]);
    await p.getByRole('button',{name:'Send photo'}).click();
    await p.getByRole('button',{name:'Enlarge chat photo'}).waitFor();
    assert.equal(await p.evaluate(()=>window.state.reads),1);
    const bubble=p.locator('.chat-photo-bubble img');
    await bubble.waitFor();
    await p.locator('.chat-photo-time').waitFor();
    const inlineSrc=await bubble.getAttribute('src');
    await p.evaluate(()=>window.repeatSnapshot());
    assert.equal(await bubble.getAttribute('src'),inlineSrc);
    assert.equal(await p.evaluate(()=>window.state.reads),1);
    await p.getByRole('button',{name:'Enlarge chat photo'}).click();
    const enlarged=p.locator('.chat-media-viewer img');
    await enlarged.waitFor();
    assert.equal(await enlarged.getAttribute('src'),inlineSrc);
    assert.equal(await p.evaluate(()=>window.state.reads),1);
    await p.getByRole('button',{name:'Close attachment'}).click();
    await p.getByRole('button',{name:'Record voice'}).click();
    await p.getByRole('button',{name:'Stop recording'}).waitFor();
    await new Promise(resolve=>setTimeout(resolve,900)); // capture synthetic audio data
    await p.getByRole('button',{name:'Stop recording'}).click();
    await p.getByRole('button',{name:'Send voice note'}).waitFor();
    assert.equal(await p.evaluate(()=>window.state.writes.length),3);
    await p.getByRole('button',{name:'Send voice note'}).click();
    await p.getByRole('button',{name:'Load voice note'}).click();
    await p.locator('.chat-media-viewer audio').waitFor();
    const state=await p.evaluate(()=>window.state);
    assert.equal(state.permissions,1);
    assert.equal(state.stopped,1);
    assert.equal(state.reads,2);
    assert.equal(state.writes.length,6);
    assert.deepEqual(state.writes.map(x=>x.path),['messages/m1','driverChats/driver/media/m1','chatInbox/driver','messages/m2','driverChats/driver/media/m2','chatInbox/driver']);
    assert.equal(state.writes[0].text,'Photo');
    assert.equal(state.writes[1].mime,'image/jpeg');
    assert.ok(state.writes[1].size<250*1024);
    assert.equal(state.writes[3].text,'Voice note');
    assert.ok(state.writes[4].size>0 && state.writes[4].size<350*1024);
    await p.getByRole('button',{name:'Close attachment'}).click();
    await p.evaluate(()=>window.seedOlder());
    assert.equal(await p.locator('.chat-photo-message').count(),19);
    // Give IntersectionObserver a frame: never fetch the entire off-screen page.
    await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const fetched=await p.evaluate(()=>window.state.reads);
    assert.ok(fetched<7,'off-screen photo rows must not eagerly fetch');
    await p.evaluate(()=>window.chat.close());
    assert.equal(await p.locator('.chat-media-viewer audio').count(),0);
    assert.equal(await p.locator('.chat-photo-bubble img').count(),0);
    assert.ok(await p.evaluate(url=>window.state.revoked.includes(url),inlineSrc));
    assert.deepEqual(errors,[]);
    console.log('Chromium: staged JPEG + synthetic voice, inline display and timestamp, no duplicate fetch on enlarge/snapshot, bounded viewport reads, and object URLs revoked on close.');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
