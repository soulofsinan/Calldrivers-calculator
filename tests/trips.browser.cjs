const {chromium}=require('playwright'),http=require('node:http'),fs=require('node:fs'),assert=require('node:assert/strict');
const fixture=`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/trip.css"><main><section id="admin"></section><section id="driver"></section><button id="banner" hidden>New trip offer</button></main>
<script type="module">
import {mountTrips} from './trip.js';
const db=new Map(),subs=[],stamp=()=>({toMillis:()=>Date.now(),toDate:()=>new Date()}),matches=(ref,key,data)=>ref.kind==='doc'?key===ref.path:key.startsWith(ref.path+'/')&&key.split('/').length===2&&ref.filters.every(f=>!f||f.kind!=='where'||(f.op==='=='?data[f.field]===f.value:f.value.includes(data[f.field])));
const sdk={doc:(first,...parts)=>parts.length?{kind:'doc',path:parts.join('/'),id:parts.at(-1)}:{kind:'doc',path:first.path+'/trip1',id:'trip1'},collection:(_,name)=>({kind:'collection',path:name,filters:[]}),query:(ref,...filters)=>({...ref,filters}),where:(field,op,value)=>({kind:'where',field,op,value}),orderBy:()=>null,limit:()=>null,serverTimestamp:stamp,onSnapshot(ref,options,fn){let sub={ref,fn};subs.push(sub);queueMicrotask(()=>emit(sub));return()=>subs.splice(subs.indexOf(sub),1)},async runTransaction(_,fn){
 const ops=[];const out=await fn({get:async r=>snap(r.path),set:(r,data)=>ops.push(()=>db.set(r.path,data)),update:(r,data)=>ops.push(()=>db.set(r.path,{...db.get(r.path),...data})),delete:r=>ops.push(()=>db.delete(r.path))});ops.forEach(op=>op());subs.slice().forEach(emit);return out;
 }};
const metadata={fromCache:false,hasPendingWrites:false},snap=key=>({id:key.split('/').at(-1),metadata,exists:()=>db.has(key),data:()=>db.get(key)});
function emit({ref,fn}){if(ref.kind==='doc')fn(snap(ref.path));else fn({metadata,docs:[...db.entries()].filter(([k,d])=>matches(ref,k,d)).map(([k])=>snap(k))})}
window.allowGPS=false;window.gateCalls=0;window.states=[];window.track='';
const admin=mountTrips(document.querySelector('#admin'),{db,auth:{currentUser:{uid:'ops'}},role:'admin',sdk,onTrack:uid=>window.track=uid});
const driver=mountTrips(document.querySelector('#driver'),{db,auth:{currentUser:{uid:'alice'}},role:'driver',sdk,ensureTripLocation:async()=>{window.gateCalls++;return window.allowGPS},onTripState:s=>window.states.push(s),onOffer:id=>document.querySelector('#banner').hidden=!id});
admin.open();driver.open();admin.setDrivers([{uid:'alice',name:'Driver Alice',ready:true}]);admin.setTracking([['alice',{updatedAt:stamp(),live:true}]]);
window.ready=true;
</script>`;
(async()=>{
 const server=http.createServer((req,res)=>{const p=new URL(req.url,'http://127.0.0.1').pathname;if(p==='/'){res.setHeader('Content-Type','text/html');res.end(fixture)}else if(p==='/trip.js'||p==='/trip.css'||p==='/admin/operations-filters.js'){res.setHeader('Content-Type',p.endsWith('.js')?'text/javascript':'text/css');res.end(fs.readFileSync('.'+p))}else res.writeHead(404).end()});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const b=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 try{const p=await b.newPage({viewport:{width:375,height:820}});p.on('pageerror',err=>console.error(err));
 await p.goto('http://127.0.0.1:'+server.address().port);await p.waitForFunction(()=>window.ready);
 const a=p.locator('#admin'),d=p.locator('#driver');assert.equal(await a.locator('.trip-filter').evaluate(el=>el.open),false);
 await a.locator('select[name=driver]').selectOption('alice');await a.locator('[name=customerPhone]').fill('9876543210');await a.locator('[name=pickup]').fill('Kozhikode');await a.locator('[name=dropoff]').fill('Feroke');await a.locator('[name=amount]').fill('850.25');await a.locator('[name=amountNotes]').fill('Cash');await a.locator('[name=notes]').fill('Two passengers');await a.getByRole('button',{name:'Offer trip'}).click();
 await p.locator('#banner').waitFor();await d.getByText('Pickup: Kozhikode').waitFor();assert.equal(await d.getByRole('link',{name:'9876543210'}).getAttribute('href'),'tel:9876543210');
 await d.getByRole('button',{name:'Accept',exact:true}).click();await d.getByText('GPS is required.',{exact:false}).waitFor();assert.equal(await p.evaluate(()=>window.gateCalls),1);
 await p.evaluate(()=>window.allowGPS=true);await d.getByRole('button',{name:'Accept',exact:true}).click();await a.getByRole('heading',{name:'Accepted',exact:true}).waitFor();await a.getByText('GPS live',{exact:false}).waitFor();await a.getByRole('button',{name:'Track on map'}).click();assert.equal(await p.evaluate(()=>window.track),'alice');
 await d.getByRole('button',{name:'Start trip'}).click();await a.getByRole('heading',{name:'In progress'}).waitFor();await a.getByText(/^Started:/).waitFor();await d.getByRole('button',{name:'Complete trip'}).click();await a.getByRole('heading',{name:'Completed'}).waitFor();await a.getByText(/^Ended:/).waitFor();assert.equal(await p.locator('#banner').isVisible(),false);
 await a.getByText('Show sorting & filters',{exact:true}).click();await a.locator('[name=tripStatus]').selectOption('active');await a.getByText('No matching trips.').waitFor();await a.locator('[name=tripStatus]').selectOption('completed');await a.getByRole('heading',{name:'Completed'}).waitFor();assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 console.log('Trip browser workflow: offer, inline details, denied GPS, accept, track, start, complete, activity and filters PASS');
 }finally{await b.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
