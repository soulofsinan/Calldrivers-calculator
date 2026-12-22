// Calls trusted backend only. No direct client reimport or public bucket URL.
const load=()=>import('https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js');
export function mountBackups(parent,{auth,app,sdk}){
 const d=parent.ownerDocument,node=(t,v,c)=>{const e=d.createElement(t);if(v)e.textContent=v;if(c)e.className=c;if(t==='button')e.type='button';return e;};
 const section=node('section',null,'cd-settings-group'),status=node('p','','small'),select=node('select'),refresh=node('button','Load backups','cd-settings-action'),create=node('button','Create backup','cd-settings-action'),restore=node('button','Restore missing records','cd-settings-action cd-danger');
 section.append(node('h3','Backups · Original administrator'),node('p','Private cloud backups include driver documents, trip history, chats, payment audit and calculations. Login accounts, administrator roles, push tokens and old GPS positions are not restored. Existing records are never overwritten.','cd-settings-note'),refresh,create,select,restore,status);
 status.setAttribute('role','status');select.setAttribute('aria-label','Select backup');parent.append(section);section.hidden=true;let user=null,epoch=0,busy=false,dialog=null;
 function current(u,n){return user===u&&auth.currentUser===u&&epoch===n;}
 function render(){refresh.disabled=create.disabled=busy;restore.disabled=busy||!select.value;}
 function close(){epoch++;user=null;busy=false;section.hidden=true;select.replaceChildren();status.textContent='';if(dialog){dialog.close();dialog.remove();dialog=null;}}
 function open(u,original){close();if(original&&u?.emailVerified){user=u;section.hidden=false;status.textContent='Load backups to check server availability.';render();}}
 async function call(name,data){const {getFunctions,httpsCallable}=await load();return (await httpsCallable(getFunctions(app,'asia-south1'),name,{timeout:540000})(data)).data;}
 function describe(error){return error?.code==='functions/not-found'||error?.code==='functions/unavailable'?'Backup server is not connected. Cloud Functions and a private backup bucket must be configured first.':error?.message||'Unable to access backups.';}
 async function list(){const u=user,n=epoch;if(!u||busy)return;busy=true;render();status.textContent='Loading backups…';
  try{const result=await call('cdListBackups',{});if(!current(u,n))return;const placeholder=node('option','Select a backup');placeholder.value='';select.replaceChildren(placeholder,...result.backups.map(b=>{const e=node('option',new Date(b.createdAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})+' IST · '+b.count+' records');e.value=b.id;return e;}));status.textContent=result.backups.length?'Backups ready.':'No backups found.';}
  catch(e){if(current(u,n))status.textContent=describe(e);}finally{if(current(u,n)){busy=false;render();}}
 }
 function start(action){
  if(!user||busy||dialog)return;const u=user,n=epoch,id=select.value,restoring=action==='restore';if(restoring&&!id)return;
  dialog=node('dialog',null,'cd-settings-intro');const form=node('form'),pass=node('input');pass.type='password';pass.autocomplete='current-password';pass.required=true;const phrase=node('input');phrase.required=restoring;phrase.autocomplete='off';
  const pl=node('label','Admin password');pl.append(pass);const typed=node('label','Type RESTORE MISSING DATA');typed.append(phrase);
  const go=node('button',restoring?'Restore':'Create private backup');go.type='submit';const cancel=node('button','Cancel');const feedback=node('p','','small');
  form.append(node('h2',restoring?'Restore missing records?':'Create a private backup?'),node('p',restoring?'Only missing records will be recreated; active trips will not be resumed. Keep the app open.':'Operational data will be copied to a restricted cloud bucket.'),pl);if(restoring)form.append(typed);form.append(go,cancel,feedback);dialog.append(form);d.body.append(dialog);const el=dialog;
  const dismiss=()=>{pass.value='';el.close();el.remove();if(dialog===el)dialog=null;};cancel.onclick=dismiss;el.addEventListener('cancel',e=>{if(busy)e.preventDefault();else dismiss();});
  form.onsubmit=async e=>{e.preventDefault();if(!current(u,n)||busy)return;if(restoring&&phrase.value!=='RESTORE MISSING DATA'){feedback.textContent='Confirmation does not match.';return;}busy=true;render();go.disabled=cancel.disabled=true;const pw=pass.value;pass.value='';feedback.textContent='Verifying account…';
   try{await sdk.reauthenticateWithCredential(u,sdk.EmailAuthProvider.credential(u.email,pw));await u.getIdToken(true);if(!current(u,n)||!el.isConnected)return;dismiss();status.textContent=restoring?'Restoring missing operational records…':'Creating backup…';
    const result=await call(restoring?'cdRestoreBackup':'cdCreateBackup',restoring?{id,confirmation:'RESTORE MISSING DATA'}:{});if(!current(u,n))return;
    status.textContent=restoring?'Restore complete: '+result.restored+' recreated; '+result.skipped+' preserved or skipped.':'Backup created: '+result.count+' records. Tap Load backups to see it.';
   }catch(error){if(!current(u,n))return;if(el.isConnected){feedback.textContent='Could not verify administrator.';go.disabled=cancel.disabled=false;}else status.textContent=describe(error);}finally{if(current(u,n)){busy=false;render();}}
  };el.showModal();pass.focus();
 }
 refresh.onclick=list;create.onclick=()=>start('backup');restore.onclick=()=>start('restore');select.onchange=render;
 return {open,close};
}
