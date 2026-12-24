import {isProvisionedAlias,isReservedProvisionedEmail} from './provisioned-login.js?v=3.3.13';
import {mountPhotoUpload} from './photo-upload.js?v=3.3.13';
export const USERNAME_PATTERN = '^[a-z][a-z0-9_]{2,23}$';
const usernameRe = new RegExp(USERNAME_PATTERN);
export const normalizedUsername = (value) => value.trim().toLowerCase();
export const normalizeAddress = (value) => value.trim().replace(/\s+/gu, ' ');
export function validAddress(value) {
  return value.length >= 5 && value.length <= 400 && /\S/u.test(value);
}
const aliasKey = (name) => 'cd-login:' + name.toLowerCase();
export function forgetAlias(name, email, storage = localStorage) {
  try {
    if (storage.getItem(aliasKey(name)) === email) storage.removeItem(aliasKey(name));
  } catch {}
}
export function rememberAlias(name, email, storage = localStorage) {
  if(isReservedProvisionedEmail(email)){
    forgetAlias(name,email,storage);
    return false;
  }
  try {
    storage.setItem(aliasKey(name), email);
    return true;
  } catch {
    return false;
  }
}

const names = { portrait: 'Driver portrait (optional)', front: 'Licence front (optional)', back: 'Licence back (optional)',
  aadhaarMasked: 'Masked Aadhaar (optional)' };

export function buildReview({ identity, supplemental, home, photos = {}, remove = {} }) {
  home = normalizeAddress(home);
  if (!validAddress(home)) throw Error('Enter your full address (5–400 characters).');
  const nextIdentity = { address:home };
  const nextSupplemental = {};
  // Legacy secondary addresses remain private and unchanged; no new secondary address is collected.
  if(typeof supplemental?.currentAddress==='string' && validAddress(supplemental.currentAddress))
    nextSupplemental.currentAddress=supplemental.currentAddress;
  for (const id of ['portrait','front','back']) {
    const photo=photos[id]||(!remove[id]&&identity?.[id]);
    if(photo) nextIdentity[id]=photo;
  }
  // Preserve legacy uploads without exposing a new licence sheet upload control.
  if(supplemental?.licenceSheet)nextSupplemental.licenceSheet=supplemental.licenceSheet;
  for(const id of ['aadhaarMasked']){
    const photo=photos[id]||(!remove[id]&&supplemental?.[id]);
    if(photo)nextSupplemental[id]=photo;
  }
  const changed=home!==identity?.address||Object.keys(names).some(k=>!!photos[k])||
    Object.keys(names).some(k=>remove[k]&&(identity?.[k]||supplemental?.[k]));
  return {nextIdentity,nextSupplemental,changed};
}

export const EDIT_WINDOW_MS = 10 * 24 * 60 * 60 * 1000;
const canEditStatus = (status) => ['guest','pending','active','approved'].includes(status);

export function editAllowance(data, now = Date.now()) {
  const start = data?.editWindowAt?.toMillis?.();
  const resetsAt = Number.isFinite(start) ? start + EDIT_WINDOW_MS : null;
  const inWindow = resetsAt !== null && now < resetsAt;
  const count = inWindow && Number.isInteger(data?.editCount) ? data.editCount : 0;
  return { remaining: Math.max(0, 3 - count), count, inWindow, resetsAt };
}

export function nextProfileEdit(data, serverTimestamp, now = Date.now()) {
  if (!canEditStatus(data?.status)) throw Error('This profile is unavailable.');
  if (data.profileLocked === true) throw Error('Call Drivers has locked profile edits.');
  const quota = editAllowance(data, now);
  if (quota.remaining < 1) throw Error('You have used all three profile edits. Try again after the cooldown.');
  return { editCount: quota.count + 1, editWindowAt: quota.inWindow ? data.editWindowAt : serverTimestamp() };
}

export function persistAvatar(db, sdk, profileRef, ref, bytes, stillActive) {
  return sdk.runTransaction(db, async (tx) => {
    const snap = await tx.get(profileRef);
    if (!stillActive()) throw Error('Profile changed. Try again.');
    tx.update(profileRef, nextProfileEdit(snap.data(), sdk.serverTimestamp));
    if (bytes) tx.set(ref, { photo: bytes, updatedAt: sdk.serverTimestamp() });
    else tx.delete(ref);
  });
}

function node(parent, tag, text, className) {
  const el = parent.ownerDocument.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}

export function mountDriverManagement(panel, { auth, db, sdk, photo, contact }) {
  const { doc, getDocFromServer, runTransaction, serverTimestamp, deleteField,
    sendPasswordResetEmail } = sdk;
  let user = null, driver = null, generation = 0, load = 0, photoUrl = '', baseline = null;
  let avatarRevision = 0, avatarBusy = false, usernameBusy = false, reviewBusy = false, passwordBusy = false, contactBusy = false, quotaTimer;
  const elem = (...args) => node(panel, ...args);
  const identityHeader = elem('div', null, 'profile-v25-header');
  const cover = elem('div', null, 'driver-profile-cover');
  cover.setAttribute('aria-hidden', 'true');
  const heroEdit = elem('button', 'Edit', 'driver-profile-hero-edit');
  heroEdit.type = 'button';
  heroEdit.setAttribute('aria-label','Edit driver profile');
  const shapes = {
    edit:'<path d="M5 17.5 6 13l9-9 4 4-9 9zM13 6l4 4M4 20h16"/>',
    contact:'<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M6.7 15c0-2 4.6-2 4.6 0M14 10h3m-3 4h3"/>',
    docs:'<path d="M7 3.5h7l4 4V20H7zM14 4v4h4M10 12h5m-5 4h5"/>',
    ride:'<path d="M4 15v-2l2-2 1.7-4h8.6l1.7 4 2 2v4H4zM7 17v2m10-2v2M6 12h12m-10 3h1m6 0h1"/>',
    money:'<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8 8h8M8 12h2m4 0h2m-8 4h2m4 0h2"/>',
    chat:'<path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-6l-5 3v-3H6a2 2 0 0 1-2-2zM8 9h8m-8 4h5"/>',
    notifications:'<path d="M18 9a6 6 0 0 0-12 0c0 5-2 5-2 7h16c0-2-2-2-2-7m-8 10c.5 1.1 3.5 1.1 4 0"/>',
    appearance:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',
    email:'<rect x="4" y="6" width="16" height="12" rx="2"/><path d="m5 7 7 6 7-6"/>',
  };
  function labelRow(target, title, key) {
    const glyph=elem('span',null,'driver-profile-icon');
    glyph.setAttribute('aria-hidden','true');
    glyph.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+shapes[key]+'</svg>';
    target.replaceChildren(glyph,elem('span',title));
    target.classList.add('driver-profile-row');
    return target;
  }
  function shortcut(title,key,action) {
    const button=labelRow(elem('button'),title,key);
    button.type='button';
    button.onclick=action;
    return button;
  }
  const identityCopy = elem('div', null, 'profile-v25-identity');
  const heading = elem('h2', '', 'profile-v25-name');
  const handle = elem('p', '', 'profile-v25-handle');
  const badge = elem('span', '', 'profile-v25-badge');
  const editArea = elem('details', null, 'profile-v25-edit');
  const editSummary = labelRow(elem('summary'), 'Edit profile','edit');
  const quota = elem('p', '', 'profile-v25-quota driver-detail-state');
  function detailSection(title, help, className='') {
    const section = elem('section',null,'driver-detail-section '+className);
    section.append(elem('h3',title,'driver-detail-title'));
    if(help) section.append(elem('p',help,'driver-detail-hint'));
    return section;
  }
  const docCards={},docViewButtons={};
  const avatarRow = elem('div', null, 'profile-avatar-row');
  const avatarCircle = elem('div', null, 'profile-avatar-circle');
  const avatarImg = elem('img');
  avatarImg.alt = 'Driver avatar';
  avatarImg.hidden = true;
  const avatarInitial = elem('span', 'CD');
  const avatarInput = elem('input');
  avatarInput.type = 'file';
  avatarCircle.append(avatarInitial, avatarImg);
  const removeAvatar = elem('button','Remove saved photo');
  removeAvatar.type = 'button';
  removeAvatar.hidden = true;
  const saveAvatar = elem('button','Save profile photo');
  saveAvatar.type = 'button';
  saveAvatar.hidden = true;
  const avatarActions=elem('div',null,'cd-photo-actions');
  const viewAvatar=elem('button','View saved photo','driver-detail-link');viewAvatar.type='button';viewAvatar.hidden=true;
  viewAvatar.onclick=()=>{if(photoUrl && user && active(generation,user)) openPreview('Saved profile photo',photoUrl);};
  avatarActions.append(saveAvatar,viewAvatar,removeAvatar);
  avatarRow.append(avatarInput,avatarActions);
  const avatarCard=mountPhotoUpload(avatarInput,{
    title:'Profile photo',hint:'A clear, centered photo works best.',shape:'avatar',
    onSelect(file){saveAvatar.hidden=!file;removeAvatar.hidden=!!file || !photoUrl;},
  });
  identityCopy.append(heading, handle, badge);
  identityHeader.append(cover, avatarCircle, heroEdit, identityCopy);
  heroEdit.onclick=()=>{
    editArea.open=true;
    editSummary.focus();
    editSummary.scrollIntoView({block:'nearest'});
  };
  const avatarStatus = elem('p', '', 'profile-v24-status');
  const usernameForm = elem('form',null,'driver-detail-form');
  const usernameLabel = elem('label','Username','driver-detail-field');
  const username = elem('input');
  username.id = 'profileUsername';
  username.type = 'text'; username.autocapitalize = 'none'; username.autocomplete = 'off';
  username.spellcheck = false; username.minLength = 3; username.maxLength = 24; username.required = true;
  const usernameField=elem('span',null,'driver-profile-username-field');
  const prefix=elem('span','@'); prefix.setAttribute('aria-hidden','true');
  usernameField.append(prefix,username);
  usernameLabel.append(usernameField);
  const usernameButton = elem('button','Save username','driver-detail-save');
  const usernameStatus = elem('p', '', 'profile-v24-status');
  usernameForm.append(usernameLabel, usernameButton, usernameStatus);
  const password = elem('button','Email me a password reset link');
  password.type = 'button';
  const passwordStatus = elem('p','', 'profile-v24-status');
  const managedSignIn=elem('p','Call Drivers manages this username. Contact your administrator to change the password.','profile-v24-hint');
  managedSignIn.hidden=true;
  const emailLink=elem('details',null,'profile-v24-review');
  emailLink.hidden=true;
  const emailHead=labelRow(elem('summary'),'Add and verify my own email','email');
  const emailInfo=elem('p','After you verify your email, sign in with that email and the same password. Your profile, trips and history stay on this account.');
  const emailForm=elem('form',null,'driver-detail-form driver-detail-email');
  const emailLabel=elem('label','Your email','driver-detail-field');
  const ownEmail=elem('input');
  ownEmail.type='email';ownEmail.required=true;ownEmail.maxLength=254;ownEmail.autocomplete='email';
  emailLabel.append(ownEmail);
  const passLabel=elem('label','Current driver password','driver-detail-field');
  const ownPass=elem('input');
  ownPass.type='password';ownPass.required=true;ownPass.autocomplete='current-password';
  passLabel.append(ownPass);
  const requestLink=elem('button','Send verification link','driver-detail-save');
  requestLink.type='submit';
  const checkLink=elem('button','I verified my email');
  checkLink.type='button';
  checkLink.hidden=true;
  const emailStatus=elem('p','','profile-v24-status');
  emailStatus.setAttribute('role','status');
  const emailActions=elem('div',null,'driver-detail-actions');
  emailActions.append(requestLink,checkLink);
  emailForm.append(emailLabel,passLabel,emailActions,emailStatus);
  const emailBody=detailSection('Verify your email',null,'driver-detail-email-body');
  emailInfo.className='driver-detail-hint';
  emailBody.append(emailInfo,emailForm);
  emailLink.append(emailHead,emailBody);
  let linking=false;


  const details = elem('details', null, 'profile-v24-review');
  const summary = labelRow(elem('summary'),'Address and optional documents','docs');
  const help = elem('p','Submitting changes sends your profile back to admin for review. Calculator, chat and duty access pause until you’re approved again.');
  const privacy = elem('p','Optional masked Aadhaar image only. Hide the first eight digits and any QR code before upload. Do not enter an Aadhaar number. Only you and authorized Call Drivers admins can view it. You can remove it here.');
  const form = elem('form',null,'driver-detail-form driver-detail-docs');
  const home = elem('textarea');
  home.id='profileAddress';
  home.placeholder='Enter your full address';
  const homeLabel = elem('label','Address','driver-detail-field driver-address-field');
  homeLabel.htmlFor=home.id;
  const addressSection=elem('section',null,'driver-detail-section driver-detail-address');
  const documentsSection=detailSection('Optional documents','Choose any image to preview a replacement. Edits are not shared until you submit them.','driver-detail-documents');
  home.autocomplete='street-address';
  form.append(addressSection,documentsSection);
  for (const [label, field] of [[homeLabel,home]]) {
    field.required = true; field.minLength = 5; field.maxLength = 400; field.rows = 3;
    label.append(field);
    addressSection.append(label);
  }
  const photoInputs = {}, removeFlags = {}, removeLabels = {};
  const preview=elem('dialog',null,'driver-detail-preview');
  const previewHeader=elem('header',null,'driver-detail-preview-header');
  const previewTitle=elem('h3','Saved photo');
  previewTitle.id='driver-detail-preview-title';
  preview.setAttribute('aria-labelledby',previewTitle.id);
  const previewClose=elem('button','Done');previewClose.type='button';previewClose.onclick=()=>preview.close();
  const previewImage=elem('img');previewImage.alt='';
  previewHeader.append(previewTitle,previewClose);
  preview.append(previewHeader,previewImage);
  let previewUrl='';
  function clearPreview() {
    if(previewUrl)URL.revokeObjectURL(previewUrl);
    previewUrl='';
    previewImage.removeAttribute('src');
  }
  function closePreview() {
    if(preview.open)preview.close();
    clearPreview();
  }
  preview.addEventListener('close',()=>{if(!preview.open)clearPreview()});
  function openPreview(title,source,isBlob=false) {
    if(preview.open) return;
    clearPreview();
    if(isBlob)previewUrl=URL.createObjectURL(source);
    previewTitle.textContent=title;
    previewImage.alt=title;
    previewImage.src=isBlob?previewUrl:source;
    preview.showModal();
  }
  const docsGrid=elem('div',null,'cd-photo-grid');
  documentsSection.append(docsGrid);
  for (const [id, labelText] of Object.entries(names)) {
    const cell=elem('div',null,'cd-photo-grid-item');
    photoInputs[id] = elem('input');
    photoInputs[id].type = 'file';
    cell.append(photoInputs[id]);
    docsGrid.append(cell);
    docCards[id]=mountPhotoUpload(photoInputs[id],{
      title:labelText,hint:id==='aadhaarMasked'?'Upload only a masked copy.':'Keep the image sharp and fully visible.',
      onSelect(file){
        if(id==='aadhaarMasked'){
          masked.checked=false;
          maskedLabel.hidden=!file;
          masked.required=!!file;
        }
        if(file && removeFlags[id])removeFlags[id].checked=false;
      },
    });
    {
      const rm = removeLabels[id] = elem('label','Remove saved ' + labelText.replace(' (optional)','').toLowerCase());
      rm.hidden=true;
      rm.className = 'profile-remove';
      removeFlags[id] = elem('input');
      removeFlags[id].type = 'checkbox';
      rm.prepend(removeFlags[id]);
      const docActions=elem('div',null,'driver-detail-doc-actions');
      const view=docViewButtons[id]=elem('button','View saved','driver-detail-link');
      view.type='button';view.hidden=true;
      view.setAttribute('aria-label','View saved '+labelText.replace(' (optional)','').toLowerCase());
      view.onclick=()=>{
        if(!user || !active(generation,user) || !details.open)return;
        const bytes=baseline?.identity?.[id] || baseline?.supplemental?.[id];
        if(bytes)openPreview('Saved '+labelText.replace(' (optional)','').toLowerCase(),new Blob([bytes.toUint8Array()],{type:'image/jpeg'}),true);
      };
      docActions.append(view,rm);
      cell.append(docActions);
    }
  }
  const maskedLabel = elem('label','I confirm the first eight digits and QR code are hidden and agree to share this image with authorized Call Drivers admins.');
  maskedLabel.className = 'profile-remove';
  const masked = elem('input'); masked.type = 'checkbox';
  maskedLabel.prepend(masked); maskedLabel.hidden = true;
  const submit = elem('button','Submit for review','driver-detail-save');
  const status = elem('p','', 'profile-v24-status');
  privacy.className='driver-detail-hint driver-detail-privacy';
  documentsSection.insertBefore(privacy,docsGrid);
  documentsSection.append(maskedLabel);
  form.append(submit);
  const docsBody=elem('div',null,'driver-detail-body');
  help.className='driver-detail-hint driver-detail-note';
  docsBody.append(help,status,form);
  details.append(summary,docsBody);
  panel.classList.add('profile-v24');
  labelRow(contact.querySelector('summary'),'Manage profile','contact');
  const editContent=elem('div',null,'driver-profile-edit-content');
  const signupOptions=elem('div',null,'driver-profile-edit-grid');
  const photoSettings=detailSection('Photo','The saved photo is used on your profile and in the admin app.','driver-profile-photo-edit');
  photoSettings.append(avatarRow,avatarStatus);
  const usernameSettings=detailSection('Profile handle',null,'driver-detail-username');
  usernameSettings.append(usernameForm);
  signupOptions.append(photoSettings,usernameSettings);
  editContent.append(quota,signupOptions,contact,details);
  editArea.append(editSummary,editContent);
  const work = elem('div',null,'driver-profile-group driver-profile-work');
  const rideLink = shortcut('Ready for trip','ride',() => {
    if(driver?.status!=='approved'||!driver.profileComplete||!driver.reviewedAt)return;
    const page=panel.ownerDocument;
    page.getElementById('tab-ride')?.click();
    const duty=page.getElementById('dutyToggle');
    if (duty && !duty.disabled && duty.getAttribute('aria-pressed')==='false') duty.click();
  });
  rideLink.classList.add('ride-link');
  rideLink.id = 'profileRide';
  const finance = shortcut('Calculator and history','money',()=>panel.ownerDocument.getElementById('tab-finance')?.click());
  const chat = shortcut('Chat with admin','chat',()=>panel.ownerDocument.getElementById('tab-chat')?.click());
  work.append(rideLink,finance,chat);
  const links = elem('div',null,'driver-profile-group driver-profile-links');
  const documents = shortcut('Driver documents','docs',()=>{
    editArea.open = details.open = true;
    summary.focus();
    summary.scrollIntoView({block:'start'});
  });
  links.append(documents);
  for (const [name,key,selector] of [['Notifications','notifications','.cd-settings-permissions'],['Appearance','appearance','.cd-settings-appearance']]) {
    links.append(shortcut(name,key,()=>{
      panel.ownerDocument.getElementById('openSettings')?.click();
      panel.ownerDocument.querySelector('#appSettings '+selector)?.scrollIntoView({block:'start'});
    }));
  }
  const accountOptions=elem('div',null,'driver-profile-group driver-profile-account');
  accountOptions.append(editArea,emailLink,managedSignIn);
  const passwordSettings=detailSection('Password','We’ll email a private reset link to your verified account.','driver-detail-password');
  passwordSettings.append(password,passwordStatus);
  editContent.append(passwordSettings);
  panel.replaceChildren(identityHeader,work,accountOptions,links,preview);
  for (const p of [status, avatarStatus, usernameStatus, passwordStatus, quota]) p.setAttribute('role','status');

  const ref = (id, ...extra) => doc(db, 'drivers', id, ...extra);
  const avatarRef = (id) => doc(db, 'driverAvatars', id);
  const active = (ticket, account) => ticket === generation && user === account &&
    auth.currentUser?.uid === account?.uid && !!account;
  const notOnline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
  const contactForm = contact.querySelector('form');
  const contactName = contactForm.querySelector('#manageName');
  const contactPhone = contactForm.querySelector('#managePhone');
  const contactStatus = contactForm.querySelector('#manageStatus');
  const contactSave = contactForm.querySelector('button[type="submit"]');
  function syncQuota() {
    clearTimeout(quotaTimer);
    if (!driver) return;
    const { remaining, resetsAt } = editAllowance(driver);
    const locked = driver.profileLocked === true;
    const canEdit = !locked && remaining > 0;
    quota.textContent = locked ? 'Call Drivers has locked your profile. You can still view your details and reset your password.'
      : canEdit ? remaining + ' of 3 edits left in this 10-day window.'
      : 'No edits left. You can edit again after ' + new Date(resetsAt).toLocaleString() + '.';
    contactName.disabled = contactPhone.disabled = !canEdit;
    contactSave.disabled = !canEdit || contactBusy;
    username.disabled = !canEdit || driver.adminProvisioned===true;
    usernameButton.disabled = username.disabled || usernameBusy;
    usernameButton.hidden=driver.adminProvisioned===true;
    avatarInput.disabled = removeAvatar.disabled = saveAvatar.disabled = !canEdit || avatarBusy;
    home.disabled = masked.disabled = !canEdit;
    for (const field of [...Object.values(photoInputs), ...Object.values(removeFlags)]) field.disabled = !canEdit;
    avatarCard.refresh();
    for(const card of Object.values(docCards))card.refresh();
    submit.disabled = !canEdit || reviewBusy;
    if (!locked && resetsAt && resetsAt > Date.now())
      quotaTimer = setTimeout(syncQuota, Math.min(60000, resetsAt - Date.now() + 10));
  }
  const sayFailure = (target, e, generic = 'Could not save. Reconnect and try again.') =>
    (target.textContent = e?.code ? generic : e?.message || generic);
  function clearReview() {
    closePreview();
    baseline = null;
    form.reset();
    home.value = '';
    for(const card of Object.values(docCards))card.clear();
    for(const button of Object.values(docViewButtons))button.hidden=true;
    for(const label of Object.values(removeLabels))label.hidden=true;
    masked.required = false; maskedLabel.hidden = true;
    form.hidden = true;
  }
  function showAvatar(bytes) {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = '';
    avatarImg.removeAttribute('src');
    const blob=bytes?new Blob([bytes.toUint8Array()],{type:'image/jpeg'}):null;
    if (blob) {
      photoUrl=URL.createObjectURL(blob);
      avatarImg.src=photoUrl;
    }
    avatarCard.showSaved(blob);
    avatarImg.hidden = avatarInitial.hidden = false;
    avatarImg.hidden = !photoUrl;
    avatarInitial.hidden = !!photoUrl;
    removeAvatar.hidden = !photoUrl || !!avatarCard.file;
    viewAvatar.hidden = !photoUrl;
  }
  async function loadAvatar(account, ticket) {
    const revision = ++avatarRevision;
    try {
      const snap = await getDocFromServer(avatarRef(account.uid));
      if (active(ticket, account) && revision === avatarRevision) showAvatar(snap.data()?.photo);
    } catch { /* Initials remain available offline. */ }
  }
  function close() {
    generation++;
    ++load;
    clearTimeout(quotaTimer);
    user = null; driver = null;
    showAvatar(null); clearReview(); details.open = editArea.open = false;
    avatarCard.clear(); username.value = '';
    saveAvatar.hidden = true;
    contactForm.reset();
    for (const el of [status, avatarStatus, usernameStatus, passwordStatus, contactStatus]) el.textContent = '';
    avatarBusy = usernameBusy = reviewBusy = passwordBusy = contactBusy = false;
    password.disabled = false;
    ownPass.value=ownEmail.value=emailStatus.textContent='';
    emailLink.open=false;emailLink.hidden=true;checkLink.hidden=true;linking=false;
    panel.hidden = true;
  }
  function render(data, account) {
    if ((!account?.emailVerified && !(isProvisionedAlias(account?.email) && data?.adminProvisioned===true && data.email===account.email)) || !canEditStatus(data?.status)) {
      if (user) close();
      return;
    }
    const newly = user?.uid !== account.uid;
    if (newly) close();
    const before = driver;
    user = account; driver = data;
    passwordSettings.hidden=password.hidden=isProvisionedAlias(account.email);
    managedSignIn.hidden=!data.adminProvisioned;
    emailLink.hidden=!data.adminProvisioned || !isProvisionedAlias(account.email);
    panel.hidden = contact.hidden = false;
    if (before?.username && before.username !== data.username) forgetAlias(before.username, account.email);
    if (!before || before.username !== data.username) username.value = data.username || '';
    const name = data.name || data.username || 'Your profile';
    heading.textContent = name;
    handle.textContent = data.username ? '@' + data.username : 'No username yet';
    const approved = data.status === 'approved' && data.profileComplete && typeof data.reviewedAt?.toMillis === 'function';
    badge.textContent = approved ? '✓ Approved driver' : data.profileComplete ? 'Pending review' : 'Guest';
    badge.classList.toggle('is-approved', !!approved);
    details.hidden = !data.profileComplete;
    work.hidden=!approved;documents.hidden=!data.profileComplete;
    avatarInitial.textContent = (data.name || data.username || account.email || 'CD').trim().split(/\s+/u).slice(0,2)
      .map((word) => Array.from(word)[0]).join('').toUpperCase();
    if (!before || before.name !== data.name || before.phone !== data.phone) {
      contactName.value = data.name || '';
      contactPhone.value = data.phone || '';
    }
    syncQuota();
    if (newly) void loadAvatar(account, generation);
  }
  async function openReview() {
    const ticket = generation, read = ++load, account = user;
    clearReview();
    status.textContent = '';
    if (!details.open || !active(ticket, account)) return;
    status.textContent = 'Loading saved addresses and document status…';
    try {
      const [id, supplemental] = await Promise.all([
        getDocFromServer(ref(account.uid, 'private', 'identity')),
        getDocFromServer(ref(account.uid, 'private', 'supplemental')),
      ]);
      if (!active(ticket, account) || read !== load || !details.open) return;
      baseline = { identity: id.data(), supplemental: supplemental.data() };
      home.value = baseline.identity?.address || baseline.supplemental?.currentAddress || '';
      for (const id of Object.keys(names)) {
        const bytes = baseline.identity?.[id] || baseline.supplemental?.[id];
        docCards[id].showSaved(bytes?new Blob([bytes.toUint8Array()],{type:'image/jpeg'}):null);
        docViewButtons[id].hidden=removeLabels[id].hidden=!bytes;
      }
      form.hidden = false;
      status.textContent = '';
    } catch (e) {
      if (active(ticket, account) && read === load && details.open)
        sayFailure(status,e,'Could not load your documents. Close this section and reopen it after reconnecting.');
    }
  }
  details.addEventListener('toggle', openReview);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const ticket = generation, account = user, read = load, loaded = baseline;
    if (!active(ticket, account) || !loaded || reviewBusy || submit.disabled) return;
    const sameView = () => active(ticket, account) && details.open && read === load;
    submit.disabled = reviewBusy = true;
    status.textContent = '';
    try {
      if (notOnline()) throw Error('Reconnect to submit your documents.');
      const files = Object.fromEntries(Object.entries(photoInputs).map(([key,input]) => [key,input.files?.[0]]));
      const addresses = { home: home.value };
      const remove = Object.fromEntries(Object.entries(removeFlags).map(([key,input]) => [key,input.checked]));
      if (files.aadhaarMasked && !masked.checked) throw Error('Confirm the Aadhaar copy is masked.');
      const photos = {};
      for (const [key,file] of Object.entries(files)) if (file) {
        if (!sameView()) return;
        status.textContent = 'Preparing ' + names[key].toLowerCase() + '…';
        photos[key] = await photo(file);
      }
      if(driver.status==='approved'&&(await getDocFromServer(doc(db,'tripAssignments',account.uid))).exists())throw Error('Finish your current trip before submitting document changes.');
      const { nextIdentity, nextSupplemental, changed } = buildReview({ ...loaded, ...addresses, photos, remove });
      if (!changed) { status.textContent = 'No changes to submit.'; return; }
      if (!sameView()) return;
      status.textContent = 'Submitting your changes for review…';
      const id = ref(account.uid,'private','identity'), supp = ref(account.uid,'private','supplemental');
      await runTransaction(db, async (tx) => {
        if (!sameView()) throw Error('Profile changed. Reopen the form.');
        const profileRef = ref(account.uid);
        const [liveId, liveSupp, profile] = await Promise.all([tx.get(id), tx.get(supp), tx.get(profileRef)]);
        const counter = nextProfileEdit(profile.data(), serverTimestamp);
        const same = (a,b) => (!a && !b) || (!!a && !!b && a.isEqual(b));
        if (!same(liveId.data()?.submittedAt,loaded.identity?.submittedAt) ||
            !same(liveSupp.data()?.updatedAt,loaded.supplemental?.updatedAt))
          throw Error('Your documents changed on another device. Close and reopen this section.');
        if (!sameView()) throw Error('Profile changed. Reopen the form.');
        tx.set(id, { ...nextIdentity, submittedAt: serverTimestamp() });
        tx.set(supp, { ...nextSupplemental, updatedAt: serverTimestamp() });
        tx.update(profileRef, { status: 'pending', reviewedAt: deleteField(), ...counter });
        tx.delete(doc(db,'availability',account.uid));
        tx.delete(doc(db,'locations',account.uid));
      });
      if (sameView()) {
        await openReview();
        if (active(ticket,account) && details.open) status.textContent = 'Changes submitted. Awaiting admin review.';
      }
    } catch (e) {
      if (sameView()) sayFailure(status,e,'Changes weren’t submitted. Reconnect and try again.');
    } finally {
      if (active(ticket,account)) { reviewBusy = false; syncQuota(); }
    }
  });
  usernameForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const ticket = generation, account = user;
    if (!active(ticket, account) || usernameBusy || usernameButton.disabled) return;
    const name = normalizedUsername(username.value), old = driver.username;
    usernameButton.disabled = usernameBusy = true;
    usernameStatus.textContent = '';
    try {
      if (notOnline()) throw Error('Reconnect to change username.');
      if (!usernameRe.test(name))
        throw Error('Use 3–24 characters: start with a letter, then lowercase letters, numbers or underscores.');
      if (old === name) { username.value = name; usernameStatus.textContent = 'Username is unchanged.'; return; }
      await runTransaction(db, async (tx) => {
        const profile = await tx.get(ref(account.uid));
        if (!active(ticket,account) || profile.data()?.username !== old)
          throw Error('Your username changed. Refresh and try again.');
        tx.update(ref(account.uid), { username: name, ...nextProfileEdit(profile.data(), serverTimestamp) });
        tx.set(doc(db,'usernames',name), { uid: account.uid });
        if (old) tx.delete(doc(db,'usernames',old));
      });
      if (active(ticket,account)) {
        if (old) forgetAlias(old,account.email);
        const localAlias = rememberAlias(name,account.email);
        usernameStatus.textContent = localAlias ? 'Username saved. Use your email on a new device.'
          : 'Username saved. Use your email to sign in on this device.';
      }
    } catch (e) {
      if (active(ticket,account)) sayFailure(usernameStatus,e,'Username unavailable, or the update could not be saved.');
    } finally {
      if (active(ticket,account)) { usernameBusy = false; syncQuota(); }
    }
  });
  saveAvatar.addEventListener('click', async () => {
    const ticket = generation, account = user, file = avatarInput.files?.[0];
    if (!active(ticket,account) || !file || avatarBusy || saveAvatar.disabled) return;
    saveAvatar.disabled = removeAvatar.disabled = avatarInput.disabled = avatarBusy = true;
    avatarStatus.textContent = 'Preparing photo…';
    ++avatarRevision;
    try {
      if (notOnline()) throw Error('Reconnect to change your profile photo.');
      const bytes = await photo(file,{ avatar: true });
      if (!active(ticket,account)) return;
      await persistAvatar(db, sdk, ref(account.uid), avatarRef(account.uid), bytes, () => active(ticket, account));
      if (!active(ticket,account)) return;
      showAvatar(bytes);
      avatarStatus.textContent = 'Profile photo updated.';
    } catch (e) {
      if (active(ticket,account)) sayFailure(avatarStatus,e);
    } finally {
      if (active(ticket,account)) {
        avatarCard.clearSelection(true);
        avatarBusy = false;
        syncQuota();
      }
    }
  });
  removeAvatar.addEventListener('click', async () => {
    const ticket = generation, account = user;
    if (!active(ticket,account) || avatarBusy || removeAvatar.disabled || !confirm('Remove your saved profile photo?')) return;
    avatarInput.disabled = removeAvatar.disabled = avatarBusy = true;
    ++avatarRevision;
    try {
      if (notOnline()) throw Error('Reconnect to remove your profile photo.');
      await persistAvatar(db, sdk, ref(account.uid), avatarRef(account.uid), null, () => active(ticket, account));
      if (!active(ticket,account)) return;
      showAvatar(null);
      avatarStatus.textContent = 'Profile photo removed.';
    } catch(e) {
      if (active(ticket,account)) sayFailure(avatarStatus,e);
    } finally {
      if (active(ticket,account)) { avatarBusy = false; syncQuota(); }
    }
  });
  contactForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const ticket = generation, account = user;
    if (!active(ticket,account) || contactSave.disabled || contactBusy) return;
    const name = contactName.value.trim();
    const phone = contactPhone.value.replace(/[\s-]/g, '');
    contactBusy = true;
    syncQuota();
    contactStatus.textContent = '';
    try {
      if (notOnline()) throw Error('Reconnect to update your profile.');
      if (!name || name.length > 80 || !/^\+?[0-9]{10,15}$/.test(phone))
        throw Error('Enter a name and a valid mobile number (10–15 digits).');
      const changed = await runTransaction(db, async (tx) => {
        const profileRef = ref(account.uid);
        const record = (await tx.get(profileRef)).data();
        if (!active(ticket,account)) throw Error('Profile changed. Try again.');
        if (record?.name === name && record?.phone === phone) return false;
        tx.update(profileRef, { name, phone, ...nextProfileEdit(record, serverTimestamp) });
        return true;
      });
      if (active(ticket,account)) contactStatus.textContent = changed ? 'Profile saved.' : 'No changes to save.';
    } catch (error) {
      if (active(ticket,account)) sayFailure(contactStatus, error);
    } finally {
      if (active(ticket,account)) { contactBusy = false; syncQuota(); }
    }
  });
  editArea.addEventListener('toggle', () => {
    if (!editArea.open) {
      ++load;
      details.open = false;
      clearReview();
      avatarCard.clearSelection(true);
    }
  });
  emailForm.addEventListener('submit',async event=>{
    event.preventDefault();
    const ticket=generation,account=user,email=ownEmail.value.trim(),password=ownPass.value;
    ownPass.value='';
    if(linking||!active(ticket,account)||!isProvisionedAlias(account.email)||!driver.adminProvisioned)return;
    if(isReservedProvisionedEmail(email)){emailStatus.textContent='Enter your own real email address.';return;}
    linking=true;requestLink.disabled=checkLink.disabled=true;
    emailStatus.textContent='Confirming your current password…';
    try{
      await sdk.reauthenticateWithCredential(account,sdk.EmailAuthProvider.credential(account.email,password));
      if(!active(ticket,account))return;
      await sdk.verifyBeforeUpdateEmail(account,email);
      if(active(ticket,account)){
        checkLink.hidden=false;
        emailStatus.textContent='Verification link sent. Open it, then sign in using your new email and current password.';
      }
    }catch(error){
      if(active(ticket,account))emailStatus.textContent=error?.code==='auth/email-already-in-use'
        ?'That email is already in use. Use an email that is not linked to another account.'
        : 'Could not send the verification link. Check your email and current password.';
    }finally{if(active(ticket,account)){linking=false;requestLink.disabled=checkLink.disabled=false;}}
  });
  checkLink.addEventListener('click',async ()=>{
    const ticket=generation,account=user;
    if(linking||!active(ticket,account))return;
    linking=true;requestLink.disabled=checkLink.disabled=true;
    try{
      await sdk.reload(account);
      await account.getIdToken(true);
      if(!active(ticket,account))return;
      if(account.emailVerified && !isReservedProvisionedEmail(account.email))window.location.reload();
      else emailStatus.textContent='Email not verified yet. Open the link in your inbox.';
    }catch{if(active(ticket,account))emailStatus.textContent='Sign out and sign in with your new verified email and current password.';}
    finally{if(active(ticket,account)){linking=false;requestLink.disabled=checkLink.disabled=false;}}
  });
  password.addEventListener('click', async () => {
    const ticket = generation, account = user;
    if (!active(ticket,account) || passwordBusy || isProvisionedAlias(account.email)) return;
    password.disabled = passwordBusy = true;
    passwordStatus.textContent = '';
    try {
      await sendPasswordResetEmail(auth,account.email);
      if (active(ticket,account)) passwordStatus.textContent = 'Check your inbox for a password reset link.';
    } catch(e) {
      if (active(ticket,account)) sayFailure(passwordStatus,e,'Could not send a reset email. Try again later.');
    } finally {
      if (active(ticket,account)) password.disabled = passwordBusy = false;
    }
  });
  close();
  return {
    render, close,
    focusUsername() {
      editArea.open = true;
      if (username.disabled) editSummary.focus();
      else username.focus();
    },
    onLeave() {
      editArea.open = false;
      details.open = false;
      ++load;
      clearReview();
      avatarCard.clearSelection(true);
    },
  };
}
