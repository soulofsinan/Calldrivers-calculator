'use strict';
const crypto=require('node:crypto');
const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {onSchedule}=require('firebase-functions/v2/scheduler');
const {defineString}=require('firebase-functions/params');
const {getFirestore,Timestamp,GeoPoint,FieldValue,FieldPath}=require('firebase-admin/firestore');
const {getAuth}=require('firebase-admin/auth');
const {getStorage}=require('firebase-admin/storage');
const C=require('./backup-core');
const BUCKET=defineString('CD_BACKUP_BUCKET',{description:'Private Cloud Storage bucket for Call Drivers backups; no public grants.'});
const region='asia-south1',opts={region,memory:'1GiB',timeoutSeconds:540,maxInstances:1,cors:['https://soulofsinan.github.io']};
const sdk={Timestamp,GeoPoint};
function services(){const db=getFirestore();const project=db.projectId||process.env.GCLOUD_PROJECT||process.env.GOOGLE_CLOUD_PROJECT;const bucket=getStorage().bucket(BUCKET.value());return {db,project,bucket,auth:getAuth()};}
async function owner(request,fresh=true){
 const a=request.auth;
 if(!a?.uid||a.token?.email_verified!==true)throw new HttpsError('unauthenticated','Verify your email first.');
 const [role,u]=await Promise.all([getFirestore().doc('admins/'+a.uid).get(),getAuth().getUser(a.uid)]);
 if(!role.exists||role.data()?.managed===true||u.disabled)throw new HttpsError('permission-denied','Original administrator only.');
 if(fresh&&(!Number.isSafeInteger(a.token.auth_time)||Date.now()/1000-a.token.auth_time<0||Date.now()/1000-a.token.auth_time>300))throw new HttpsError('failed-precondition','Enter your administrator password again.');
 return a.uid;
}
async function snapshotArchive(svc){
 const {db,project}=svc;
 // Single read-only Firestore transaction provides a consistent snapshot,
 // not separate downloads of live collections while writes occur.
 return db.runTransaction(async tx=>{
  const records=[];let bytes=0;
  const add=d=>{if(!C.scope(d.ref.path))return;const row={path:d.ref.path,value:C.encode(d.data(),sdk)};bytes+=Buffer.byteLength(JSON.stringify(row))+1;if(records.length>=C.MAX_DOCS||bytes>C.MAX_BYTES-4096)throw Error('Backup exceeds size limit; use managed Firestore export.');records.push(row);};
  const scan=async collection=>{
   let cur;while(true){let q=collection.orderBy(FieldPath.documentId()).limit(100);if(cur)q=q.startAfter(cur);const page=await tx.get(q);if(page.empty)return;page.docs.forEach(add);if(page.size<100)return;cur=page.docs.at(-1);}
  };
  const busy=await tx.get(db.doc('maintenance/dataReset'));if(busy.exists)throw new HttpsError('failed-precondition','A reset or restore is in progress.');
  const counter=(await tx.get(db.doc('counters/calculations'))).data()?.number||0;
  for(const name of C.roots)await scan(db.collection(name));
  await scan(db.collectionGroup('private'));await scan(db.collectionGroup('messages'));await scan(db.collectionGroup('media'));
  return Buffer.from(JSON.stringify({version:1,project,createdAt:new Date().toISOString(),counter,documents:records}));
 },{readOnly:true});
}
async function makeBackup(by,svc=services()){
 const {db,bucket}=svc,id=new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomUUID();const packed=await snapshotArchive(svc);
 const file=bucket.file('call-drivers/operational/'+id+'.json');
 await file.save(packed,{resumable:false,contentType:'application/json',metadata:{cacheControl:'private,no-store'},preconditionOpts:{ifGenerationMatch:0}});
 const manifest=JSON.parse(packed.toString('utf8'));const data={id,createdAt:FieldValue.serverTimestamp(),by,bytes:packed.length,count:manifest.documents.length,digest:C.checksum(packed)};
 try{await db.doc('backupRecords/'+id).create(data);}catch(error){await file.delete({ignoreNotFound:true}).catch(()=>{});throw error;}
 return {id,count:data.count,bytes:data.bytes};
}
const cleanId=id=>typeof id==='string'&&/^[0-9TZ-]{20,40}-[a-f0-9-]{36}$/.test(id);
exports.cdCreateBackup=onCall(opts,async request=>makeBackup(await owner(request)));
exports.cdListBackups=onCall(opts,async request=>{
 await owner(request,false);const result=await getFirestore().collection('backupRecords').orderBy('createdAt','desc').limit(30).get();
 return {backups:result.docs.map(d=>{const x=d.data();return {id:d.id,count:x.count,bytes:x.bytes,createdAt:x.createdAt?.toMillis()||0};})};
});
exports.cdScheduledBackup=onSchedule({region,schedule:'15 2 * * *',timeZone:'Asia/Kolkata',timeoutSeconds:540,memory:'1GiB',maxInstances:1},async()=>makeBackup('scheduled'));
exports.cdRestoreBackup=onCall(opts,async request=>{const uid=await owner(request),id=request.data?.id;
 if(!cleanId(id)||request.data?.confirmation!=='RESTORE MISSING DATA')throw new HttpsError('invalid-argument','Invalid restore confirmation.');return restoreBackup(uid,id);});
async function restoreBackup(uid,id,svc=services()){
 const {db,project,bucket,auth}=svc,meta=await db.doc('backupRecords/'+id).get();
 if(!meta.exists)throw new HttpsError('not-found','Backup unavailable.');
 const m=meta.data(),file=bucket.file('call-drivers/operational/'+id+'.json'),[info]=await file.getMetadata();
 if(+info.size!==m.bytes||m.bytes>C.MAX_BYTES)throw new HttpsError('failed-precondition','Backup size verification failed.');
 const [bytes]=await file.download();
 if(C.checksum(bytes)!==m.digest)throw new HttpsError('failed-precondition','Backup integrity verification failed.');
 return applyArchive(uid,id,bytes,svc);
}
async function applyArchive(uid,id,bytes,svc){
 const {db,project,auth}=svc;const {records,counter}=C.parseBackup(bytes,project,sdk);
 // A restore is intentionally create-missing-only, never overwrites or
 // deletes existing data. Use a server-owned marker to pause ordinary writes
 // while applying it, and fence a timed-out or superseded worker.
 const marker=db.doc('maintenance/dataReset'),runId=crypto.randomUUID();
 await db.runTransaction(async tx=>{
  const previous=await tx.get(marker);
  if(previous.exists){const p=previous.data();if(p.mode!=='restore'||p.leaseUntil?.toMillis?.()>Date.now())throw new HttpsError('failed-precondition','Another maintenance job is in progress.');}
  tx.set(marker,{mode:'restore',phase:'restoring',runId,startedBy:uid,startedAt:FieldValue.serverTimestamp(),leaseUntil:Timestamp.fromMillis(Date.now()+600000)});
 });
 let restored=0,skipped=0;const conflicts=new Set();
 try {
 const profiles=records.filter(r=>r.path.startsWith('drivers/')&&r.path.split('/').length===2);
 const managedByName=new Map(profiles.filter(r=>r.value.adminProvisioned===true).map(r=>[r.value.username,r]));
 const incomingAliases=new Map(records.filter(r=>r.path.startsWith('provisionedLogins/')).map(r=>[r.path.split('/')[1],r]));
 // Existing auth accounts are not restored or recreated; reject aliases owned
 // by a different user before reviving a profile.
 for(let i=0;i<profiles.length;i+=100){const part=profiles.slice(i,i+100),uids=part.map(r=>r.path.split('/')[1]);const found=await auth.getUsers(uids.map(uid=>({uid})));const valid=new Map(found.users.filter(u=>!u.disabled).map(u=>[u.uid,u]));
  for(const row of part){
   const id=row.path.split('/')[1], user=valid.get(id), name=row.value.username;
   if(!user){conflicts.add(id);continue;}
   if(name){
    const reservation=await db.doc('usernames/'+name).get();
    if(reservation.exists&&reservation.data()?.uid!==id)conflicts.add(id);
   }
   if(row.value.adminProvisioned===true){
    const source=incomingAliases.get(name)?.value, live=(await db.doc('provisionedLogins/'+name).get()).data();
    const alias=row.value.email;
    if(!/^[a-z][a-z0-9_]{2,23}$/.test(name||'') || !/^d-[0-9a-f]{32}@drivers[.]calldrivers[.]invalid$/.test(alias||'') ||
       user.email!==alias || !source || Object.keys(source).length!==1 || source.alias!==alias ||
       (live && live.alias!==alias))conflicts.add(id);
   }
  }
 }
  // Restore primary driver records first; if a current driver conflicts, do
  // not graft their old identity/contact details or alias onto that profile.
  records.sort((a,b)=>(a.path.startsWith('drivers/')&&a.path.split('/').length===2?-1:0)-(b.path.startsWith('drivers/')&&b.path.split('/').length===2?-1:0));
  for(let i=0;i<records.length;i+=60){
   const page=records.slice(i,i+60);
   const result=await db.runTransaction(async tx=>{
    const lock=await tx.get(marker);
    if(lock.data()?.runId!==runId)throw Error('Restore ownership changed');
    const snaps=await tx.getAll(...page.map(r=>db.doc(r.path)));
    let created=0,ignored=0;const collision=[];
    for(let j=0;j<page.length;j++){
     const r=page[j],p=r.path.split('/');if(snaps[j].exists){
      if(p[0]==='drivers'&&p.length===2&&JSON.stringify(C.encode(snaps[j].data(),sdk))!==JSON.stringify(C.encode(r.value,sdk)))collision.push(p[1]);ignored++;continue;
     }
     const managedParent=p[0]==='provisionedLogins'?managedByName.get(p[1]):null;
     if(p[0]==='provisionedLogins'&&(!managedParent||managedParent.value.email!==r.value.alias)){ignored++;continue;}
     const parent=managedParent?managedParent.path.split('/')[1]:
       p[0]==='drivers'||p[0]==='driverAvatars'||p[0]==='driverChats'||p[0]==='chatInbox'?p[1]:p[0]==='usernames'?r.value.uid:null;
     if(parent&&(conflicts.has(parent)||collision.includes(parent))){ignored++;continue;}
     tx.create(snaps[j].ref,r.value);created++;
    }
    return {created,ignored,collision};
   });
   restored+=result.created;skipped+=result.ignored;result.collision.forEach(x=>conflicts.add(x));
  }
  await db.runTransaction(async tx=>{
   const lock=await tx.get(marker),ref=db.doc('counters/calculations'),state=await tx.get(ref);if(lock.data()?.runId!==runId)throw Error('Restore ownership changed');
   const current=state.data()?.number||0;if(counter>current)tx.set(ref,{number:counter});
  });
  await db.doc('backupRestoreAudit/'+runId).create({backupId:id,adminUid:uid,restored,skipped,createdAt:FieldValue.serverTimestamp()});
  return {restored,skipped};
 }finally{
  await db.runTransaction(async tx=>{const lock=await tx.get(marker);if(lock.data()?.runId===runId)tx.delete(marker);});
 }}
Object.defineProperty(exports,'_test',{value:{makeBackup,restoreBackup,snapshotArchive,applyArchive}});
