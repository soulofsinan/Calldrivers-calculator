import {auditPatch,auditUpdate} from './driver-admin-audit-fixture.mjs';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails as deny,assertSucceeds as allow} from '@firebase/rules-unit-testing';
import {Bytes,doc,getDoc,writeBatch,setDoc,updateDoc,deleteDoc,deleteField,serverTimestamp,Timestamp,setLogLevel} from 'firebase/firestore';
test('guest application, protected identity and active-trip access',async t=>{
 setLogLevel('silent');
 const env=await initializeTestEnvironment({projectId:'demo-cd-security',firestore:{host:'127.0.0.1',port:8787,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});t.after(()=>env.cleanup());await env.clearFirestore();
 const db=(uid,verified=true)=>env.authenticatedContext(uid,{email_verified:verified,email:uid+'@example.test'}).firestore();
 const guest=db('guest'),unverified=db('guest',false),ops=db('ops'),other=db('other');
 const d=a=>doc(a,'drivers','guest'),i=a=>doc(a,'drivers','guest','private','identity'),s=a=>doc(a,'drivers','guest','private','supplemental'),loc=a=>doc(a,'locations','guest'),duty=a=>doc(a,'availability','guest'),pointer=a=>doc(a,'tripAssignments','guest');
 const photo=Bytes.fromUint8Array(new Uint8Array(2048)),identity={address:'Example street',portrait:photo,front:photo,back:photo,submittedAt:serverTimestamp()},extra={currentAddress:'Example street',updatedAt:serverTimestamp()};
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'admins','ops'),{}));
 await deny(setDoc(d(unverified),{email:'guest@example.test',status:'guest',createdAt:serverTimestamp()}));
 await allow(setDoc(d(guest),{email:'guest@example.test',status:'guest',createdAt:serverTimestamp()}));
 await deny(getDoc(d(unverified)));await deny(getDoc(d(other)));await deny(getDoc(i(other)));
 function apply(a,user='guestname',withAlias=true){const b=writeBatch(a);if(withAlias)b.set(doc(a,'usernames',user),{uid:'guest'});b.set(i(a),{address:'Example street',submittedAt:serverTimestamp()});b.update(d(a),{username:user,name:'Example Guest',phone:'+919876543210',profileComplete:true,status:'pending'});b.delete(loc(a));b.delete(duty(a));return b.commit();}
 await deny(apply(unverified));await deny(apply(guest,'guestname',false));await allow(apply(guest));const submitted=(await getDoc(i(guest))).data();if('front' in submitted||'back' in submitted||'portrait' in submitted)throw Error('Unexpected photo');await deny(updateDoc(d(guest),{status:'approved',reviewedAt:serverTimestamp()}));
 await allow(auditUpdate(ops,'guest','ops','approved',{status:'approved',reviewedAt:serverTimestamp()}));
 await env.withSecurityRulesDisabled(c=>setDoc(pointer(c.firestore()),{tripId:'ongoing'}));
 const block=()=>{const b=writeBatch(ops);b.update(d(ops),auditPatch(ops,b,'guest','ops','blocked',{status:'blocked'}));b.delete(loc(ops));b.delete(duty(ops));return b.commit();};
 const remove=()=>{const b=writeBatch(ops);b.set(d(ops),auditPatch(ops,b,'guest','ops','deleted',{status:'deleted',deletedAt:serverTimestamp()}));for(const x of [i(ops),s(ops),loc(ops),duty(ops),doc(ops,'driverAvatars','guest')])b.delete(x);return b.commit();};
 const revise=()=>{const b=writeBatch(guest);b.set(i(guest),identity);b.set(s(guest),extra);b.update(d(guest),{status:'pending',reviewedAt:deleteField(),editCount:1,editWindowAt:serverTimestamp()});b.delete(loc(guest));b.delete(duty(guest));return b.commit();};
 await deny(block());await deny(remove());await deny(revise());
 await env.withSecurityRulesDisabled(c=>deleteDoc(pointer(c.firestore())));
 await allow(revise());await allow(auditUpdate(ops,'guest','ops','approved',{status:'approved',reviewedAt:serverTimestamp()}));await allow(block());
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'maintenance','dataReset'),{mode:'backup',phase:'exporting',leaseUntil:Timestamp.fromMillis(Date.now()+180000)}));
 await deny(setDoc(doc(ops,'adminInvites','new@example.test'),{email:'new@example.test',username:'newadmin',invitedBy:'ops',createdAt:serverTimestamp()}));
});
