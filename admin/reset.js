// This module is invoked only by the original admin after explicit confirmation
// and reauthentication. It never runs a reset on page load.
const PAGE=80;
const modes={transactions:'CLEAR TRANSACTIONS',customers:'CLEAR CUSTOMER DATA',all:'CLEAR ALL DATA'};
export const resetPhrase=mode=>modes[mode];
export const resetCopy={
 customers:'Permanently delete all customer trips, including offered, accepted, in-progress and completed trips, their assignments, calculation records and payment audit. Driver and admin accounts, profiles, IDs, chats, shared locations, driver account activity and the reference counter remain. Do not proceed while a driver is serving a customer.',
 transactions:'Permanently delete calculation and payment audit history. Keep driver profiles, licence documents, contacts, messages, GPS and admin accounts. Reference numbering continues to avoid duplicate receipts.',
 all:'Permanently remove all driver/guest profile records and associated IDs, documents, avatars, usernames, chats, trips, locations, availability, transactions and driver account activity. Admin accounts and the reference counter remain. Firebase sign-in records are not deleted. Email-based drivers can reapply; managed drivers need a new administrator-provisioned login.',
};
export async function clearOperationalData(db,mode,uid,sdk,{progress=()=>{},stillOwner=()=>true}={}){
 if(!modes[mode]||!uid)throw Error('Invalid reset');
 const {doc,collection,query,limit,getDocsFromServer,runTransaction,serverTimestamp}=sdk;
 const runId=crypto.randomUUID();
 const marker=doc(db,'maintenance','dataReset');
 const guard=()=>{if(!stillOwner())throw Error('Account changed. Sign in as original admin to resume.');};
 guard();
 await runTransaction(db,async tx=>{
  guard();const old=await tx.get(marker);
  if(old.exists()){if(old.data().mode!==mode)throw Error('A different reset is in progress. Resume it first.');
   tx.update(marker,{runId,phase:'working',updatedAt:serverTimestamp()});return;}
  tx.set(marker,{mode,startedBy:uid,startedAt:serverTimestamp(),runId,phase:'working',updatedAt:serverTimestamp()});
 });
 const assertRun=(state,phase)=>{if(!state.exists()||state.data().runId!==runId||state.data().mode!==mode||state.data().phase!==phase)throw Error('Reset superseded by another admin window. Reopen Settings to check its status.');};
 let count=0;
 async function commitRemove(refs){
  await runTransaction(db,async tx=>{
   guard();const state=await tx.get(marker);assertRun(state,'working');
   tx.update(marker,{updatedAt:serverTimestamp()});
   for(const ref of refs)tx.delete(ref);
  });count+=refs.length;progress(count);
 }
 async function purge(path,filter=()=>true,pageSize=PAGE){
  while(true){
   guard();const snap=await getDocsFromServer(query(collection(db,...path),limit(pageSize)));
   if(snap.empty)return;
   const selected=snap.docs.filter(filter);
   if(!selected.length)return;
   await commitRemove(selected.map(d=>d.ref));
  }
 }
 await purge(['paymentAudit']);
 await purge(['calculations']);
 if(mode==='customers'||mode==='all'){
  // Active assignments and their referenced trip are removed in one commit;
  // then purge terminal trips (which have no active assignment).
  while(true){
   guard();const assignments=await getDocsFromServer(query(collection(db,'tripAssignments'),limit(PAGE)));
   if(assignments.empty)break;
   for(const assignment of assignments.docs){
    const linked=assignment.data().tripId;
    await commitRemove([assignment.ref,...(typeof linked==='string'&&linked&&!linked.includes('/')?[doc(db,'trips',linked)]:[])]);
   }
  }
  // Rule checks each driver's current assignment; keep this page within
  // Firestore's 20 access-call limit for the whole atomic transaction.
  await purge(['trips'],()=>true,8);
 }
 if(mode==='all'){
  await purge(['driverAdminAudit']);
  // Firestore does not cascade subcollections. Keep each parent until both
  // private documents and all message pages are gone so retries can find it.
  while(true){
   guard();const drivers=await getDocsFromServer(query(collection(db,'drivers'),limit(PAGE)));
   if(drivers.empty)break;
   for(const driver of drivers.docs){
    guard();await purge(['driverChats',driver.id,'media']);await purge(['driverChats',driver.id,'messages']);
    await commitRemove(['identity','supplemental'].map(key=>doc(db,'drivers',driver.id,'private',key)));
    await commitRemove([driver.ref]);
   }
  }
  for(const name of ['driverAvatars','locations','availability','chatInbox'])await purge([name]);
  // Username reservation IDs are the only docs in this collection permitted
  // by its original create rule. Protect internal capability marker names.
  await purge(['provisionedLogins']);
  await purge(['usernames'],d=>/^[a-z][a-z0-9_]{2,23}$/.test(d.id));
 }
 guard();
 await runTransaction(db,async tx=>{guard();const state=await tx.get(marker);assertRun(state,'working');tx.update(marker,{phase:'finished',updatedAt:serverTimestamp()});});
 await runTransaction(db,async tx=>{guard();const state=await tx.get(marker);assertRun(state,'finished');tx.delete(marker);});
 return count;
}
export function mountDataReset(parent,{db,auth,sdk}){
 const d=parent.ownerDocument,make=(tag,text,cls)=>{const el=d.createElement(tag);if(text)el.textContent=text;if(cls)el.className=cls;return el;};
 const box=make('section',null,'cd-settings-group cd-reset-zone');box.hidden=true;
 const status=make('p',null,'small');status.setAttribute('role','status');
 box.append(make('h3','Data reset · Original administrator'),make('p','These actions cannot be undone. Export a protected backup before clearing. Reports and CSV files are not restorable backups.','cd-settings-note'));
 const choices={}, descriptions={};
 for(const [mode,label] of [['customers','Clear customer data'],['transactions','Resume legacy transaction reset'],['all','Clear all data']]){
   const btn=choices[mode]=make('button',label,'cd-settings-action cd-danger');btn.type='button';
   const description=descriptions[mode]=make('p',resetCopy[mode],'cd-settings-note');
   box.append(btn,description);
 }
 box.append(status);parent.append(box);
 let current=null,busy=false,seq=0,stop,activeDialog,lastResult='';
 const {doc,getDocFromServer,onSnapshot,EmailAuthProvider,reauthenticateWithCredential}=sdk;
 function update(state){
  const mode=state?.mode;
  for(const [key,button] of Object.entries(choices)){
   button.disabled=busy||!!mode&&key!==mode;
   if(key==='transactions')button.hidden=descriptions[key].hidden=mode!=='transactions';
   button.textContent=mode===key?'Resume '+(key==='all'?'full data reset':key==='customers'?'customer data reset':'legacy transaction reset'):(key==='all'?'Clear all data':key==='customers'?'Clear customer data':'Resume legacy transaction reset');
  }
  if(!busy){
   if(mode==='backup')status.textContent='A manual backup is in progress or waiting for its lease to expire. Try another backup to release an expired lease.';
   else if(mode==='restore')status.textContent='A protected backup restore is in progress. Do not reset data.';
   else if(mode)status.textContent='A reset is paused or in progress. Reauthenticate and resume it before normal writes can continue.';
   else status.textContent=lastResult;
  }
 }
 async function open(user,original){
  close();
  if(!original||!user?.emailVerified)return;
  current=user;const n=seq;
  try{
   const state=await getDocFromServer(doc(db,'maintenance','dataReset'));
   if(current!==user||seq!==n)return;
   box.hidden=false;update(state.data());
   stop=onSnapshot(doc(db,'maintenance','dataReset'),{includeMetadataChanges:true},s=>{if(current===user&&!s.metadata.fromCache)update(s.data());},()=>{});
  }catch{ /* Previous rules do not permit reset. Leave controls hidden. */ }
 }
 function close(){seq++;current=null;stop?.();stop=null;box.hidden=true;status.textContent='';lastResult='';if(activeDialog){activeDialog.querySelector('input[type=password]').value='';activeDialog.close();activeDialog.remove();activeDialog=null;}}
 function confirmReset(mode){
  if(busy||!current||auth.currentUser!==current||!auth.currentUser.email)return;
  const user=current,expected=resetPhrase(mode);
  const dialog=make('dialog',null,'cd-settings-intro cd-reset-confirm');
  const title=make('h2',mode==='all'?'Clear all driver data?':mode==='customers'?'Clear customer data, including active trips?':'Resume legacy transaction reset?');
  const form=make('form');const info=make('p',resetCopy[mode]);
  const instruction=make('label','Type '+expected);const phrase=make('input');phrase.type='text';phrase.autocomplete='off';phrase.required=true;instruction.append(phrase);
  const passLabel=make('label','Admin password');const pass=make('input');pass.type='password';pass.autocomplete='current-password';pass.required=true;passLabel.append(pass);
  const cancel=make('button','Cancel','cd-settings-action');cancel.type='button';
  const go=make('button','Permanently clear','cd-settings-action cd-danger');go.type='submit';
  const feedback=make('p',null,'small');feedback.setAttribute('role','status');
  form.append(info,instruction,passLabel,go,cancel,feedback);dialog.append(title,form);d.body.append(dialog);activeDialog=dialog;
  function dismiss(){pass.value='';if(dialog.isConnected){dialog.close();dialog.remove();}if(activeDialog===dialog)activeDialog=null;}
  cancel.onclick=dismiss;dialog.addEventListener('cancel',ev=>{ev.preventDefault();if(!busy)dismiss();});
  form.onsubmit=async e=>{
   e.preventDefault();
   if(phrase.value!==expected){feedback.textContent='The confirmation text does not match.';return;}
   if(auth.currentUser!==user||current!==user){dismiss();return;}
   go.disabled=cancel.disabled=true;busy=true;lastResult='';status.textContent='Verifying administrator…';
   const password=pass.value;pass.value='';
   try{
    await reauthenticateWithCredential(user,EmailAuthProvider.credential(user.email,password));
    await user.getIdToken(true);
    const role=await getDocFromServer(doc(db,'admins',user.uid));
    if(!role.exists()||role.data().managed===true||auth.currentUser!==user||current!==user||!dialog.isConnected)throw Error('Original admin required.');
    dismiss();update({mode});status.textContent='Clearing selected data…';
    const count=await clearOperationalData(db,mode,user.uid,sdk,{stillOwner:()=>current===user&&auth.currentUser===user,progress:n=>status.textContent='Reset in progress · '+n+' record operations. Keep this app open.'});
    lastResult='Reset completed. '+count+' delete operations. Reference numbering retained.';status.textContent=lastResult;
   }catch(error){
    if(dialog.isConnected){feedback.textContent='Could not verify or begin the reset. Check the password and connection.';go.disabled=cancel.disabled=false;}
    else {lastResult=error.message?.startsWith('Reset superseded')?'Another admin window took over this reset. Check its status.':'Reset interrupted. Reconnect and reauthenticate to resume the same reset.';status.textContent=lastResult;}
   }finally{
    busy=false;
    if(current===user)try{const state=await getDocFromServer(doc(db,'maintenance','dataReset'));update(state.data());}catch{}
   }
  };
  dialog.showModal();phrase.focus();
 }
 for(const [mode,button] of Object.entries(choices))button.onclick=()=>confirmReset(mode);
 return {open,close};
}
