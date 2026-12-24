import {queueDriverAdminEvent} from './driver-admin-audit.js?v=3.3.13';
import {createProvisioningAuth,doc,collection,serverTimestamp,runTransaction,getDocFromServer} from '../firebase.js?v=3.3.13';
import {isProvisionedAlias,loginName,makeProvisionedAlias,validProvisionedName} from '../provisioned-login.js?v=3.3.13';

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
      tx.set(driver,queueDriverAdminEvent(tx,{db,sdk:{doc,collection,serverTimestamp},
        driverUid:uid,adminUid:adminUser.uid,action:'managed_created',
      },{username,name,phone,email:alias,adminProvisioned:true,provisionedBy:adminUser.uid,
        status:'approved',profileComplete:true,createdAt:serverTimestamp(),reviewedAt:serverTimestamp()}));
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
export async function renameManagedDriver(db,admin,values,stillAdmin){
  const previous=loginName(values.username),next=loginName(values.next);
  if(!validProvisionedName(previous)||!validProvisionedName(next))
    throw Error('Use 3–24 letters, digits or underscores; start with a letter.');
  if(previous===next)throw Error('Enter a different username.');
  const assertAdmin=()=>{
    if(!admin?.emailVerified||!stillAdmin())throw Error('Admin access changed. Sign in as an administrator.');
  };
  const oldName=doc(db,'usernames',previous),newName=doc(db,'usernames',next);
  const oldLogin=doc(db,'provisionedLogins',previous),newLogin=doc(db,'provisionedLogins',next);
  try{
    await runTransaction(db,async tx=>{
      assertAdmin();
      const [oldReservation,reserved,mapping,otherLogin]=await Promise.all(
        [oldName,newName,oldLogin,newLogin].map(ref=>tx.get(ref)));
      const uid=oldReservation.data()?.uid,alias=mapping.data()?.alias;
      if(!uid||uid!==values.uid||uid===admin.uid||!isProvisionedAlias(alias))throw Error('Managed driver account not found.');
      if(reserved.exists()||otherLogin.exists())throw Error('That username is taken or reserved. Choose another.');
      const driver=doc(db,'drivers',uid);
      const d=(await tx.get(driver)).data();
      if(!d?.adminProvisioned||d.email!==alias||d.username!==previous||d.status==='deleted')
        throw Error('Managed driver account not found.');
      assertAdmin();
      tx.set(newName,{uid});
      tx.set(newLogin,{alias});
      tx.delete(oldName);
      tx.delete(oldLogin);
      tx.update(driver,queueDriverAdminEvent(tx,{
        db,sdk:{doc,collection,serverTimestamp},driverUid:uid,adminUid:admin.uid,action:'managed_renamed',
      },{username:next}));
    },{maxAttempts:3});
  }catch(error){
    if(error.code==='permission-denied')throw Error('Could not rename this managed account. Reload and verify your admin access.');
    throw error;
  }
  return next;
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
  const login=doc(db,'provisionedLogins',username);
  const mapping=(await getDocFromServer(login)).data();
  const uid=(await getDocFromServer(doc(db,'usernames',username))).data()?.uid;
  if(!uid || uid!==values.uid || !isProvisionedAlias(mapping?.alias) || !stillAdmin())throw Error('Managed driver account not found.');
  const record=(await getDocFromServer(doc(db,'drivers',uid))).data();
  if(!record?.adminProvisioned || record.email!==mapping.alias || record.username!==username ||
     record.status==='deleted' || !stillAdmin() || admin.uid===uid)
    throw Error('Managed driver account not found.');
  const session=createProvisioningAuth();
  try {
    const driver=await session.signIn(mapping.alias,values.current);
    if(driver.uid!==uid || driver.email!==mapping.alias || !stillAdmin())throw Error('Driver identity could not be confirmed.');
    await verifyAdmin();
    const [latest,rechecked,reservation]=await Promise.all(
      [doc(db,'drivers',uid),login,doc(db,'usernames',username)].map(ref=>getDocFromServer(ref).then(snap=>snap.data())));
    if(!latest?.adminProvisioned||latest.email!==mapping.alias||latest.username!==username||
       latest.status==='deleted'||rechecked?.alias!==mapping.alias||reservation?.uid!==uid||!stillAdmin())
      throw Error('Managed driver account changed. Reload and try again.');
    await session.rotate(driver,values.password);
  }catch(error){
    if(error.code==='auth/wrong-password'||error.code==='auth/invalid-credential'||error.code==='auth/invalid-login-credentials')
      throw Error('The current driver password did not match.');
    throw error;
  }finally{await session.close();}
}
export function mountProvisionDriver(form,{db,auth,rotateForm,renameForm,list,count,editor,selectedTitle,selectionStatus}){
  const element=list.ownerDocument;
  const make=(tag,text,cls)=>{const node=element.createElement(tag);if(text)node.textContent=text;if(cls)node.className=cls;return node;};
  let accounts=new Map(),selected='',lastOptions='';
  function clearEditor(){
    renameForm.reset();rotateForm.reset();
    renameStatus.textContent=rotateStatus.textContent='';
    editor.querySelectorAll('details').forEach(item=>{item.open=false;});
  }
  function clearSelection(){
    selected='';clearEditor();selectionStatus.textContent=accounts.size?'':'No managed driver accounts.';
    refresh();
  }
  function renderAccounts(profiles){
    accounts=new Map([...profiles].filter(([uid,d])=>
      uid!==auth.currentUser?.uid&&d.adminProvisioned===true&&d.status!=='deleted'&&
      validProvisionedName(d.username)&&isProvisionedAlias(d.email)));
    const options=[...accounts].map(([uid,d])=>{
      const state={approved:'Approved',pending:'Pending review',blocked:'Blocked'}[d.status]||'Inactive';
      return [uid,d.name||'Driver',d.username,state];
    }).sort((a,b)=>a[1].localeCompare(b[1])||a[2].localeCompare(b[2]));
    const signature=JSON.stringify(options);
    if(signature!==lastOptions){
      const oldFocus=element.activeElement?.dataset?.uid;
      lastOptions=signature;
      list.replaceChildren(...options.map(([uid,name,username,state])=>{
        const button=make('button',null,'managed-driver-list-row');
        button.type='button';button.dataset.uid=uid;
        const initials=make('span',name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase()||'CD','managed-driver-initials');
        initials.setAttribute('aria-hidden','true');
        const who=make('span',null,'managed-driver-copy');
        who.append(make('strong',name),make('small','@'+username+' · '+state));
        button.append(initials,who);
        button.onclick=()=>{
          if(pending||disposed||!accounts.has(uid))return;
          if(selected!==uid){selected=uid;clearEditor();}
          selectionStatus.textContent='';refresh();
        };
        return button;
      }));
      if(oldFocus)[...list.children].find(x=>x.dataset.uid===oldFocus)?.focus({preventScroll:true});
    }
    const old=selected;
    if(!accounts.has(selected))selected='';
    if(old&&!selected)clearEditor();
    count.textContent=String(options.length);
    selectionStatus.textContent=old&&!selected?'That driver is no longer managed.':options.length?'':'No managed driver accounts.';
    refresh();
  }
  function selectedAccount(){
    const d=accounts.get(selected);
    return d?{uid:selected,username:d.username}:null;
  }
  const status=form.querySelector('[role=status]');
  const submit=form.querySelector('button[type=submit]');
  const rotateStatus=rotateForm.querySelector('[role=status]');
  const rotateSubmit=rotateForm.querySelector('button[type=submit]');
  const renameStatus=renameForm.querySelector('[role=status]');
  const renameSubmit=renameForm.querySelector('button[type=submit]');
  let pending=false, disposed=false, supported=false, renameSupported=false;
  const refresh=()=>{
    const target=selectedAccount();
    submit.disabled=disposed||pending||!supported;
    for(const button of list.children){
      button.disabled=disposed||pending;
      button.setAttribute('aria-pressed',String(button.dataset.uid===selected));
    }
    editor.hidden=disposed||!target;
    selectedTitle.textContent=target?'Manage @'+target.username:'';
    rotateSubmit.disabled=disposed||pending||!supported||!target;
    renameSubmit.disabled=disposed||pending||!renameSupported||!target;
  };
  refresh();
  getDocFromServer(doc(db,'usernames','_managed_v33')).then(()=>{
    if(!disposed){supported=true;refresh();}
  }).catch(()=>{if(!disposed)status.textContent='Managed driver sign-in requires the updated Firestore rules.';});
  getDocFromServer(doc(db,'usernames','_managed_rename_v34')).then(()=>{
    if(!disposed){renameSupported=true;refresh();}
  }).catch(()=>{if(!disposed)renameStatus.textContent='Username changes require the updated Firestore rules.';});
  form.onsubmit=async(event)=>{
    event.preventDefault();
    const admin=auth.currentUser;
    if(disposed || pending || !supported || !admin?.emailVerified)return;
    const v=new FormData(form);
    const values=Object.fromEntries(v);
    values.reviewed=v.get('reviewed')==='yes';
    form.elements.namedItem('password').value='';
    pending=true;refresh();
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
      if(!disposed)refresh();
    }
  };
  rotateForm.onsubmit=async(event)=>{
    event.preventDefault();
    const admin=auth.currentUser, active=()=>!disposed&&auth.currentUser===admin;
    const target=selectedAccount();
    if(disposed||pending||!supported||!admin?.emailVerified||!target)return;
    const values={...Object.fromEntries(new FormData(rotateForm)),...target};
    rotateForm.elements.namedItem('password').value=rotateForm.elements.namedItem('current').value='';
    pending=true;refresh();
    rotateStatus.textContent='Checking the current password…';
    try{
      await rotateDriverPassword(db,admin,values,active);
      if(active()&&selected===target.uid){rotateForm.reset();rotateStatus.textContent='Password changed. Share it privately with the driver.';}
    }catch(error){if(active())rotateStatus.textContent=error.message||'Could not change password.';}
    finally{
      values.password=values.current='';
      pending=false;
      if(!disposed)refresh();
    }
  };
  renameForm.onsubmit=async event=>{
    event.preventDefault();
    const admin=auth.currentUser,active=()=>!disposed&&auth.currentUser===admin;
    const target=selectedAccount();
    if(disposed||pending||!renameSupported||!admin?.emailVerified||!target)return;
    const values={...Object.fromEntries(new FormData(renameForm)),...target};
    pending=true;refresh();
    renameStatus.textContent='Updating username…';
    try{
      const username=await renameManagedDriver(db,admin,values,active);
      if(active()&&selected===target.uid){
        renameForm.reset();
        renameStatus.textContent='Username changed to @'+username+'. The password is unchanged.';
      }
    }catch(error){if(active())renameStatus.textContent=error.message||'Could not rename driver.';}
    finally{pending=false;if(!disposed)refresh();}
  };
  function close(){
    disposed=true;
    selected='';accounts.clear();
    list.replaceChildren();count.textContent='0';
    selectionStatus.textContent='';
    clearEditor();
    form.onsubmit=rotateForm.onsubmit=renameForm.onsubmit=null;
    form.reset();rotateForm.reset();renameForm.reset();
    refresh();
    status.textContent=rotateStatus.textContent=renameStatus.textContent='';
  }
  return {renderAccounts,clearSelection,close};
}
