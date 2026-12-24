const fs=require('fs'),http=require('http'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const {chromium}=require('playwright');
// Point CD_PREVIOUS_RELEASE at an extracted, verified previous release to exercise the upgrade.
if(!process.env.CD_PREVIOUS_RELEASE){console.log('Skipped: set CD_PREVIOUS_RELEASE for warm-cache upgrade test.');process.exit(0);}
const roots=[path.resolve(process.env.CD_PREVIOUS_RELEASE),path.resolve(__dirname,'..')];
const version=dir=>fs.readFileSync(path.join(dir,'admin/index.html'),'utf8').match(/version-footer">v([^<]+)/)[1];
assert.notEqual(version(roots[0]),version(roots[1]),'each release must have a distinct visible version');
let phase=0,served=[];
const mock=`export const doc=(_,...p)=>p.join('/'),getDocFromServer=async()=>({data:()=>({address:'Synthetic Street'})}),serverTimestamp=()=>1,runTransaction=()=>{},collection=()=>{},writeBatch=()=>{},signInWithEmailAndPassword=()=>{},onAuthStateChanged=()=>{},sendEmailVerification=()=>{},sendPasswordResetEmail=()=>{},signOut=()=>{},reload=()=>{};`;
const types={js:'text/javascript',html:'text/html',css:'text/css',png:'image/png',svg:'image/svg+xml',webmanifest:'application/manifest+json',webp:'image/webp'};
const srv=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://localhost');let f=u.pathname.slice(1);if(f==='admin/')f+='index.html';
  if(!/^(?:admin\/)?[\w.-]+\.(?:html|js|css|png|svg|webmanifest|webp)$/.test(f)){res.writeHead(404);return res.end();}
  const src=path.join(roots[phase],f);if(f!=='firebase.js'&&!fs.existsSync(src)){res.writeHead(404);return res.end();}
  let b=f==='firebase.js'?mock:fs.readFileSync(src);
  if(f==='admin/index.html'){
    b=b.toString();let v=b.match(/version-footer">v([^<]+)/)[1];b=b.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'').replace(/<link\b[^>]*href="https:[^"]+"[^>]*>/gi,'').replace('</body>',`<script type="module">
import {details} from './details.js?v=${v}';import {mountAppSettings} from '../app-settings.js?v=${v}';
let id=x=>document.getElementById(x);id('boot').hidden=true;id('account').hidden=true;id('dashboard').hidden=false;
id('overviewNav').hidden=true; const host=id('adminSettingsMount');
const settings=mountAppSettings({app:'admin',inlineHost:host,onOpenSettings:()=>{id('overview').hidden=true;settings.showPage(true);},onOpenProfile:()=>{},onOpenSupport:()=>{},requestNotifications:()=>false});settings.setAccess(true);
if(host)id('openSettings').hidden=false;
await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});await navigator.serviceWorker.ready;
const view=details({}, {currentUser:{uid:'admin-test'}},()=>{},()=>{},()=>{},true);
window.showDriver=()=>view.draw('driver-test',{name:'Synthetic Driver',username:'fixture',status:'approved',profileComplete:true},null,true);window.fixtureReady=true;
</script></body>`);
  }
  const etag='"'+crypto.createHash('sha256').update(b).digest('hex')+'"';res.setHeader('content-type',types[f.split('.').at(-1)]);res.setHeader('cache-control','max-age=600');res.setHeader('etag',etag);
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; object-src 'none'");
  const status=req.headers['if-none-match']===etag?304:200;served.push([phase,u.pathname+u.search,status]);res.writeHead(status);res.end(status===304?'':b);
});
(async()=>{let b;try{await new Promise(r=>srv.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+srv.address().port+'/admin/';
b=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--disable-background-networking','--disable-component-update','--no-default-browser-check']});
const ctx=await b.newContext({viewport:{width:390,height:840}}),p=await ctx.newPage();
const errors=[];p.on('pageerror',e=>errors.push(e.message));
async function ready(pg){await pg.waitForFunction(()=>window.fixtureReady,{timeout:10000});}
async function details(pg){try{await pg.evaluate(()=>showDriver());return await pg.getByRole('button',{name:'Review driver profile'}).count()?'rendered':'no review button';}catch(e){return e.message}}
await p.goto(url);await ready(p);assert.equal(await details(p),'rendered');await p.getByRole('button',{name:'Settings',exact:true}).click();
await p.getByRole('button',{name:'Check for updates'}).click();await p.getByText('This is the latest published version.').waitFor();
phase=1;await p.getByRole('button',{name:'Check for updates'}).click();await p.getByText('Update available: v'+version(roots[1])+'. Reload when you have finished any unsaved work.',{exact:true}).waitFor();
served=[];await p.reload();await ready(p);assert.equal(await details(p),'rendered');assert.ok(served.some(x=>x[1]==='/session.js?v='+version(roots[1])&&x[2]===200),'new session helper fetched');
if(await p.locator('#adminSettingsMount').count()){await p.getByRole('button',{name:'Settings',exact:true}).click();await p.locator('#appSettings').waitFor();assert.equal(await p.locator('#adminDock').isVisible(),true);}
const p2=await ctx.newPage();served=[];await p2.goto(url);await ready(p2);assert.equal(await details(p2),'rendered');
const fresh=await b.newPage();served=[];await fresh.goto(url);await ready(fresh);assert.equal(await details(fresh),'rendered');
assert.deepEqual(errors,[]);console.log('Warm upgrade: correct update banner and driver details on regular reload, warm navigation and fresh context.');
}finally{await b?.close();srv.close()}})().catch(e=>{console.error(e);process.exitCode=1});
