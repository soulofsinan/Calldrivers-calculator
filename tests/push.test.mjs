import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash,randomUUID,webcrypto } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import { createPushRegistration } from '../cdp-push.js';
import handlers from '../functions/push.js';

function fixture(){
  const data=new Map(), sends=[], now=123456789;
  const stamp={toMillis:()=>now}, driver={status:'approved',username:'driver',profileComplete:true,reviewedAt:stamp};
  data.set('drivers/alice',driver);data.set('admins/ops',{});
  function saveToken(uid,role,suffix){
    const token='test-registration-token-'+suffix;
    const id=role+'-'+createHash('sha256').update(token).digest('hex');
    data.set('pushDevices/'+uid+'/tokens/'+id,{token,role,bindingId:randomUUID(),updatedAt:stamp});
  }
  saveToken('alice','driver','alice');saveToken('ops','admin','ops');saveToken('former','admin','former');
  const doc=(path)=>({path,get:async()=>({
    id:path.split('/').at(-1),ref:doc(path),exists:data.has(path),data:()=>data.get(path),
  })});
  const collection=(path)=>({
    doc:(id)=>({collection:(child)=>collection(path+'/'+id+'/'+child)}),
    async get(){const found=[...data.keys()].filter(k=>k.startsWith(path+'/')&&k.split('/').length===path.split('/').length+1);
      return {docs:await Promise.all(found.map(k=>doc(k).get()))};},
  });
  const auth={getUser:async(uid)=>({emailVerified:true,disabled:uid==='disabled'})};
  const sendEach=async(batch)=>{sends.push(...batch);return {responses:batch.map(()=>({success:true}))};};
  const db={doc,collection};
  return { ...handlers.createPushHandlers({db,messaging:{sendEach},auth,clock:()=>now}),data,sends };
}

test('private chat pushes are limited to intended verified current role and omit private text',async()=>{
  const f=fixture();
  await f.privateChat({params:{uid:'alice'},data:{data:()=>({role:'admin',senderUid:'ops',text:'secret'})}});
  await f.privateChat({params:{uid:'alice'},data:{data:()=>({role:'driver',senderUid:'alice',text:'private'})}});
  await f.privateChat({params:{uid:'alice'},data:{data:()=>({role:'admin',senderUid:'former',text:'fake'})}});
  assert.deepEqual(f.sends.map(x=>x.data.app),['driver','admin']);
  assert.ok(f.sends.every(x=>Object.keys(x.data).sort().join(',')==='app,binding,kind'));
  assert.ok(f.sends.every(x=>x.data.kind==='chat'));
  assert.doesNotMatch(JSON.stringify(f.sends),/secret|private/);
  f.data.set('maintenance/dataReset',{});
  await f.privateChat({params:{uid:'alice'},data:{data:()=>({role:'driver',senderUid:'alice'})}});
  assert.equal(f.sends.length,2);
});

test('only assigned driver gets a new trip push, dispatcher gets status updates',async()=>{
  const f=fixture(), trip={driverUid:'alice',createdBy:'ops',pickup:'A',dropoff:'B',notes:'secret',status:'offered'};
  const snap=(body)=>({data:()=>body});
  await f.tripChanged({data:{before:snap(),after:snap(trip)}});
  await f.tripChanged({data:{before:snap(trip),after:snap({...trip,notes:'edited'})}});
  await f.tripChanged({data:{before:snap(trip),after:snap({...trip,status:'accepted'})}});
  assert.deepEqual(f.sends.map(x=>[x.data.app,x.data.kind]),[['driver','trip'],['admin','trip-update']]);
  assert.doesNotMatch(JSON.stringify(f.sends),/pickup|dropoff|secret|driverUid/);
  await f.tripChanged({data:{before:snap(trip),after:snap({...trip,status:'cancelled'})}});
  assert.deepEqual(f.sends.slice(2).map(x=>[x.data.app,x.data.kind]),[['driver','trip-update']]);
  await f.tripChanged({data:{before:snap({...trip,status:'started'}),after:snap({...trip,status:'cancelled'})}});
  assert.deepEqual(f.sends.slice(3).map(x=>x.data.app).sort(),['admin','driver']);
});

test('opt-in requests permission only on explicit enable; logout revokes local role binding',async()=>{
  const storage=new Map(), cache=new Map(), writes=[], deletes=[];
  let prompts=0, logged='user-a', unlock;
  const browser={
    Notification:{permission:'default',requestPermission(){prompts++;return new Promise(r=>unlock=r);}},
    crypto:webcrypto,
    navigator:{serviceWorker:{async register(url,options){assert.match(options.scope,/push-cd\/$/);return {url};}}},
    caches:{open:async()=>({put:async(k,v)=>cache.set(k,v),delete:async k=>cache.delete(k)})},
    localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
  };
  const out=createPushRegistration({
    app:{},db:{},role:'driver',currentUid:()=>logged,vapidKey:'A'.repeat(87),browser,
    sdk:{doc:(_,...p)=>p.join('/'),setDoc:async(p,v)=>writes.push([p,v]),deleteDoc:async p=>deletes.push(p),serverTimestamp:()=>0},
    messagingLoader:async()=>({getMessaging:()=>({}),isSupported:async()=>true,getToken:async()=> 'token'}),
  });
  assert.deepEqual(await out.restore(),{status:'not-enabled'});
  assert.equal(prompts,0);
  const enrollment=out.enable();
  assert.equal(prompts,1);
  browser.Notification.permission='granted';
  unlock('granted');
  assert.deepEqual(await enrollment,{status:'enabled'});
  assert.equal(cache.size,1);
  assert.match(writes[0][0],/^pushDevices\/user-a\/tokens\/driver-[a-f0-9]{64}$/);
  assert.equal(await [...cache.values()][0].text(),writes[0][1].bindingId);
  await out.disable();
  logged=null;
  assert.deepEqual(deletes,[writes[0][0]]);
  assert.equal(cache.size,0);
  assert.equal(storage.size,0);
});

test('worker rejects mismatched/latest owner binding and never puts contents in notification',async()=>{
  const binding=randomUUID(), notifications=[];
  let deliver;
  const scope='https://example.test/app/push-cd/';
  const self={
    CD_PUSH_CONFIG:{firebase:{}},registration:{scope,showNotification:async(...a)=>notifications.push(a)},
    location:{href:'https://example.test/app/push-sw.js'},addEventListener:()=>{},
  };
  runInNewContext(readFileSync(new URL('../push-sw.js',import.meta.url),'utf8'),{
    self,URL,importScripts:()=>{},
    firebase:{initializeApp:()=>{},messaging:()=>({onBackgroundMessage:(fn)=>deliver=fn})},
    caches:{open:async()=>({match:async url=>url===scope+'binding-driver'?{text:async()=>binding}:null})},
  });
  await deliver({data:{kind:'chat',app:'driver',binding:randomUUID(),text:'private'}});
  await deliver({data:{kind:'chat',app:'admin',binding,text:'private'}});
  assert.equal(notifications.length,0);
  await deliver({data:{kind:'chat',app:'driver',binding,text:'private'}});
  assert.equal(notifications.length,1);
  assert.equal(notifications[0][1].body,'You have a new message.');
  assert.doesNotMatch(JSON.stringify(notifications),/text|binding|https:/);
});
