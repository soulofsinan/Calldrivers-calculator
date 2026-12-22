import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails as deny,assertSucceeds as allow} from '@firebase/rules-unit-testing';
import {doc,collection,getDoc,getDocsFromServer,setDoc,deleteDoc,writeBatch,runTransaction,query,limit,serverTimestamp,Timestamp,setLogLevel} from 'firebase/firestore';
import {clearOperationalData,resetPhrase} from '../admin/reset.js';
test('v2.7 protected reset preserves scope, authentication and reference counter',async t=>{
 setLogLevel('silent');
 const env=await initializeTestEnvironment({projectId:'demo-cd-reset',firestore:{host:'127.0.0.1',port:8787,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
 t.after(()=>env.cleanup());await env.clearFirestore();
 const now=Math.floor(Date.now()/1000);
 const client=(uid,seconds=now,verified=true)=>env.authenticatedContext(uid,{email_verified:verified,email:uid+'@example.test',auth_time:seconds}).firestore();
 const owner=client('owner'),oldOwner=client('owner',now-3600),managed=client('managed'),driver=client('driver'),guest=client('guest');
 const path=(a,...parts)=>doc(a,...parts),marker=a=>path(a,'maintenance','dataReset');
 const sdk={doc,collection,getDocsFromServer,writeBatch,runTransaction,query,limit,serverTimestamp};
 const setup=async()=>env.withSecurityRulesDisabled(async c=>{
  const db=c.firestore(),b=writeBatch(db),data=[
   [['admins','owner'],{}],[['admins','managed'],{managed:true}],[['adminProfiles','owner'],{username:'owner1'}],
   [['drivers','driver'],{status:'approved',profileComplete:true,username:'driver1',reviewedAt:Timestamp.now(),phone:'9876543210',name:'Synthetic Driver',email:'driver@example.test'}],
   [['drivers','guest'],{status:'guest',email:'guest@example.test'}],
   [['drivers','deleted'],{status:'deleted',deletedAt:Timestamp.now()}],
   [['drivers','driver','private','identity'],{address:'Synthetic address'}],
   [['drivers','driver','private','supplemental'],{currentAddress:'Synthetic address'}],
   [['driverAvatars','driver'],{data:'synthetic'}],
   [['usernames','driver1'],{uid:'driver'}],[['usernames','oldalias'],{uid:'deleted'}],
   [['availability','driver'],{updatedAt:Timestamp.now()}],
   [['locations','driver'],{latitude:1,longitude:2}],
   [['chatInbox','driver'],{messageId:'synthetic'}],
   [['driverChats','driver','messages','message'],{text:'synthetic'}],
   [['driverChats','driver','media','message'],{kind:'photo'}],
   [['driverChats','deleted','messages','old'],{text:'old synthetic'}],
   [['paymentAudit','event'],{calculationId:'cd-1',status:'paid'}],
   [['trips','trip'],{driverUid:'driver',status:'offered'}],[['tripAssignments','driver'],{tripId:'trip'}],
   [['calculations','cd-1'],{uid:'driver',number:1,amounts:[58000],status:'pending',createdAt:Timestamp.now()}],
   [['counters','calculations'],{number:1}],
  ];for(const [p,v] of data)b.set(path(db,...p),v);await b.commit();
 });
 await setup();
 const manual={mode:'backup',phase:'exporting',runId:crypto.randomUUID(),startedBy:'owner',startedAt:serverTimestamp(),leaseUntil:Timestamp.fromMillis(Date.now()+240000)};
 await deny(setDoc(marker(oldOwner),manual));await deny(setDoc(marker(managed),{...manual,startedBy:'managed'}));
 await allow(setDoc(marker(owner),manual));
 await allow(getDocsFromServer(collection(owner,'usernames')));
 await allow(getDocsFromServer(collection(owner,'driverChats','deleted','messages')));
 await allow(getDoc(path(owner,'counters','calculations')));
 await deny(deleteDoc(path(owner,'calculations','cd-1')));
 await deny(deleteDoc(path(owner,'drivers','driver')));
 await deny(setDoc(path(driver,'availability','driver'),{updatedAt:serverTimestamp()}));
 await allow(deleteDoc(marker(owner)));
 await setup();
 assert.equal(resetPhrase('all'),'CLEAR ALL DATA');
 const payload=mode=>({mode,startedBy:'owner',startedAt:serverTimestamp(),runId:crypto.randomUUID(),phase:'working',updatedAt:serverTimestamp()});
 await deny(deleteDoc(path(owner,'calculations','cd-1')));await deny(deleteDoc(path(owner,'drivers','driver')));
 await deny(setDoc(marker(oldOwner),payload('all')));
 await deny(setDoc(marker(managed),{...payload('all'),startedBy:'managed'}));
 await deny(setDoc(marker(guest),{...payload('all'),startedBy:'guest'}));
 await allow(setDoc(marker(owner),payload('transactions')));
 await deny(deleteDoc(path(managed,'calculations','cd-1')));
 await deny(deleteDoc(path(owner,'calculations','cd-1')));await deny(deleteDoc(marker(owner)));
 await deny(deleteDoc(path(owner,'drivers','driver')));
 const next=writeBatch(driver);next.set(path(driver,'counters','calculations'),{number:2});next.set(path(driver,'calculations','cd-2'),{uid:'driver',number:2,amounts:[5000],status:'pending',createdAt:serverTimestamp()});await deny(next.commit());
 await allow(clearOperationalData(owner,'transactions','owner',sdk));
 await env.withSecurityRulesDisabled(async c=>{
  const db=c.firestore();assert.equal((await getDoc(path(db,'calculations','cd-1'))).exists(),false);assert.equal((await getDoc(path(db,'drivers','driver'))).exists(),true);assert.equal((await getDoc(path(db,'paymentAudit','event'))).exists(),false);assert.equal((await getDoc(path(db,'trips','trip'))).exists(),true);assert.equal((await getDoc(path(db,'driverChats','driver','messages','message'))).exists(),true);assert.equal((await getDoc(path(db,'counters','calculations'))).data().number,1);assert.equal((await getDoc(marker(db))).exists(),false);
 });
 await setup();
 assert.equal(resetPhrase('customers'),'CLEAR CUSTOMER DATA');
 await allow(setDoc(marker(owner),payload('customers')));
 const guardedDelete=async (...refs)=>runTransaction(owner,async tx=>{await tx.get(marker(owner));tx.update(marker(owner),{updatedAt:serverTimestamp()});for(const ref of refs)tx.delete(ref);});
 await deny(guardedDelete(path(owner,'trips','trip')));
 await deny(guardedDelete(path(owner,'tripAssignments','driver')));
 await deny(guardedDelete(path(owner,'drivers','driver')));
 await deny(guardedDelete(path(owner,'driverChats','driver','messages','message')));
 await deny(deleteDoc(path(owner,'tripAssignments','driver')));
 const cancelTrip=writeBatch(owner);
 cancelTrip.update(path(owner,'trips','trip'),{status:'cancelled',updatedAt:serverTimestamp(),endedAt:serverTimestamp(),endedBy:'owner'});
 cancelTrip.delete(path(owner,'tripAssignments','driver'));
 await deny(cancelTrip.commit());
 await allow(clearOperationalData(owner,'customers','owner',sdk));
 await env.withSecurityRulesDisabled(async c=>{
  const db=c.firestore();
  for(const p of [['trips','trip'],['tripAssignments','driver'],['paymentAudit','event'],['calculations','cd-1']])assert.equal((await getDoc(path(db,...p))).exists(),false,p.join('/'));
  for(const p of [['drivers','driver'],['drivers','driver','private','identity'],['locations','driver'],['availability','driver'],['admins','owner'],['adminProfiles','owner'],['driverChats','driver','messages','message'],['driverAvatars','driver'],['counters','calculations']])assert.equal((await getDoc(path(db,...p))).exists(),true,p.join('/'));
 });
 await setup();
 // Simulate a second authenticated admin tab taking over after the first reads
 // a page. Its new run ID must fence out the stale reset entirely.
 const replacement=crypto.randomUUID();
 const racing={...sdk,getDocsFromServer:async(q)=>{
  const found=await getDocsFromServer(q);
  await runTransaction(owner,async tx=>{await tx.get(marker(owner));tx.update(marker(owner),{runId:replacement,phase:'working',updatedAt:serverTimestamp()});});
  return found;
 }};
 await assert.rejects(clearOperationalData(owner,'transactions','owner',racing),/superseded/);
 await env.withSecurityRulesDisabled(async c=>{
  const db=c.firestore();assert.equal((await getDoc(path(db,'calculations','cd-1'))).exists(),true);
  assert.equal((await getDoc(marker(db))).data().runId,replacement);
 });
 await allow(clearOperationalData(owner,'transactions','owner',sdk));
 await setup();
 await allow(setDoc(marker(owner),payload('all')));
 await deny(setDoc(path(client('newguest'),'drivers','newguest'),{email:'newguest@example.test',status:'guest',createdAt:serverTimestamp()}));
 await deny(setDoc(path(driver,'availability','driver'),{updatedAt:serverTimestamp()}));
 await deny(deleteDoc(path(managed,'drivers','driver')));
 await deny(deleteDoc(path(owner,'admins','owner')));
 await allow(clearOperationalData(owner,'all','owner',sdk));
 await env.withSecurityRulesDisabled(async c=>{
  const db=c.firestore();for(const p of [['trips','trip'],['tripAssignments','driver'],['paymentAudit','event'],['drivers','driver'],['drivers','guest'],['drivers','deleted'],['drivers','driver','private','identity'],['drivers','driver','private','supplemental'],['driverChats','deleted','messages','old'],['driverChats','driver','messages','message'],['usernames','oldalias'],['usernames','driver1'],['driverAvatars','driver'],['chatInbox','driver'],['availability','driver'],['locations','driver'],['calculations','cd-1']])assert.equal((await getDoc(path(db,...p))).exists(),false,p.join('/'));assert.equal((await getDoc(path(db,'admins','owner'))).exists(),true);assert.equal((await getDoc(path(db,'admins','managed'))).exists(),true);assert.equal((await getDoc(path(db,'counters','calculations'))).data().number,1);assert.equal((await getDoc(marker(db))).exists(),false);
 });
});

test('customer reset pages 25 terminal trips and keeps a failed reset resumable',async t=>{
 setLogLevel('silent');
 const env=await initializeTestEnvironment({projectId:'demo-cd-reset-pages',firestore:{host:'127.0.0.1',port:8787,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
 t.after(()=>env.cleanup());await env.clearFirestore();
 const owner=env.authenticatedContext('owner',{email_verified:true,email:'owner@example.test',auth_time:Math.floor(Date.now()/1000)}).firestore();
 const marker=doc(owner,'maintenance','dataReset');
 const sdk={doc,collection,getDocsFromServer,writeBatch,runTransaction,query,limit,serverTimestamp};
 await env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore(),batch=writeBatch(db);
  batch.set(doc(db,'admins','owner'),{});
  for(let i=0;i<25;i++)batch.set(doc(db,'trips','old-'+i),{driverUid:'driver-'+i,status:'completed'});
  batch.set(doc(db,'trips','active'),{driverUid:'driver-0',status:'started'});
  batch.set(doc(db,'tripAssignments','driver-0'),{tripId:'active'});
  await batch.commit();
 });
 let queries=0;
 await assert.rejects(clearOperationalData(owner,'customers','owner',{...sdk,getDocsFromServer:async q=>{
  if(++queries===5)throw Error('Fixture disconnect');
  return getDocsFromServer(q);
 }}),/Fixture disconnect/);
 assert.equal((await getDoc(marker)).data().phase,'working');
 assert.equal((await getDocsFromServer(collection(owner,'trips'))).size,25);
 assert.ok((await getDocsFromServer(collection(owner,'tripAssignments'))).empty);
 const count=await clearOperationalData(owner,'customers','owner',sdk);
 assert.equal(count,25);
 assert.ok((await getDocsFromServer(collection(owner,'trips'))).empty);
 assert.equal((await getDoc(marker)).exists(),false);
});
