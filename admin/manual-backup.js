// Spark-plan manual backup. Temporarily freeze operational writes via the
// bounded, owner-only marker so this export is consistent across reads.
const ITER=600000,MAX=64*1024*1024;
const bytes64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);};
function encode(v,sdk){
 if(v===null||typeof v==='string'||typeof v==='boolean'||typeof v==='number'&&Number.isFinite(v))return v;
 if(v instanceof sdk.Timestamp)return {$:'ts',s:v.seconds,n:v.nanoseconds};
 if(v?.toUint8Array)return {$:'bytes',v:bytes64(v.toUint8Array())};
 if(v instanceof sdk.GeoPoint)return {$:'geo',lat:v.latitude,lng:v.longitude};
 if(Array.isArray(v))return {$:'arr',v:v.map(x=>encode(x,sdk))};
 if(v&&Object.getPrototypeOf(v)===Object.prototype)return {$:'map',v:Object.entries(v).sort(([a],[b])=>a.localeCompare(b)).map(([k,x])=>[k,encode(x,sdk)])};
 throw Error('Unsupported value in backup.');
}
export async function encryptManual(data,password){
 if(password.length<12)throw Error('Use a backup passphrase of at least 12 characters.');
 const encoder=new TextEncoder(),salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const raw=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveKey']);
 const key=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:ITER},raw,{name:'AES-GCM',length:256},false,['encrypt']);
 const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode('call-drivers-backup-v1')},key,data);
 return JSON.stringify({format:'cd-backup-encrypted-v1',iterations:ITER,salt:bytes64(salt),iv:bytes64(iv),ciphertext:bytes64(new Uint8Array(ciphertext))});
}
export async function manualArchive(db,uid,project,sdk,stillCurrent,progress=()=>{}){
 const {doc,collection,query,orderBy,limit,startAfter,documentId,runTransaction,getDocsFromServer,getDocFromServer,serverTimestamp,Timestamp}=sdk;
 const marker=doc(db,'maintenance','dataReset'),runId=crypto.randomUUID(),expiry=Timestamp.fromMillis(Date.now()+240000),rows=[];let size=0;
 const guard=()=>{if(!stillCurrent()||Date.now()>expiry.toMillis()-5000)throw Error('Backup stopped or timed out. No file exported.');};
 guard();await runTransaction(db,async tx=>{const s=await tx.get(marker);guard();if(s.exists()&&!(s.data().mode==='backup'&&s.data().leaseUntil?.toMillis?.()<=Date.now()))throw Error('Another maintenance job is running.');
  tx.set(marker,{mode:'backup',phase:'exporting',runId,startedBy:uid,startedAt:serverTimestamp(),leaseUntil:expiry});
 });
 try{
  const add=s=>{if(!s.exists())return;const row={path:s.ref.path,value:encode(s.data(),sdk)};size+=new TextEncoder().encode(JSON.stringify(row)).length+1;if(rows.length>=25000||size>MAX-4096)throw Error('Backup is too large for the browser. Use the local backup tool.');rows.push(row);};
  const scan=async(path,filter=()=>true)=>{
   let cur;const docs=[];while(true){guard();const page=await getDocsFromServer(query(collection(db,...path),orderBy(documentId()),...(cur?[startAfter(cur)]:[]),limit(100)));for(const s of page.docs){if(filter(s)){add(s);docs.push(s.id);}}
    progress(rows.length);if(page.size<100)return docs;cur=page.docs.at(-1);
   }
  };
  const driverIds=await scan(['drivers']);
  for(const name of ['driverAvatars','calculations','paymentAudit','trips','tripAssignments','chatInbox'])await scan([name]);
  await scan(['provisionedLogins']);
  await scan(['usernames'],s=>/^[a-z][a-z0-9_]{2,23}$/.test(s.id));
  for(const id of driverIds){
   guard();for(const name of ['identity','supplemental'])add(await getDocFromServer(doc(db,'drivers',id,'private',name)));
   await scan(['driverChats',id,'messages']);await scan(['driverChats',id,'media']);
  }
  const counter=(await getDocFromServer(doc(db,'counters','calculations'))).data()?.number||0;
  guard();const current=await getDocFromServer(marker);guard();if(current.data()?.runId!==runId)throw Error('Backup lock changed. No file exported.');
  return new TextEncoder().encode(JSON.stringify({version:1,project,createdAt:new Date().toISOString(),counter,documents:rows}));
 }finally{
  await runTransaction(db,async tx=>{const s=await tx.get(marker);if(s.exists()&&s.data().runId===runId&&stillCurrent())tx.delete(marker);}).catch(()=>{});
 }
}
export function mountManualBackup(parent,{auth,app,db,sdk}){
 const d=parent.ownerDocument,m=(tag,text,cls)=>{const e=d.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;if(tag==='button')e.type='button';return e;};
 const section=m('section',null,'cd-settings-group'),status=m('p','','small'),btn=m('button','Download encrypted backup','cd-settings-action');
 const history=m('p','','small');
 const format=new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'});
 function dateKey(uid){return 'cd-manual-backup-date:v1:'+app.options.projectId+':'+uid;}
 function showHistory(u,now){
  let recorded=now;
  try{
   const storage=d.defaultView.localStorage,key=dateKey(u.uid);
   if(now)storage.setItem(key,String(now));
   else recorded=Number(storage.getItem(key));
  }catch{/* Local storage is optional. */}
  const date=recorded?new Date(recorded):null;
  history.textContent=date&&Number.isFinite(date.valueOf())?'Last backup prepared on this device: '+format.format(date)+' IST. Confirm the downloaded file was saved.':'No backup date recorded on this device.';
 }
 status.setAttribute('role','status');const instructions=m('a','Free-plan restore instructions','cd-settings-action');instructions.href='https://github.com/soulofsinan/Calldrivers-calculator/blob/main/BACKUP_SETUP.md';instructions.target='_blank';instructions.rel='noopener noreferrer';
 section.append(m('h3','Free-plan backup'),m('p','Encrypt a manual backup on this device. This briefly pauses operational writes (up to four minutes); run during quiet hours. Restore missing records with the authorized local tool. Keep the file and passphrase separate. The driver account activity log is not included.','cd-settings-note'),history,m('p','Restore is manual with the authorized local tool. The app cannot verify completed restores.','cd-settings-note'),btn,instructions,status);parent.append(section);section.hidden=true;
 let user=null,gen=0,dialog=null;
 function close(){gen++;user=null;section.hidden=true;if(dialog){dialog.close();dialog.remove();dialog=null;}}
 function open(u,original){close();if(original&&u?.emailVerified){user=u;section.hidden=false;status.textContent='';btn.disabled=false;showHistory(u);}}
 btn.onclick=()=>{
  if(!user||dialog)return;const u=user,n=gen,valid=()=>user===u&&auth.currentUser===u&&gen===n;
  const el=dialog=m('dialog',null,'cd-settings-intro'),form=m('form'),password=m('input'),key=m('input'),again=m('input');
  for(const [label,input] of [['Admin password',password],['New backup passphrase (12+ characters)',key],['Repeat backup passphrase',again]]){
   const wrapper=m('label',label);input.type='password';input.required=true;input.autocomplete=input===password?'current-password':'new-password';wrapper.append(input);form.append(wrapper);
  }
  key.minLength=again.minLength=12;const go=m('button','Encrypt and download');go.type='submit';const cancel=m('button','Cancel'),feedback=m('p','','small');form.prepend(m('h2','Encrypted operational backup'));form.append(go,cancel,feedback);el.append(form);d.body.append(el);
  const dismiss=()=>{password.value=key.value=again.value='';el.close();el.remove();if(dialog===el)dialog=null;};cancel.onclick=dismiss;el.addEventListener('cancel',e=>{if(go.disabled)e.preventDefault();else dismiss();});
  form.onsubmit=async e=>{e.preventDefault();if(!valid())return;if(key.value!==again.value){feedback.textContent='Passphrases do not match.';return;}const pw=password.value,passphrase=key.value;password.value=key.value=again.value='';go.disabled=cancel.disabled=btn.disabled=true;feedback.textContent='Verifying administrator…';
   try{await sdk.reauthenticateWithCredential(u,sdk.EmailAuthProvider.credential(u.email,pw));await u.getIdToken(true);if(!valid()||!el.isConnected)return;dismiss();status.textContent='Preparing protected backup…';const data=await manualArchive(db,u.uid,app.options.projectId,sdk,valid,count=>{if(valid())status.textContent='Exporting '+count+' records…';});
    if(!valid()){data.fill(0);return;}const text=await encryptManual(data,passphrase);data.fill(0);if(!valid())return;const url=URL.createObjectURL(new Blob([text],{type:'application/octet-stream'})),a=m('a');a.href=url;a.download='CallDrivers-'+new Date().toISOString().slice(0,10)+'.cdbackup';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);showHistory(u,Date.now());status.textContent='Encrypted backup prepared. Check your downloads and keep the file safe.';
   }catch(error){if(valid()){if(el.isConnected){feedback.textContent='Could not verify account.';go.disabled=cancel.disabled=false;}else status.textContent=error.code?'Could not complete backup. Check connection and try again.':error.message;}}
   finally{if(valid())btn.disabled=false;}
  };el.showModal();password.focus();
 };
 return {open,close};
}
