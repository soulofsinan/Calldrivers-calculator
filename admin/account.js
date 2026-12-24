import {doc,getDocFromServer,writeBatch,sendPasswordResetEmail,serverTimestamp,collection,onSnapshot,setDoc,updateDoc,deleteDoc,deleteField,Bytes} from '../firebase.js?v=3.3.14';
import {$,attempt,element} from '../session.js?v=3.3.14';
import {mountPhotoUpload} from '../photo-upload.js?v=3.3.14';
const key='cd-admin-username:';
const usernamePattern=/^[a-z][a-z0-9_]{2,23}$/;
export function adminEmail(value) {
  if(value.includes('@')&&!value.startsWith('@'))return value;
  let email;try{email=localStorage.getItem(key+value.trim().replace(/^@/,'').toLowerCase());}catch{}
  if(!email)throw Error('Sign in with your email first on this device.');
  return email;
}
async function profilePhoto(file){
  if(!file||file.size>8000000||!file.type.startsWith('image/'))throw Error('Choose an image under 8 MB.');
  const image=new Image(),url=URL.createObjectURL(file);
  try{
    image.src=url;await image.decode();
    const canvas=document.createElement('canvas');canvas.width=canvas.height=200;
    const side=Math.min(image.naturalWidth,image.naturalHeight);
    if(side<50)throw Error('Choose a larger photo.');
    canvas.getContext('2d').drawImage(image,(image.naturalWidth-side)/2,(image.naturalHeight-side)/2,side,side,0,0,200,200);
    const jpg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.78));
    if(!jpg||jpg.size<1024||jpg.size>65536)throw Error('Choose a photo with more detail or a smaller file.');
    return Bytes.fromUint8Array(new Uint8Array(await jpg.arrayBuffer()));
  }finally{URL.revokeObjectURL(url);}
}
export function adminAccount(db,auth){
  const form=$('adminUsernameForm'), input=$('adminUsername'), reset=$('adminPasswordReset'), status=$('adminProfileStatus');
  const photoFile=$('adminPhotoFile'),preview=$('adminPhotoPreview');
  const heroPhoto=$('adminHeroAvatar'),heroInitials=$('adminHeroInitials'),heroName=$('adminHeroName');
  const user=auth.currentUser,ref=doc(db,'adminProfiles',user.uid);
  let old='',ready=false,disposed=false,data={},photoBusy=false;
  const valid=()=>!disposed&&auth.currentUser===user;
  const remember=(before,after)=>{try{if(before&&before!==after)localStorage.removeItem(key+before);if(after)localStorage.setItem(key+after,user.email);}catch{}};
  const savePhoto=$('adminPhotoSave'),removePhoto=$('adminPhotoRemove'),photoStatus=$('adminPhotoStatus');
  const upload=mountPhotoUpload(photoFile,{
    title:'Profile photo',hint:'',
    shape:'avatar',preview,limit:8000000,onSelect(){syncPhoto();},
  });
  function syncPhoto(){
    photoFile.disabled=!old || photoBusy;
    savePhoto.hidden=!upload.file;
    savePhoto.disabled=removePhoto.disabled=photoFile.disabled;
    removePhoto.hidden=!data.photo || !!upload.file;
    upload.refresh();
  }
  let heroUrl='',heroBytes;
  const clearHeroPhoto=()=>{
    heroPhoto.removeAttribute('src');heroPhoto.hidden=true;heroInitials.hidden=false;
    if(heroUrl)URL.revokeObjectURL(heroUrl);
    heroUrl='';heroBytes=undefined;
  };
  const showHeroName=()=>{
    heroName.textContent=old?'@'+old:'Profile';
    $('adminUsernameCurrent').textContent=old?'@'+old:'Not set';
    heroInitials.textContent=old?old.slice(0,2).toUpperCase():'CD';
  };
  const showPhoto=()=>{
    const bytes=data.photo,blob=bytes?new Blob([bytes.toUint8Array()],{type:'image/jpeg'}):null;
    if(bytes!==heroBytes){
      clearHeroPhoto();
      if(blob){heroBytes=bytes;heroUrl=URL.createObjectURL(blob);heroPhoto.src=heroUrl;heroPhoto.hidden=false;heroInitials.hidden=true;}
    }
    upload.showSaved(blob);
    syncPhoto();
  };
  const settings=$('adminAccountSettings'),edit=$('adminHeroEdit');
  edit.onclick=()=>{
    settings.open=true;
    settings.scrollIntoView({block:'nearest'});
    settings.querySelector('summary')?.focus({preventScroll:true});
  };
  settings.hidden=false;input.disabled=true;syncPhoto();
  getDocFromServer(ref).then(snap=>{if(!valid())return;data=snap.data()||{};old=data.username||'';showHeroName();showPhoto();input.value=old;remember('',old);ready=true;input.disabled=false;}).catch(()=>{if(valid())status.textContent='Username settings unavailable. Reload after the Firestore rules update.';});
  form.onsubmit=e=>{e.preventDefault();if(!valid()||!ready)return;attempt(e.submitter,async()=>{
    const next=input.value.trim().toLowerCase();if(!usernamePattern.test(next))throw Error('Use 3–24 letters, numbers or underscores; start with a letter.');if(next===old)return;
    const batch=writeBatch(db);batch.set(doc(db,'adminUsernames',next),{uid:user.uid});batch.set(ref,{username:next},{merge:true});if(old)batch.delete(doc(db,'adminUsernames',old));
    try{await batch.commit();}catch(e){throw Error(e.code==='permission-denied'?'Username unavailable or account changed. Reload and try another.':(e.code||e.message));}
    if(valid()){remember(old,next);old=next;input.value=next;showHeroName();syncPhoto();status.textContent='Username saved. Use your email on a new device.';}
  });};
  async function commitPhoto(remove){
    const file=upload.file;
    if(!valid() || !old || photoBusy || (remove?!data.photo:!file))return;
    if(remove && !confirm('Remove your saved admin profile photo?'))return;
    photoBusy=true;syncPhoto();
    photoStatus.textContent=remove?'Removing saved photo…':'Preparing photo…';
    try{
      const photo=remove?null:await profilePhoto(file);
      if(!valid())return;
      await updateDoc(ref,{photo:photo||deleteField(),updatedAt:serverTimestamp()});
      if(valid()){
        data={...data,photo};
        upload.clearSelection();
        showPhoto();
        photoStatus.textContent=remove?'Saved photo removed.':'Profile photo saved.';
      }
    }catch(error){
      if(valid())photoStatus.textContent=error.code?'Could not save the profile photo. Reconnect and try again.':error.message;
    }finally{
      if(valid()){photoBusy=false;syncPhoto();}
    }
  }
  savePhoto.onclick=()=>void commitPhoto(false);
  removePhoto.onclick=()=>void commitPhoto(true);
  reset.onclick=()=>{if(!valid()||!confirm('Send a password change link to your admin email?'))return;attempt(reset,async()=>{await sendPasswordResetEmail(auth,user.email);if(valid())status.textContent='Password change link sent. Open your admin inbox.';});};
  return ()=>{disposed=true;edit.onclick=null;upload.destroy();clearHeroPhoto();old='';showHeroName();savePhoto.onclick=removePhoto.onclick=form.onsubmit=reset.onclick=null;
    savePhoto.hidden=removePhoto.hidden=true;input.value=status.textContent=photoStatus.textContent='';$('adminAccountSettings').hidden=true;};
}
export async function acceptAdminInvite(db,user){
  if(!user?.emailVerified||!user.email)return;
  const admin=doc(db,'admins',user.uid), role=await getDocFromServer(admin);if(role.exists())return;
  const email=user.email.toLowerCase(), invitation=doc(db,'adminInvites',email), invite=await getDocFromServer(invitation);if(!invite.exists())return;
  const username=invite.data().username,batch=writeBatch(db);
  batch.set(admin,{managed:true,email,createdAt:serverTimestamp()});batch.set(doc(db,'adminProfiles',user.uid),{username});batch.set(doc(db,'adminUsernames',username),{uid:user.uid});batch.delete(invitation);
  await batch.commit();
}
export function adminTeam(db,auth){
  const form=$('adminInviteForm'), status=$('inviteStatus'), list=$('adminMembers'), user=auth.currentUser;
  let generation=0,disposed=false,inviteRows=[],memberRows=[];
  const draw=()=>list.replaceChildren(...memberRows,...inviteRows);
  form.onsubmit=e=>{e.preventDefault();attempt(e.submitter,async()=>{
    const email=$('inviteEmail').value.trim().toLowerCase(),username=$('inviteUsername').value.trim().toLowerCase();
    if(email===user.email.toLowerCase())throw Error('You already have admin access.');
    if(!usernamePattern.test(username))throw Error('Choose a username beginning with a letter.');
    try{await setDoc(doc(db,'adminInvites',email),{email,username,invitedBy:user.uid,createdAt:serverTimestamp()});}finally{$('inviteEmail').value='';}
    if(!disposed){form.reset();status.textContent='Invitation saved. The invitee can open Admin and choose Accept admin invitation. Valid for seven days.';}
  });};
  const stop=onSnapshot(collection(db,'admins'),{includeMetadataChanges:true},async snap=>{
    if(snap.metadata.fromCache)return;const token=++generation;
    const rows=await Promise.all(snap.docs.map(async d=>{
      let profile;try{profile=(await getDocFromServer(doc(db,'adminProfiles',d.id))).data();}catch{}
      const row=element('div','','admin-member');
      row.append(element('strong',profile?.username?'@'+profile.username:d.data().managed===true?'Invited admin':'Original administrator'));
      if(d.id===user.uid)row.append(element('span','You'));
      else if(d.data().managed===true){const button=element('button','Remove admin');button.onclick=()=>{if(!confirm('Remove this admin’s access?'))return;attempt(button,async()=>{
        const profileRef=doc(db,'adminProfiles',d.id),p=(await getDocFromServer(profileRef)).data(),batch=writeBatch(db);
        batch.delete(doc(db,'admins',d.id));if(p)batch.delete(profileRef);if(p?.username)batch.delete(doc(db,'adminUsernames',p.username));await batch.commit();
      });};row.append(button);}else row.append(element('span','Protected'));
      return row;
    }));
    if(!disposed&&generation===token){memberRows=rows;draw();}
  },()=>{if(!disposed)status.textContent='Admin list unavailable.';});
  const stopInvites=onSnapshot(collection(db,'adminInvites'),{includeMetadataChanges:true},snap=>{
    if(disposed||snap.metadata.fromCache)return;
    inviteRows=snap.docs.map(d=>{const row=element('div','','admin-member'),button=element('button','Cancel invitation');row.append(element('span','Invitation for @'+d.data().username),button);button.onclick=()=>{if(confirm('Cancel this invitation?'))attempt(button,()=>deleteDoc(d.ref));};return row;});draw();
  },()=>{});
  return ()=>{disposed=true;generation++;stop();stopInvites();form.onsubmit=null;status.textContent='';list.replaceChildren();};
}
