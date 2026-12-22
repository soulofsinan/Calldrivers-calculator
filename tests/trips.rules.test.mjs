import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails as deny,assertSucceeds as allow} from '@firebase/rules-unit-testing';
import {doc,collection,getDoc,getDocs,query,where,setDoc,updateDoc,deleteDoc,writeBatch,runTransaction,serverTimestamp,Timestamp} from 'firebase/firestore';
import {assignTrip,changeTrip} from '../trip.js';
test('trip assignment atomicity, privacy, transitions, and push registration',async t=>{
 const env=await initializeTestEnvironment({projectId:'demo-cd-trips',firestore:{host:'127.0.0.1',port:8787,rules:readFileSync(new URL('../firestore.rules',import.meta.url),'utf8')}});t.after(()=>env.cleanup());await env.clearFirestore();
 const client=uid=>env.authenticatedContext(uid,{email_verified:true,email:uid+'@example.test'}).firestore();
 const admin=client('owner'),a=client('alice'),b=client('bob'),guest=client('guest'),sdk={doc,collection,runTransaction,serverTimestamp},guard=()=>true;
 await env.withSecurityRulesDisabled(async c=>{let db=c.firestore();await setDoc(doc(db,'admins','owner'),{});for(const uid of ['alice','bob'])await setDoc(doc(db,'drivers',uid),{username:uid,status:'approved',profileComplete:true,reviewedAt:Timestamp.now()});await setDoc(doc(db,'drivers','guest'),{status:'guest'});});
 const details={customerPhone:'+919876543210',pickup:'Pickup',dropoff:'Drop',amount:'850.25',amountNotes:'Cash',notes:''};const offer=()=>assignTrip(admin,sdk,'owner','alice',details,guard);
 await deny(assignTrip(a,sdk,'alice','bob',details,guard));
 await deny(assignTrip(admin,sdk,'owner','guest',details,guard));
 const id=await allow(offer());await assert.rejects(offer(),/active trip/);
 await deny(getDoc(doc(b,'trips',id)));await allow(getDoc(doc(a,'trips',id)));await deny(getDocs(collection(a,'trips')));await allow(getDocs(query(collection(a,'trips'),where('driverUid','==','alice'))));
 await assert.rejects(changeTrip(a,sdk,'alice','driver',id,'started',guard));
 await deny(updateDoc(doc(a,'trips',id),{status:'accepted',pickup:'altered',updatedAt:serverTimestamp()}));
 await deny(deleteDoc(doc(a,'tripAssignments','alice')));
 await deny(changeTrip(a,sdk,'alice','driver',id,'accepted',guard)); // no GPS
 const gps=async (accuracy)=>{const w=writeBatch(a);w.set(doc(a,'availability','alice'),{updatedAt:serverTimestamp()});w.set(doc(a,'locations','alice'),{updatedAt:serverTimestamp(),latitude:11.2,longitude:75.7,accuracy});await allow(w.commit());};
 await gps(500);await deny(changeTrip(a,sdk,'alice','driver',id,'accepted',guard)); // imprecise
 await env.withSecurityRulesDisabled(async c=>{const db=c.firestore();await setDoc(doc(db,'locations','alice'),{latitude:11.2,longitude:75.7,accuracy:10,updatedAt:Timestamp.fromMillis(Date.now()-120000)});});
 await deny(changeTrip(a,sdk,'alice','driver',id,'accepted',guard)); // stale
 await gps(10);
 await deny(updateDoc(doc(a,'trips',id),{status:'accepted',updatedAt:serverTimestamp(),acceptedAt:Timestamp.fromMillis(0)}));
 await allow(changeTrip(a,sdk,'alice','driver',id,'accepted',guard));
 const accepted=(await getDoc(doc(a,'trips',id))).data();assert.equal(accepted.customerPhone,details.customerPhone);assert.equal(accepted.amountPaise,85025);assert.ok(accepted.acceptedAt instanceof Timestamp);assert.equal(accepted.acceptedBy,'alice');
 await deny(updateDoc(doc(a,'trips',id),{status:'started',updatedAt:serverTimestamp(),startedAt:serverTimestamp(),amountPaise:1}));
 await allow(deleteDoc(doc(a,'locations','alice')));await deny(changeTrip(a,sdk,'alice','driver',id,'started',guard));await gps(10);
 await allow(changeTrip(a,sdk,'alice','driver',id,'started',guard));
 await allow(changeTrip(a,sdk,'alice','driver',id,'completed',guard));
 const completed=(await getDoc(doc(admin,'trips',id))).data();assert.ok(completed.startedAt instanceof Timestamp);assert.ok(completed.endedAt instanceof Timestamp);assert.ok(completed.endedAt.toMillis()>=completed.startedAt.toMillis());assert.ok(completed.acceptedAt.isEqual(accepted.acceptedAt));assert.equal(completed.startedBy,'alice');assert.equal(completed.endedBy,'alice');
 assert.equal((await getDoc(doc(admin,'tripAssignments','alice'))).exists(),false);
 const id2=await allow(offer());await allow(changeTrip(admin,sdk,'owner','admin',id2,'cancelled',guard));
 const token='driver-'+'a'.repeat(64),row={role:'driver',token:'a'.repeat(30),bindingId:'11111111-1111-1111-1111-111111111111',updatedAt:serverTimestamp()};
 await allow(setDoc(doc(a,'pushDevices','alice','tokens',token),row));await deny(getDoc(doc(b,'pushDevices','alice','tokens',token)));await deny(getDoc(doc(admin,'pushDevices','alice','tokens',token)));await deny(setDoc(doc(guest,'pushDevices','guest','tokens',token),row));await allow(deleteDoc(doc(a,'pushDevices','alice','tokens',token)));
});
