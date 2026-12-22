const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http');
const path=require('node:path');
const {chromium}=require('playwright');
const leafletDir=process.env.CD_LEAFLET_DIST||path.dirname(require.resolve('leaflet/package.json'))+'/dist';
const mime={js:'text/javascript',css:'text/css',html:'text/html',png:'image/png',svg:'image/svg+xml'};
const tile='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e1eee4"/><path d="M0 178 256 130M156 0 98 256M54 0 128 256M0 64 256 95" stroke="#fff" stroke-width="7"/><path d="M0 175 256 127M154 0 96 256" stroke="#e6d4a1" stroke-width="2"/></svg>';
const fixture=`<!doctype html><html lang="en" data-theme="light"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/leaflet.css"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/admin/admin.css"><link rel="stylesheet" href="/interface.css"><style>main{max-width:1040px;margin:auto;padding:10px}#map{height:340px}</style><script src="/leaflet.js"></script></head><body><main id="dashboard"><section id="findPanel"><h2>Find Drivers</h2><div id="map" aria-label="Recent driver locations"></div><section id="mapSelection" aria-label="Selected driver" hidden></section></section></main><script type="module">
import {mountDriverPins} from '/admin/driver-map.js';
import {avatarImage} from '/admin/details.js';
const map=L.map('map',{zoomAnimation:false}).setView([10.403,76.379],12);
L.tileLayer('/tiles/{z}/{x}/{y}.svg',{attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map);
window.theMap=map;window.actions=[];
window.rows=[{uid:'synthetic-a',name:'Test Driver One',username:'driver_one',point:[10.403,76.379],photo:'/test-avatar.png',live:true,time:'10:22 am IST',accuracy:7,canOffer:true,canMessage:true},
 {uid:'synthetic-b',name:'Test Driver Two',username:'driver_two',point:[10.414,76.393],live:false,time:'10:01 am IST',accuracy:18,canOffer:true,canMessage:true}];
window.pins=mountDriverPins({L,map,sheet:document.querySelector('#mapSelection'),avatar:avatarImage,onOffer:id=>actions.push(['offer',id]),onMessage:id=>actions.push(['message',id])});
pins.update(rows);
</script></body></html>`;
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/'){res.setHeader('content-type',mime.html);return res.end(fixture);}
 if(url.pathname==='/firebase.js'){res.setHeader('content-type',mime.js);return res.end('export const doc=null,getDocFromServer=null,serverTimestamp=null,runTransaction=null,updateDoc=null,collection=null,writeBatch=null,signInWithEmailAndPassword=null,onAuthStateChanged=null,sendEmailVerification=null,sendPasswordResetEmail=null,signOut=null,reload=null;');}
 if(url.pathname.startsWith('/tiles/')){res.setHeader('content-type',mime.svg);return res.end(tile);}
 const leaf=/^\/leaflet\.(js|css)$/.test(url.pathname);
 const file=leaf?path.join(leafletDir,url.pathname.slice(1)):url.pathname==='/test-avatar.png'?'web/calculator-brand-512.png':url.pathname.slice(1);
 if(!leaf&&!/^(admin\/)?[\w.-]+$/.test(file)&&file!=='web/calculator-brand-512.png'){res.writeHead(404);return res.end();}
 try{res.setHeader('content-type',mime[file.split('.').at(-1)]||'text/plain');res.end(fs.readFileSync(file));}
 catch{res.writeHead(404);res.end();}
});
(async()=>{
 let browser;await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
   browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
   for(const width of [320,390,1100]){
     const ctx=await browser.newContext({viewport:{width,height:820}}),p=await ctx.newPage(),errors=[];
     await p.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:')?r.continue():r.abort());
     p.on('pageerror',e=>errors.push(e.message));
     await p.goto('http://127.0.0.1:'+server.address().port);
     const first=p.getByRole('button',{name:'Test Driver One, GPS live'});
     const second=p.getByRole('button',{name:'Test Driver Two, last shared location'});
     await first.waitFor();
     assert.equal(await first.innerText(),'','no visible name on photo pin');
     assert.equal(await second.innerText(),'TD','fallback only shows initials');
     assert.equal(await p.locator('#mapSelection').isVisible(),false);
     assert.equal(await p.locator('#map .leaflet-popup').count(),0);
     assert.match(await p.locator('.leaflet-tile-pane').evaluate(el=>getComputedStyle(el).filter),/invert/);
     assert.equal(await p.locator('.leaflet-marker-pane').evaluate(el=>getComputedStyle(el).filter),'none');
     assert.equal(await first.locator('img').evaluate(el=>getComputedStyle(el).filter),'none');
     assert.equal(await second.locator('.driver-avatar').evaluate(el=>getComputedStyle(el).filter),'grayscale(1)');
     const anchor=await first.evaluate(el=>[el.style.marginLeft,el.style.marginTop]);
     assert.deepEqual(anchor,['-21px','-21px']);
     assert.equal(await p.getByRole('link',{name:'OpenStreetMap',exact:true}).count(),1);
     await first.focus();await p.keyboard.press('Space');
     const sheet=p.getByRole('region',{name:'Selected driver'});
     assert.equal(await first.getAttribute('aria-pressed'),'true');
     assert.equal(await sheet.getByText('@driver_one',{exact:true}).isVisible(),true);
     assert.equal(await sheet.getByText('GPS live',{exact:true}).isVisible(),true);
     await sheet.getByRole('button',{name:'Offer trip'}).click();
     await sheet.getByRole('button',{name:'Message'}).click();
     assert.deepEqual(await p.evaluate(()=>actions),[['offer','synthetic-a'],['message','synthetic-a']]);
     await p.evaluate(()=>pins.update(rows.map((r,i)=>i?r:{...r,time:'10:24 am IST'})));
     assert.equal(await sheet.getByText('10:24 am IST',{exact:true}).isVisible(),true);
     assert.equal(await first.getAttribute('aria-pressed'),'true','redraw retains selection');
     await second.click();assert.equal(await first.getAttribute('aria-pressed'),'false');
     assert.equal(await sheet.getByText('@driver_two',{exact:true}).isVisible(),true);
     assert.equal(await sheet.getByText('Last seen',{exact:true}).isVisible(),true);
     if(process.env.CD_MAP_SCREENSHOTS)await p.screenshot({path:process.env.CD_MAP_SCREENSHOTS+'/driver-map-'+width+'.png',fullPage:true});
     await sheet.getByRole('button',{name:'Close'}).click();
     assert.equal(await sheet.isVisible(),false);
     assert.equal(await second.evaluate(el=>el===document.activeElement),true);
     await p.keyboard.press('Enter');assert.equal(await sheet.isVisible(),true);
     await p.evaluate(()=>pins.update(rows.slice(0,1)));
     assert.equal(await sheet.isVisible(),false,'a missing or blocked driver clears selection');
     await p.evaluate(()=>document.documentElement.dataset.theme='dark');
     assert.match(await p.locator('.leaflet-tile-pane').evaluate(el=>getComputedStyle(el).filter),/invert/);
     assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
     assert.deepEqual(errors,[]);
     await ctx.close();
   }
   console.log('Passed: actual Leaflet and synthetic tiles at 320/390/1100px (centred pins; no popups/labels; dark tiles only; stale; selection, keyboard, callbacks and removal).');
 }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
