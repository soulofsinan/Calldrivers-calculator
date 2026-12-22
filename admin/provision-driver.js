import {createProvisioningAuth,doc,serverTimestamp,runTransaction,getDocFromServer} from '../firebase.js?v=3.2.7';
import {isProvisionedAlias,loginName,makeProvisionedAlias,validProvisionedName} from '../provisioned-login.js?v=3.2.7';

export function normalizeProvisioning(form){
  const username=loginName(form.username);
  const name=String(form.name||'').trim().replace(/\s+/gu,' ');
  const phone=String(form.phone||'').replace(/[\s-]/g,'');
  const home=String(form.home||'').trim().replace(/\s+/gu,' ');
  const password=form.password;
  if(!validProvisionedName(username))throw Error('Username: use 3–24 letters, digits or underscores; start with a letter.');
  if(typeof password!=='string' || password.length<6 || password.length>128)
    throw Error('Password must be between 6 and 128 characters.');
  if(!name || name.length>80 || !/^\+?[0-9]{10,15}$/.test(phone))throw Error('Enter a full name and valid mobile number.');
  if(home.length<5 || home.length>400)throw Error('Enter the driver’s address.');
  if(form.reviewed!==true)throw Error('Confirm you checked this driver’s identity and approved their access.');
  return {username,name,phone,home,password};
}
export async function provisionDriver(db,adminUser,form,{currentAdmin,createAuth=createProvisioningAuth}){
  const {username,name,phone,home,password}=normalizeProvisioning(form);
  const ensureAdmin=()=>{
    if(currentAdmin()!==adminUser || !adminUser?.emailVerified)throw Error('Admin account changed. Sign in and try again.');
  };
  ensureAdmin();
  const alias=makeProvisionedAlias();
  const session=createAuth();
  let newUser,committed=false,commitStarted=false;
  try{
    newUser=await session.create(alias,password);
    if(!newUser?.uid || newUser.email!==alias || !isProvisionedAlias(newUser.email) || newUser.uid===adminUser.uid)
      throw Error('Could not prepare a separate driver login.');
    ensureAdmin();
    const uid=newUser.uid;
    const driver=doc(db,'drivers',uid);
    const reservation=doc(db,'usernames',username);
    const login=doc(db,'provisionedLogins',username);
    commitStarted=true;
    await runTransaction(db,async tx=>{
      ensureAdmin();
      const [existing,reserved,prior]=await Promise.all([tx.get(driver),tx.get(reservation),tx.get(login)]);
      if(existing.exists() || reserved.exists() || prior.exists())throw Error('That username is taken or reserved. Choose another.');
      ensureAdmin();
      tx.set(driver,{username,name,phone,email:alias,adminProvisioned:true,provisionedBy:adminUser.uid,
        status:'approved',profileComplete:true,createdAt:serverTimestamp(),reviewedAt:serverTimestamp()});
      tx.set(reservation,{uid});
      tx.set(login,{alias});
      tx.set(doc(db,'drivers',uid,'private','identity'),{address:home,submittedAt:serverTimestamp()});
      tx.set(doc(db,'drivers',uid,'private','supplemental'),{updatedAt:serverTimestamp()});
    },{maxAttempts:2});
    committed=true;
    return username;
  }catch(error){
    // Unknown or unavailable commits may have reached Firestore. In that case,
    // do not delete Auth: a driver's committed profile must not lose its login.
    const knownPreCommit=!commitStarted || !error?.code ||
      ['permission-denied','failed-precondition','aborted','unauthenticated'].includes(error?.code);
    if(newUser&&!committed&&knownPreCommit)try{await session.remove(newUser);}catch{/* Orphans have no Firestore access. */}
    if(commitStarted && !knownPreCommit)
      throw Error('Could not confirm creation. Check the driver list for this username before retrying.');
    if(error.code==='permission-denied')
      throw Error('Driver creation wasn’t permitted. Refresh your admin access and try again.');
    throw error;
  }finally{
    await session.close();
  }
}
async function rotateDriverPassword(db,admin,values,stillAdmin) {
  const username=loginName(values.username);
  if(!validProvisionedName(username))throw Error('Enter a valid managed driver username.');
  if(values.password.length<6||values.password.length>128)throw Error('Use 6–128 characters for the new password.');
  async function verifyAdmin(){
    if(!stillAdmin() || !(await getDocFromServer(doc(db,'admins',admin.uid))).exists() || !stillAdmin())
      throw Error('Admin access changed. Sign in as an administrator.');
  }
  await verifyAdmin();
  const mapping=(await getDocFromServer(doc(db,'provisionedLogins',username))).data();
  const uid=(await getDocFromServer(doc(db,'usernames',username))).data()?.uid;
  if(!uid || !isProvisionedAlias(mapping?.alias) || !stillAdmin())throw Error('Managed driver account not found.');
  const record=(await getDocFromServer(doc(db,'drivers',uid))).data();
  if(!record?.adminProvisioned || record.email!==mapping.alias || record.username!==username ||
     record.status==='deleted' || !stillAdmin() || admin.uid===uid)
    throw Error('Managed driver account not found.');
  const session=createProvisioningAuth();
  try {
    const driver=await session.signIn(mapping.alias,values.current);
    if(driver.uid!==uid || driver.email!==mapping.alias || !stillAdmin())throw Error('Driver identity could not be confirmed.');
    await verifyAdmin();
    await session.rotate(driver,values.password);
  }catch(error){
    if(error.code==='auth/wrong-password'||error.code==='auth/invalid-credential'||error.code==='auth/invalid-login-credentials')
      throw Error('The current driver password did not match.');
    throw error;
  }finally{await session.close();}
}
export function mountProvisionDriver(form,{db,auth,rotateForm}){
  const status=form.querySelector('[role=status]');
  const submit=form.querySelector('button[type=submit]');
  const rotateStatus=rotateForm.querySelector('[role=status]');
  const rotateSubmit=rotateForm.querySelector('button[type=submit]');
  let pending=false, disposed=false, supported=false;
  submit.disabled=rotateSubmit.disabled=true;
  getDocFromServer(doc(db,'usernames','_managed_v33')).then(()=>{
    if(!disposed){supported=true;submit.disabled=rotateSubmit.disabled=false;}
  }).catch(()=>{if(!disposed)status.textContent='Managed driver sign-in requires the updated Firestore rules.';});
  form.onsubmit=async(event)=>{
    event.preventDefault();
    const admin=auth.currentUser;
    if(disposed || pending || !supported || !admin?.emailVerified)return;
    const v=new FormData(form);
    const values=Object.fromEntries(v);
    values.reviewed=v.get('reviewed')==='yes';
    form.elements.namedItem('password').value='';
    pending=true;submit.disabled=rotateSubmit.disabled=true;
    status.textContent='Creating the approved driver account…';
    try{
      const username=await provisionDriver(db,admin,values,{currentAdmin:()=>!disposed&&auth.currentUser});
      if(!disposed && auth.currentUser===admin){
        form.reset();
        status.textContent='@'+username+' is ready. Share the username and password privately with the driver.';
      }
    }catch(error){
      if(!disposed && auth.currentUser===admin)
        status.textContent=error.message||'Could not create driver.';
    }finally{
      values.password='';
      pending=false;
      if(!disposed)submit.disabled=rotateSubmit.disabled=false;
    }
  };
  rotateForm.onsubmit=async(event)=>{
    event.preventDefault();
    const admin=auth.currentUser, active=()=>!disposed&&auth.currentUser===admin;
    if(disposed||pending||!supported||!admin?.emailVerified)return;
    const values=Object.fromEntries(new FormData(rotateForm));
    rotateForm.elements.namedItem('password').value=rotateForm.elements.namedItem('current').value='';
    pending=true;submit.disabled=rotateSubmit.disabled=true;
    rotateStatus.textContent='Checking the current password…';
    try{
      await rotateDriverPassword(db,admin,values,active);
      if(active()){rotateForm.reset();rotateStatus.textContent='Password changed. Share it privately with the driver.';}
    }catch(error){if(active())rotateStatus.textContent=error.message||'Could not change password.';}
    finally{
      values.password=values.current='';
      pending=false;
      if(!disposed)submit.disabled=rotateSubmit.disabled=false;
    }
  };
  return ()=>{
    disposed=true;
    form.onsubmit=rotateForm.onsubmit=null;
    form.reset();rotateForm.reset();
    submit.disabled=rotateSubmit.disabled=true;
    status.textContent=rotateStatus.textContent='';
  };
}
