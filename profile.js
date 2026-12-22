import { Bytes, doc, writeBatch, serverTimestamp, deleteField, getDocFromServer, runTransaction, sendPasswordResetEmail } from './firebase.js?v=2.4.0';
import { $, show, attempt, message } from './session.js?v=2.4.0';
import { enabled, approved } from './model.js?v=2.4.0';

import { mountDriverManagement, normalizeAddress, rememberAlias, forgetAlias, validAddress } from './driver-management.js?v=2.4.0';

const key = (name) => 'cd-login:' + name.toLowerCase();
export function resolveEmail(input) {
  if (input.includes('@')) return input;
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
  const manager = panel && mountDriverManagement(panel, {
    db, auth, photo: jpeg,
    sdk: { doc, getDocFromServer, runTransaction, serverTimestamp, deleteField, sendPasswordResetEmail },
  });
  // Keep onboarding form backward-compatible while deployed rules and app roll forward.
  const homeLabel = $('address');
  const currentLabel = document.createElement('label');
  currentLabel.textContent = 'Current address';
  const currentAddress = document.createElement('textarea');
  currentAddress.id = 'onboardingCurrentAddress';
  currentAddress.required = true; currentAddress.minLength = 5;
  currentAddress.maxLength = 400; currentAddress.rows = 2;
  currentLabel.append(currentAddress);
  homeLabel.after(currentLabel);
  $('manageProfile').onsubmit = (e) => {
    e.preventDefault();
    attempt(e.submitter, async () => {
      const user = auth.currentUser;
      if (!user || !profile?.profileComplete || !enabled(profile.status) || !navigator.onLine) throw Error('Reconnect to update your profile.');
      const name = $('manageName').value.trim();
      const phone = $('managePhone').value.replace(/[\s-]/g, '');
      if (!name || !/^\+?[0-9]{10,15}$/.test(phone)) throw Error('Enter a name and valid mobile number.');
      const batch = writeBatch(db);
      batch.update(doc(db, 'drivers', user.uid), { name, phone });
      await batch.commit();
      $('manageStatus').textContent = 'Profile saved.';
    });
  };
  const photos = ['portrait', 'front', 'back'];
  let profile;
  function clearPhoto(input) {
    const preview = input.nextElementSibling;
    if (preview.hasAttribute('src')) URL.revokeObjectURL(preview.src);
    preview.removeAttribute('src');
    preview.hidden = true;
  }
  function reset() {
    for (const id of photos) clearPhoto($(id));
    $('complete').reset();
    $('claim').reset();
    $('uploadStatus').textContent = '';
    $('contactEmail').textContent = '';
  }
  for (const id of photos)
    $(id).onchange = () => {
      const input = $(id);
      clearPhoto(input);
      if (input.files[0]) {
        input.nextElementSibling.src = URL.createObjectURL(input.files[0]);
        input.nextElementSibling.hidden = false;
      }
    };
  $('claim').onsubmit = (e) => {
    e.preventDefault();
    attempt(e.submitter, async () => {
      const name = $('username').value.trim().toLowerCase(),
        user = auth.currentUser;
      if (!navigator.onLine) throw Error('Reconnect to reserve a username.');
      const batch = writeBatch(db);
      batch.set(doc(db, 'usernames', name), { uid: user.uid });
      const ref = doc(db, 'drivers', user.uid);
      if (profile) batch.update(ref, { username: name });
      else
        batch.set(ref, {
          username: name,
          email: user.email,
          status: 'pending',
          createdAt: serverTimestamp(),
        });
      try {
        await batch.commit();
      } catch (error) {
        if (error.code === 'permission-denied')
          throw Error(
            'Username unavailable. Try another name. If this continues, contact Call Drivers to check the Firebase rules.',
          );
        throw error;
      }
    });
  };
  $('complete').onsubmit = (e) => {
    e.preventDefault();
    attempt(e.submitter, async () => {
      const user = auth.currentUser,
        driver = profile;
      const name = $('profileName').value.trim(),
        phone = $('profilePhone').value.replace(/[\s-]/g, ''),
        address = normalizeAddress($('address').value),
        current = normalizeAddress(currentAddress.value);
      if (!name || !validAddress(address) || !validAddress(current) || !/^\+?[0-9]{10,15}$/.test(phone))
        throw Error('Check your name, both addresses and mobile number (10–15 digits).');
      if (!navigator.onLine) throw Error('Reconnect to submit your profile.');
      const files = photos.map((id) => $(id).files[0]);
      const data = { address, submittedAt: serverTimestamp() };
      try {
        for (const [index, id] of photos.entries()) {
          $('uploadStatus').textContent = 'Preparing photo ' + (index + 1) + ' of 3…';
          data[id] = await jpeg(files[index]);
        }
        if (user !== auth.currentUser || driver !== profile || $('complete').hidden) return;
        $('uploadStatus').textContent = 'Saving your profile…';
        const batch = writeBatch(db);
        batch.set(doc(db, 'drivers', user.uid, 'private', 'identity'), data);
        batch.set(doc(db, 'drivers', user.uid, 'private', 'supplemental'), {
          currentAddress: current, updatedAt: serverTimestamp(),
        });
        batch.delete(doc(db, 'availability', user.uid));
        batch.delete(doc(db, 'locations', user.uid));
        batch.update(doc(db, 'drivers', user.uid), { name, phone, profileComplete: true, status: 'pending' });
        await batch.commit();
      } finally {
        $('uploadStatus').textContent = '';
      }
    });
  };
  return {
    close() {
      profile = null;
      manager?.close();
      reset();
      show('claim', false);
      show('complete', false);
      show('manage', false);
      $('manageStatus').textContent = '';
      $('manageProfile').reset();
    },
    render(d, user, modern) {
      const previous = profile;
      profile = d;
      const blocked = d && !enabled(d.status);
      const ready = modern && approved(d);
      const complete = modern && !!d?.username && !blocked && !d.profileComplete;
      show('claim', modern && !blocked && !d?.username);
      if (complete && $('complete').hidden) {
        $('profileName').value = d?.name || '';
        $('profilePhone').value = d?.phone || '';
        $('contactEmail').textContent = '@' + d.username + ' · ' + user.email;
      }
      if (!complete) reset();
      show('complete', complete);
      const canManage = modern && !!d?.profileComplete && !!d.username && !blocked;
      show('manage', canManage);
      if (canManage) manager?.render(d,user);
      else manager?.close();
      if (canManage && (!previous?.profileComplete || previous.name !== d.name || previous.phone !== d.phone)) {
        $('manageName').value = d.name || '';
        $('managePhone').value = d.phone || '';
      }
      if (d?.username) {
        if (previous?.username && previous.username !== d.username) forgetAlias(previous.username,user.email);
        if (!rememberAlias(d.username,user.email))
          message('This browser cannot remember your username. Use email to sign in.');
      }
      $('sessionName').textContent = d?.name || (d?.username ? '@' + d.username : user.email);
      $('accountState').textContent = d?.status === 'deleted'
        ? 'Driver profile removed. Contact Call Drivers if you need help.'
        : blocked ? 'Account blocked. Contact Call Drivers.'
        : !modern ? 'Driver review is not available until the new server rules are enabled.'
        : d?.profileComplete && !ready ? 'Profile submitted. Awaiting admin inspection and approval.'
        : '';
      show('refreshAccount', !ready);
      return ready;
    },
  };
}
