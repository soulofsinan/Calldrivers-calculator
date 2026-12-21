import { Bytes, setDoc, doc, writeBatch, serverTimestamp } from './firebase.js?v=2.2.0';
import { $, show, attempt, message } from './session.js?v=2.2.0';
import { enabled } from './model.js?v=2.2.0';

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
async function jpeg(file) {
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
    if (Math.min(w, h) < 200) throw Error('Choose a larger photo so the details are readable.');
    for (const side of [1440, 1152, 960]) {
      const ratio = Math.min(1, side / Math.max(w, h));
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.86, 0.72]) {
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob?.type === 'image/jpeg' && blob.size >= 1024 && blob.size <= 286720)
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
  const photos = ['portrait', 'front', 'back'];
  let profile,
    legacy = false;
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
          status: 'active',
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
        address = $('address').value.trim();
      if (!name || (!legacy && address.length < 5) || !/^\+?[0-9]{10,15}$/.test(phone))
        throw Error('Check your name, full address and mobile number (10–15 digits).');
      if (!navigator.onLine) throw Error('Reconnect to submit your profile.');
      if (legacy) {
        return setDoc(doc(db, 'drivers', user.uid), {
          name,
          phone,
          email: user.email,
          createdAt: serverTimestamp(),
          status: 'active',
        });
      }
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
        batch.update(doc(db, 'drivers', user.uid), { name, phone, profileComplete: true });
        await batch.commit();
      } finally {
        $('uploadStatus').textContent = '';
      }
    });
  };
  return {
    close() {
      profile = null;
      reset();
      show('claim', false);
      show('complete', false);
    },
    render(d, user, modern) {
      legacy = !modern && !d?.username;
      show('verification', !legacy);
      show('exceptionHint', !legacy);
      for (const id of ['address', ...photos]) $(id).disabled = legacy;
      profile = d;
      const blocked = d && !enabled(d.status);
      const ready = legacy
        ? !!d && !blocked
        : !!d?.username && !blocked && (d.profileComplete === true || d.waived === true);
      const complete = (legacy || !!d?.username) && !blocked && !ready;
      show('claim', !legacy && !blocked && !d?.username);
      if (complete && $('complete').hidden) {
        $('profileName').value = d?.name || '';
        $('profilePhone').value = d?.phone || '';
        $('contactEmail').textContent = legacy ? user.email : '@' + d.username + ' · ' + user.email;
      }
      if (!complete) reset();
      show('complete', complete);
      if (d?.username) {
        try {
          localStorage.setItem(key(d.username), user.email);
        } catch {
          message('This browser cannot remember your username. Use email to sign in.');
        }
      }
      $('sessionName').textContent = d?.name || (d?.username ? '@' + d.username : user.email);
      $('accountState').textContent = blocked
        ? 'Account blocked. Contact Call Drivers.'
        : legacy
          ? 'Use email until the profile update is enabled.'
          : '';
      show('refreshAccount', !!blocked || legacy);
      return ready;
    },
  };
}
