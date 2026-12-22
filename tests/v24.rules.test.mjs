import {auditPatch,auditUpdate} from './driver-admin-audit-fixture.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails as deny,assertSucceeds as allow} from '@firebase/rules-unit-testing';
import {Bytes,doc,getDoc,getDocs,collection,writeBatch,setDoc,updateDoc,deleteDoc,deleteField,serverTimestamp,setLogLevel} from 'firebase/firestore';
test('v2.4 profiles, avatars and private documents',async(t)=>{
  setLogLevel('silent');
  const env=await initializeTestEnvironment({projectId:'demo-cd-v24',firestore:{host:'127.0.0.1',port:8787,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});
  t.after(()=>env.cleanup()); await env.clearFirestore();
  const db=uid=>env.authenticatedContext(uid,{email_verified:true,email:uid+'@example.test'}).firestore();
  const alice=db('alice'),bob=db('bob'),ops=db('ops'),ops2=db('ops2'),anon=env.unauthenticatedContext().firestore();
  const bytes=Bytes.fromUint8Array(new Uint8Array(2048));
  const identity={address:'Coast House, Kerala',portrait:bytes,front:bytes,back:bytes,submittedAt:serverTimestamp()};
  const extra={currentAddress:'New Residence, Kerala',aadhaarMasked:bytes,licenceSheet:bytes,updatedAt:serverTimestamp()};
  const photo={photo:bytes,updatedAt:serverTimestamp()};
  await env.withSecurityRulesDisabled(async c=>{
    const a=c.firestore();
    for(const id of ['ops','ops2']) await setDoc(doc(a,'admins',id),{});
    for(const uid of ['alice','bob']){
      await setDoc(doc(a,'drivers',uid),{name:uid,phone:'9876543210',email:uid+'@example.test',status:'approved',profileComplete:true,username:uid,reviewedAt:serverTimestamp(),createdAt:serverTimestamp()});
      await setDoc(doc(a,'usernames',uid),{uid}); await setDoc(doc(a,'drivers',uid,'private','identity'),identity);
    }
  });
  const ref=(d,uid='alice')=>doc(d,'drivers',uid), priv=(d,key,uid='alice')=>doc(d,'drivers',uid,'private',key), avatar=(d,uid='alice')=>doc(d,'driverAvatars',uid);
  const rename=async(d,uid,old,next,admin=false)=>{
    const index=admin?'adminUsernames':'usernames', target=admin?'adminProfiles':'drivers', b=writeBatch(d);
    b.set(doc(d,index,next),{uid}); if(admin)b.set(doc(d,target,uid),{username:next});else {const profile=(await getDoc(doc(d,target,uid))).data();b.update(doc(d,target,uid),{username:next,editCount:(profile?.editCount||0)+1,editWindowAt:profile?.editWindowAt||serverTimestamp()});}
    if(old)b.delete(doc(d,index,old));return b.commit();
  };
  await t.test('private ownership and editable avatars',async()=>{
    const save=writeBatch(alice);save.set(avatar(alice),photo);save.update(ref(alice),{editCount:1,editWindowAt:serverTimestamp()});await allow(save.commit());
    await deny(setDoc(avatar(bob),photo));
    await deny(setDoc(avatar(alice),{...photo,photo:Bytes.fromUint8Array(new Uint8Array(65537))}));
    await deny(getDoc(avatar(anon))); await deny(getDoc(avatar(bob))); await allow(getDoc(avatar(ops)));
    await allow(getDocs(collection(ops,'driverAvatars'))); await deny(getDocs(collection(alice,'driverAvatars')));
    await deny(getDoc(priv(bob,'supplemental')));await deny(getDoc(priv(anon,'supplemental')));
  });
  await t.test('atomic rename and admin alias privacy',async()=>{
    await deny(updateDoc(ref(alice),{username:'newalice'}));await deny(rename(alice,'alice','alice','bob'));
    await allow(rename(alice,'alice','alice','newalice'));
    assert.equal((await allow(getDoc(ref(alice)))).data().username,'newalice');
    await deny(getDoc(doc(bob,'usernames','newalice')));
    await deny(rename(alice,'alice',null,'fakeadmin',true));
    await allow(rename(ops,'ops',null,'dispatch',true));
    await deny(rename(ops2,'ops2',null,'dispatch',true));
    await allow(rename(ops,'ops','dispatch','dispatch2',true));
    await allow(getDoc(doc(ops,'adminProfiles','ops')));
    await allow(getDoc(doc(ops2,'adminProfiles','ops')));
    await deny(getDoc(doc(ops,'adminUsernames','dispatch2')));
  });
  await t.test('document edits require review and clear duty',async()=>{
    await allow(setDoc(doc(alice,'availability','alice'),{updatedAt:serverTimestamp()}));
    await deny(setDoc(priv(alice,'supplemental'),extra));
    await deny(updateDoc(priv(alice,'identity'),{address:'Changed address',submittedAt:serverTimestamp()}));
    const window=(await getDoc(ref(alice))).data().editWindowAt;
    function revise(value,dropDuty=true){
      const b=writeBatch(alice);
      b.set(priv(alice,'supplemental'),value);b.set(priv(alice,'identity'),identity);b.update(ref(alice),{status:'pending',reviewedAt:deleteField(),editCount:3,editWindowAt:window});
      if(dropDuty){b.delete(doc(alice,'availability','alice'));b.delete(doc(alice,'locations','alice'));}return b.commit();
    }
    await deny(revise(extra,false)); await deny(revise({...extra,aadhaarMasked:'full-text-id'}));
    await allow(revise(extra)); await allow(getDoc(priv(ops,'supplemental'))); await deny(getDoc(priv(bob,'supplemental')));
    await deny(setDoc(doc(alice,'availability','alice'),{updatedAt:serverTimestamp()}));
    await deny(updateDoc(ref(alice),{status:'approved',reviewedAt:serverTimestamp()}));
    await allow(auditUpdate(ops,'alice','ops','approved',{status:'approved',reviewedAt:serverTimestamp()}));
    await allow(setDoc(doc(alice,'availability','alice'),{updatedAt:serverTimestamp()}));
  });
  await t.test('profile removal clears private supplemental and avatar',async()=>{
    const b=writeBatch(ops);
    b.set(ref(ops),auditPatch(ops,b,'alice','ops','deleted',{status:'deleted',deletedAt:serverTimestamp()}));b.delete(priv(ops,'identity'));b.delete(priv(ops,'supplemental'));b.delete(avatar(ops));b.delete(doc(ops,'availability','alice'));b.delete(doc(ops,'locations','alice'));
    await allow(b.commit());
    await deny(getDoc(priv(alice,'supplemental')));await deny(getDoc(avatar(alice)));
    assert.equal((await allow(getDoc(priv(ops,'supplemental')))).exists(),false);assert.equal((await allow(getDoc(avatar(ops)))).exists(),false);
  });
});
