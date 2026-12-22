import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initializeTestEnvironment,assertSucceeds as yes,assertFails as no} from '@firebase/rules-unit-testing';
import {doc,collection,getDocFromServer,getDocsFromServer,setDoc,deleteDoc,updateDoc,writeBatch,serverTimestamp,setLogLevel} from 'firebase/firestore';

test('verified Admin account activity is atomic and append-only outside confirmed full reset',async(t)=>{
  setLogLevel('silent');
  const [host,port]=(process.env.FIRESTORE_EMULATOR_HOST||'127.0.0.1:8787').split(':');
  const env=await initializeTestEnvironment({
    projectId:'demo-cd-account-audit',
    firestore:{host,port:+port,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')},
  });
  t.after(()=>env.cleanup());
  await env.clearFirestore();
  const auth=(uid,email)=>env.authenticatedContext(uid,{email,email_verified:true,auth_time:Math.floor(Date.now()/1000)}).firestore();
  const admin=auth('approved-admin','ops@example.test'),alice=auth('driver-a','alice@example.test');
  const invited=auth('invited-admin','manager@example.test');
  await env.withSecurityRulesDisabled(async context=>{
    const db=context.firestore();
    await setDoc(doc(db,'admins/approved-admin'),{});
    await setDoc(doc(db,'admins/invited-admin'),{managed:true});
    for(const uid of ['driver-a','driver-b'])
      await setDoc(doc(db,'drivers',uid),{
        email:'alice@example.test',name:'Test driver',phone:'9876543210',username:uid.replace('-',''),
        profileComplete:true,status:'pending',
      });
  });
  const seen={};
  function commit(db,uid,action,patch,{event=true,driver=true,replace=false,extra={},actor='approved-admin',reuse}={}){
    const batch=writeBatch(db);
    const ref=reuse?doc(db,'driverAdminAudit',reuse):doc(collection(db,'driverAdminAudit'));
    seen[action]=ref.id;
    if(event)batch.set(ref,{driverUid:uid,adminUid:actor,action,changedAt:serverTimestamp(),...extra});
    const target=doc(db,'drivers',uid);
    const next={...patch,lastAdminEvent:ref.id};
    if(driver)replace?batch.set(target,next):batch.update(target,next);
    return batch.commit();
  }
  await no(updateDoc(doc(admin,'drivers/driver-a'),{profileLocked:true}));
  await no(commit(admin,'driver-a','profile_locked',{profileLocked:true},{event:false}));
  await no(commit(admin,'driver-a','profile_locked',{profileLocked:true},{driver:false}));
  await no(commit(admin,'driver-a','profile_locked',{profileLocked:true},{extra:{password:'not permitted'}}));
  await no(commit(admin,'driver-a','profile_locked',{profileLocked:true},{actor:'different-admin'}));
  await no(commit(admin,'driver-a','unblocked',{profileLocked:true}));
  await no(commit(alice,'driver-a','profile_locked',{profileLocked:true},{actor:'driver-a'}));
  await yes(commit(admin,'driver-a','profile_locked',{profileLocked:true}));
  const saved=seen.profile_locked;
  const ref=doc(admin,'driverAdminAudit',saved);
  const event=(await yes(getDocFromServer(ref))).data();
  assert.equal(event.driverUid,'driver-a');assert.equal(event.adminUid,'approved-admin');
  assert.equal(event.action,'profile_locked');assert.ok(event.changedAt?.toDate());
  await no(getDocFromServer(doc(alice,'driverAdminAudit',saved)));
  await no(getDocsFromServer(collection(alice,'driverAdminAudit')));
  await no(updateDoc(ref,{action:'profile_unlocked'}));
  await no(deleteDoc(ref));
  await no(commit(admin,'driver-b','profile_locked',{profileLocked:true},{event:false,reuse:saved}));
  await yes(commit(admin,'driver-a','profile_unlocked',{profileLocked:false}));
  await yes(commit(admin,'driver-a','blocked',{status:'blocked'}));
  await yes(commit(admin,'driver-a','unblocked',{status:'pending'}));
  await env.withSecurityRulesDisabled(async context=>{
    const db=context.firestore();
    await setDoc(doc(db,'drivers/driver-a/private/identity'),{address:'Approved test address',submittedAt:serverTimestamp()});
  });
  await yes(commit(admin,'driver-a','approved',{status:'approved',reviewedAt:serverTimestamp()}));
  const wipe=writeBatch(admin),driver=doc(admin,'drivers/driver-a'),removed=doc(collection(admin,'driverAdminAudit'));
  wipe.set(driver,{status:'deleted',deletedAt:serverTimestamp(),lastAdminEvent:removed.id});
  wipe.delete(doc(admin,'drivers/driver-a/private/identity'));
  wipe.set(removed,{driverUid:'driver-a',adminUid:'approved-admin',action:'deleted',changedAt:serverTimestamp()});
  await yes(wipe.commit());
  assert.equal((await getDocsFromServer(collection(admin,'driverAdminAudit'))).size,6);
  const marker=doc(admin,'maintenance','dataReset');
  const runId='dc888888-aabb-4aab-bbba-dddddddddddd';
  const markerStart=mode=>setDoc(marker,{mode,phase:'working',startedAt:serverTimestamp(),
    updatedAt:serverTimestamp(),startedBy:'approved-admin',runId});
  const clearEvent=(db)=>{const batch=writeBatch(db);
    batch.update(doc(db,'maintenance','dataReset'),{updatedAt:serverTimestamp()});
    batch.delete(doc(db,'driverAdminAudit',saved));return batch.commit();};
  await yes(markerStart('customers'));
  await no(clearEvent(admin));
  await yes(updateDoc(marker,{phase:'finished',updatedAt:serverTimestamp()}));
  await yes(deleteDoc(marker));
  await yes(markerStart('all'));
  await no(deleteDoc(ref));
  await no(clearEvent(invited));
  await yes(clearEvent(admin));
});
