import {doc,getDocFromServer,writeBatch,sendPasswordResetEmail} from '../firebase.js?v=2.4.0';
import {$,attempt} from '../session.js?v=2.4.0';
const key = 'cd-admin-username:';
export function adminEmail(value) {
  if (value.includes('@') && !value.startsWith('@')) return value;
  let email;
  try { email=localStorage.getItem(key+value.trim().replace(/^@/,'').toLowerCase()); } catch {}
  if (!email) throw Error('Sign in with your email first on this device.');
  return email;
}
export function adminAccount(db,auth) {
  const form=$('adminUsernameForm'), input=$('adminUsername'), reset=$('adminPasswordReset'), status=$('adminProfileStatus');
  let user=auth.currentUser, old='', ready=false, disposed=false;
  const ref=doc(db,'adminProfiles',user.uid);
  const valid=()=>!disposed && auth.currentUser===user;
  const remember=(before,after)=>{try { if(before && before!==after) localStorage.removeItem(key+before); if(after) localStorage.setItem(key+after,user.email); } catch {}};
  $('adminAccountSettings').hidden=false;
  input.disabled=true;
  getDocFromServer(ref).then(snap=>{if(!valid())return;old=snap.data()?.username||'';input.value=old;remember('',old);ready=true;input.disabled=false;}).catch(()=>{if(valid())status.textContent='Username settings unavailable. Reload after the Firestore rules update.';});
  form.onsubmit=e=>{e.preventDefault();if(!valid()||!ready)return;attempt(e.submitter,async()=>{
    const next=input.value.trim().toLowerCase();if(!/^[a-z][a-z0-9_]{2,23}$/.test(next))throw Error('Use 3–24 letters, numbers or underscores; start with a letter.');
    if(next===old)return;
    const batch=writeBatch(db);batch.set(doc(db,'adminUsernames',next),{uid:user.uid});batch.set(ref,{username:next});if(old)batch.delete(doc(db,'adminUsernames',old));
    try{await batch.commit();}catch(e){throw Error(e.code==='permission-denied'?'Username unavailable or account changed. Reload and try another.':(e.code||e.message));}
    if(valid()){remember(old,next);old=next;input.value=next;status.textContent='Username saved. Use your email on a new device.';}
  });};
  reset.onclick=()=>{if(!valid()||!confirm('Send a password change link to your admin email?'))return;attempt(reset,async()=>{await sendPasswordResetEmail(auth,user.email);if(valid())status.textContent='Password change link sent. Open your admin inbox.';});};
  return ()=>{disposed=true;form.onsubmit=reset.onclick=null;input.value=status.textContent='';$('adminAccountSettings').hidden=true;};
}
