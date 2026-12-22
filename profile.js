import { Bytes, doc, serverTimestamp, deleteField, getDocFromServer, runTransaction, sendPasswordResetEmail } from './firebase.js?v=3.2.1';
import { $, show, attempt, message } from './session.js?v=3.2.1';
import { enabled, approved } from './model.js?v=3.2.1';
import {mountPhotoUpload} from './photo-upload.js?v=3.2.1';

import { mountDriverManagement, normalizeAddress, rememberAlias, forgetAlias, validAddress, normalizedUsername } from './driver-management.js?v=3.2.1';

const key = (name) => 'cd-login:' + name.toLowerCase();
export function resolveEmail(input) {
  input=input.trim();
  if (input.includes('@')&&!input.startsWith('@')) return input;
  input=input.replace(/^@/,'');
  try {
    const email = localStorage.getItem(key(input));
    if (email) return email;
  } catch {}
  throw Error('Use your registered email once on this device to enable username sign-in.');
}

// Re-encode only image pixels. No EXIF coordinates, originals or public URLs are saved.
// Three JPEGs at 280 KiB each leave room under Firestore’s 1 MiB document limit.
async function jpeg(file, { avatar = false } = {}) {
  if (!file || file.size > 20 * 1024 * 1024 || !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type))
    throw Error('Choose a camera photo under 20 MB.');
  const image = new Image();
  const src = URL.createObjectURL(file);
  const canvas = document.createElement('canvas');
  try {
    image.src = src;
    try {
      await image.decode();
    } catch {
      throw Error('Cannot open this photo. Choose a JPEG or PNG.');
    }
    const { naturalWidth: w, naturalHeight: h } = image;
    if (Math.min(w, h) < (avatar ? 120 : 200)) throw Error('Choose a larger photo so the details are readable.');
    for (const side of avatar ? [360, 288, 200] : [1440, 1152, 960]) {
      if (avatar) {
        const square = Math.min(w, h);
        canvas.width = canvas.height = Math.min(square, side);
        canvas.getContext('2d').drawImage(image, (w-square)/2, (h-square)/2, square, square,
          0, 0, canvas.width, canvas.height);
      } else {
        const ratio = Math.min(1, side / Math.max(w, h));
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      }
      for (const quality of [0.86, 0.72]) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob?.type === 'image/jpeg' && blob.size >= 1024 && blob.size <= (avatar ? 65536 : 286720))
          return Bytes.fromUint8Array(new Uint8Array(await blob.arrayBuffer()));
      }
    }
    throw Error('Could not prepare this photo. Please choose a different photo.');
  } finally {
    URL.revokeObjectURL(src);
    canvas.width = canvas.height = 0;
  }
}
export function onboarding(db, auth) {
  const panel = $('managedProfileV24');
  const manager = mountDriverManagement(panel, {
    db, auth, photo: jpeg, contact: $('manage'),
    sdk: { doc, getDocFromServer, runTransaction, serverTimestamp, deleteField, sendPasswordResetEmail },
  });
  const homeField = $('address');
  const currentLabel = document.createElement('label');
  currentLabel.textContent = 'Current address';
  const currentAddress = document.createElement('textarea');
  currentAddress.id = 'onboardingCurrentAddress';
  currentAddress.required = true; currentAddress.minLength = 5;
  currentAddress.maxLength = 400; currentAddress.rows = 2;
  currentLabel.append(currentAddress);
  homeField.after(currentLabel);
  const photos = ['portrait', 'front', 'back'];
  const cards=[
    ['portrait','Portrait','Face the camera in good light.'],
    ['front','Licence front','Keep all four corners in view.'],
    ['back','Licence back','Make sure the text is readable.'],
  ].map(([id,title,hint])=>mountPhotoUpload($(id),{title,hint}));
  let profile, applying = false;
  function resetApplication() {
    applying = false;
    for(const card of cards)card.clear();
    $('complete').reset();
    $('uploadStatus').textContent = '';
    $('contactEmail').textContent = '';
    show('complete', false);
  }
  function eligible(driver) {
    return driver && !driver.profileComplete &&
      (driver.status === 'guest' || enabled(driver.status));
  }
  $('applyDriver').onclick = () => {
    if (!eligible(profile) || profile.profileLocked) return;
    manager.onLeave();
    applying = true;
    $('profileName').value = profile.name || '';
    $('profilePhone').value = profile.phone || '';
    $('contactEmail').textContent = auth.currentUser.email;
    $('applicationUsername').value=profile.username||'';
    $('applicationUsername').readOnly=!!profile.username;
    $('applicationHint').textContent = '';
    show('applicationHint', false);
    show('applyDriver', false);
    show('complete', true);
    $('profileName').focus();
  };
  $('cancelApplication').onclick = () => {
    resetApplication();
    show('applyDriver', !!eligible(profile));
    $('applyDriver').focus();
  };
  $('complete').onsubmit = (e) => {
    e.preventDefault();
    attempt(e.submitter, async () => {
      const user = auth.currentUser;
      if (!user || !applying || !eligible(profile) || profile.profileLocked)
        throw Error('Your profile is not available for a new application.');
      const username=normalizedUsername($('applicationUsername').value);
      if(!/^[a-z][a-z0-9_]{2,23}$/.test(username))throw Error('Choose a username with 3–24 lowercase letters, numbers or underscores.');
      const name = $('profileName').value.trim(),
        phone = $('profilePhone').value.replace(/[\s-]/g, ''),
        address = normalizeAddress(homeField.value),
        current = normalizeAddress(currentAddress.value);
      if (!name || !validAddress(address) || !validAddress(current) || !/^\+?[0-9]{10,15}$/.test(phone))
        throw Error('Check your name, both addresses and mobile number (10–15 digits).');
      if (!navigator.onLine) throw Error('Reconnect to submit your application.');
      const files = photos.map((id) => $(id).files[0]);
      const data = { address, submittedAt: serverTimestamp() };
      const same = () => user === auth.currentUser && applying && !$('complete').hidden;
      try {
        for (const [index, id] of photos.entries()) {
          if (!same()) return;
          $('uploadStatus').textContent = 'Preparing photo ' + (index + 1) + ' of 3…';
          data[id] = await jpeg(files[index]);
        }
        if (!same()) return;
        $('uploadStatus').textContent = 'Submitting your application…';
        await runTransaction(db, async (tx) => {
          const ref = doc(db, 'drivers', user.uid);
          const live = (await tx.get(ref)).data();
          if (!same() || !eligible(live) || live.profileLocked || (live.username&&live.username!==username))
            throw Error('Your profile changed. Reopen the application and try again.');
          tx.set(doc(db, 'drivers', user.uid, 'private', 'identity'), data);
          tx.set(doc(db, 'drivers', user.uid, 'private', 'supplemental'), {
            currentAddress: current, updatedAt: serverTimestamp(),
          });
          if(!live.username)tx.set(doc(db,'usernames',username),{uid:user.uid});
          tx.update(ref, { username,name, phone, profileComplete: true, status: 'pending' });
          tx.delete(doc(db, 'availability', user.uid));
          tx.delete(doc(db, 'locations', user.uid));
        });
      } catch(error) {
        if(error.code==='permission-denied')throw Error('Username unavailable or profile access changed. Choose another username or refresh your profile.');
        throw error;
      } finally {
        if(same())$('uploadStatus').textContent = '';
      }
    });
  };
  return {
    onLeave() {
      manager.onLeave();
      if (applying) resetApplication();
    },
    close() {
      profile = null;
      manager.close();
      resetApplication();
      show('applyDriver', false);
      show('applicationHint', false);
    },
    render(d, user, modern) {
      const previous = profile;
      profile = d;
      const blocked = d && d.status !== 'guest' && !enabled(d.status);
      const ready = modern && approved(d);
      const canManage = modern && !!d && !blocked;
      const canApply = canManage && eligible(d);
      if (!canApply || d?.profileLocked) resetApplication();
      show('applyDriver', canApply && !applying);
      $('applyDriver').disabled = d?.profileLocked === true;
      if (d?.profileLocked === true && canApply) {
        $('applicationHint').textContent = 'Call Drivers has locked profile changes. Contact admin to apply.';
        show('applicationHint', true);
      } else if (previous?.username !== d?.username || !canApply || previous?.profileLocked) {
        $('applicationHint').textContent = '';
        show('applicationHint', false);
      }
      if (canManage) manager.render(d,user);
      else manager.close();
      if (d?.username) {
        if (previous?.username && previous.username !== d.username) forgetAlias(previous.username,user.email);
        if (!rememberAlias(d.username,user.email))
          message('This browser cannot remember your username. Use email to sign in.');
      }
      $('sessionName').textContent = canManage ? user.email : d?.name || user.email;
      $('accountState').textContent = d?.status === 'deleted'
        ? 'Driver profile removed. Contact Call Drivers if you need help.'
        : blocked ? 'Account blocked. Contact Call Drivers.'
        : !modern ? 'Call Drivers needs an update before your account can load.'
        : d?.profileComplete && !ready ? 'Application received. Awaiting admin approval.'
        : '';
      show('refreshAccount', !canManage);
      return ready;
    },
  };
}
