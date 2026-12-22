export const PROVISIONED_DOMAIN='drivers.calldrivers.invalid';
export const loginName=(value)=>typeof value==='string'?value.trim().replace(/^@/,'').toLowerCase():'';
export const validProvisionedName=(name)=>/^[a-z][a-z0-9_]{2,23}$/.test(name);
export const isProvisionedAlias=(email)=>/^d-[0-9a-f]{32}@drivers\.calldrivers\.invalid$/.test(email||'');
export const isReservedProvisionedEmail=(email)=>/@drivers\.calldrivers\.invalid$/i.test(email||'');
export function makeProvisionedAlias(random=crypto){
  const bytes=random.getRandomValues(new Uint8Array(16));
  return 'd-'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')+'@'+PROVISIONED_DOMAIN;
}
export function driverMayOpen(user){return !!user&&(user.emailVerified===true||isProvisionedAlias(user.email));}
export async function resolveDriverLogin(value,{db,doc,getDocFromServer,existing}){
  const typed=value.trim();
  if(typed.includes('@')&&!typed.startsWith('@')){
    if(isReservedProvisionedEmail(typed))throw Error('Enter your current driver username to sign in.');
    return typed;
  }
  const username=loginName(typed);
  if(!validProvisionedName(username))throw Error('Enter your driver username or registered email.');
  try{
    const map=await getDocFromServer(doc(db,'provisionedLogins',username));
    const alias=map.data()?.alias;
    if(isProvisionedAlias(alias))return alias;
  }catch{/* Older rules do not expose a provisioned login lookup. */}
  const email=await existing(username);
  if(isReservedProvisionedEmail(email)){
    try {
      if(globalThis.localStorage?.getItem('cd-login:'+username)===email)
        globalThis.localStorage.removeItem('cd-login:'+username);
    } catch { /* Storage unavailable; never authenticate a cached synthetic alias. */ }
    throw Error('Enter your current driver username to sign in.');
  }
  return email;
}

export async function finishVerifiedDriverEmail({db,doc,runTransaction,deleteField},user,stillCurrent){
  if(user?.emailVerified!==true || !user.email || isReservedProvisionedEmail(user.email) || !stillCurrent())return false;
  const email=user.email;
  const ref=doc(db,'drivers',user.uid);
  return runTransaction(db,async tx=>{
    if(!stillCurrent()||user.email!==email||!user.emailVerified)throw Error('Sign in with your verified email again.');
    const driver=(await tx.get(ref)).data();
    if(driver?.adminProvisioned!==true)return false;
    if(!validProvisionedName(driver.username)||!isProvisionedAlias(driver.email))
      throw Error('Managed login mapping is invalid. Contact Call Drivers.');
    if(!stillCurrent()||user.email!==email||!user.emailVerified)throw Error('Sign in with your verified email again.');
    tx.delete(doc(db,'provisionedLogins',driver.username));
    tx.update(ref,{email,adminProvisioned:deleteField(),provisionedBy:deleteField()});
    return true;
  });
}
