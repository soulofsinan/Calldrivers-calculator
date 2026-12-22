'use strict';
const { createHash } = require('node:crypto');
const AGE_MS = 30 * 86400_000;
const invalid = new Set(['messaging/registration-token-not-registered','messaging/invalid-registration-token']);
const unique = (x) => [...new Set(x)];
const validId = (x) => typeof x==='string' && x.length>0 && x.length<=128 && !x.includes('/');
const approved = (data) => data?.status==='approved' && data.profileComplete===true &&
  /^[a-z][a-z0-9_]{2,23}$/.test(data.username||'') && typeof data.reviewedAt?.toMillis==='function';
const hash=(token)=>createHash('sha256').update(token).digest('hex');
const tokenOkay=(snap,role,now)=>{
  const t=snap.data();
  const updated=t?.updatedAt?.toMillis?.();
  return t?.role===role && typeof t.token==='string' && t.token.length>=20 && t.token.length<=4096 &&
    snap.id===role+'-'+hash(t.token) && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(t.bindingId||'') &&
    Number.isFinite(updated) && updated <= now+60_000 && now-updated < AGE_MS;
};

function createPushHandlers({ db, messaging, auth, clock=Date.now }) {
  async function available(uid,role){
    if(!validId(uid)) return false;
    const q=await db.doc((role==='admin'?'admins/':'drivers/')+uid).get();
    if(role==='admin'?!q.exists:!approved(q.data())) return false;
    let account;
    try { account=await auth.getUser(uid); }
    catch(e){if(e?.code==='auth/user-not-found')return false;throw e;}
    const d=role==='driver'?q.data():null;
    const ordinary=account.emailVerified===true && !/@drivers[.]calldrivers[.]invalid$/i.test(account.email||'');
    const managed=d?.adminProvisioned===true && account.email===d.email &&
      /^d-[0-9a-f]{32}@drivers[.]calldrivers[.]invalid$/.test(d.email||'');
    return account.disabled!==true && (role==='admin'?account.emailVerified===true:ordinary||managed);
  }
  async function paused(){return (await db.doc('maintenance/dataReset').get()).exists;}
  async function sendTo(uid,role,kind){
    if(!await available(uid,role)) return;
    const refs=await db.collection('pushDevices').doc(uid).collection('tokens').get();
    const now=clock();
    const targets=refs.docs.filter(t=>tokenOkay(t,role,now));
    for(let n=0;n<targets.length;n+=500){
      const batch=targets.slice(n,n+500);
      // Only an opaque install binding and a coarse event type leave the server.
      const result=await messaging.sendEach(batch.map(s=>{
        const {token,bindingId}=s.data();
        return {token,data:{kind,app:role,binding:bindingId},webpush:{headers:{TTL:'300'}}};
      }));
      await Promise.all(result.responses.flatMap((r,index)=>{
        if(r.success || !invalid.has(r.error?.code)) return [];
        const obsolete=batch[index], old=obsolete.data();
        return [db.runTransaction(async tx=>{
          const live=(await tx.get(obsolete.ref)).data();
          if(live?.token===old.token && live.bindingId===old.bindingId) tx.delete(obsolete.ref);
        })];
      }));
      // Avoid logging token-bearing exceptions or retrying successful recipients.
      if(result.responses.some(r=>!r.success&&!invalid.has(r.error?.code)))
        console.error('Push delivery was not accepted for at least one device.');
    }
  }
  const admins=async()=> (await db.collection('admins').get()).docs.map(s=>s.id);
  async function privateChat(event){
    if(await paused()) return;
    const uid=event.params?.uid,message=event.data?.data?.();
    if(!message || !validId(uid) || !validId(message.senderUid)) return;
    if(message.role==='admin' && message.senderUid!==uid && await available(message.senderUid,'admin'))
      await sendTo(uid,'driver','chat');
    else if(message.role==='driver' && message.senderUid===uid && await available(uid,'driver'))
      await Promise.all(unique(await admins()).filter(id=>id!==uid).map(id=>sendTo(id,'admin','chat')));
  }
  async function tripChanged(event){
    if(await paused()) return;
    const before=event.data?.before?.data(), after=event.data?.after?.data();
    if(!after || !before && after.status!=='offered' || before?.status===after.status ||
       !validId(after.driverUid) || !validId(after.createdBy)) return;
    if(!before){
      if(await available(after.createdBy,'admin'))await sendTo(after.driverUid,'driver','trip');
    }else{
      if(before.driverUid!==after.driverUid || before.createdBy!==after.createdBy) return;
      if(after.status==='cancelled'){
        // Only admins can cancel an offer. Either participant can cancel a
        // later stage; Firestore stores no status actor. Both participants
        // then receive a generic cancellation update, never trip details.
        const recipients=[sendTo(after.driverUid,'driver','trip-update')];
        if(before.status!=='offered') recipients.push(sendTo(after.createdBy,'admin','trip-update'));
        await Promise.all(recipients);
      }else if(['accepted','rejected','started','completed'].includes(after.status) &&
          await available(after.driverUid,'driver')) {
        await sendTo(after.createdBy,'admin','trip-update');
      }
    }
  }
  return {privateChat,tripChanged};
}
function registerPushFunctions({ onDocumentCreated, onDocumentWritten, db, messaging, auth, region }) {
  const {privateChat,tripChanged}=createPushHandlers({db,messaging,auth});
  const options=(document)=>region?{document,region}:{document};
  return {
    sendPrivateChatPush:onDocumentCreated(options('driverChats/{uid}/messages/{messageId}'),privateChat),
    sendTripPush:onDocumentWritten(options('trips/{tripId}'),tripChanged),
  };
}
module.exports={createPushHandlers,registerPushFunctions};
