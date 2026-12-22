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
  try {
    storage.setItem(aliasKey(name), email);
    return true;
  } catch {
    return false;
  }
}

const names = { portrait: 'Driver portrait', front: 'Licence front', back: 'Licence back',
  licenceSheet: 'Licence sheet (optional)', aadhaarMasked: 'Masked Aadhaar (optional)' };

export function buildReview({ identity, supplemental, home, current, photos = {}, remove = {} }) {
  home = normalizeAddress(home);
  current = normalizeAddress(current);
  if (!validAddress(home) || !validAddress(current)) throw Error('Enter both full addresses (5–400 characters).');
  for (const id of ['portrait', 'front', 'back'])
    if (!(photos[id] || identity?.[id])) throw Error('Add the ' + names[id].toLowerCase() + ' photo.');
  const nextIdentity = {
    address: home,
    portrait: photos.portrait || identity.portrait,
    front: photos.front || identity.front,
    back: photos.back || identity.back,
  };
  const nextSupplemental = { currentAddress: current };
  for (const id of ['licenceSheet','aadhaarMasked']) {
    const photo = photos[id] || (!remove[id] && supplemental?.[id]);
    if (photo) nextSupplemental[id] = photo;
  }
  const changed = home !== identity?.address ||
    current !== supplemental?.currentAddress ||
    Object.values(photos).some(Boolean) ||
    ['licenceSheet','aadhaarMasked'].some((k) => remove[k] && supplemental?.[k]);
  return { nextIdentity, nextSupplemental, changed };
}

export function persistAvatar(db, sdk, ref, bytes, stillActive) {
  return sdk.runTransaction(db, async (tx) => {
    if (!stillActive()) throw Error('Profile changed. Try again.');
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

export function mountDriverManagement(panel, { auth, db, sdk, photo }) {
  const { doc, getDocFromServer, runTransaction, serverTimestamp, deleteField,
    sendPasswordResetEmail } = sdk;
  let user = null, driver = null, generation = 0, load = 0, photoUrl = '', baseline = null;
  let avatarRevision = 0, avatarBusy = false, usernameBusy = false, reviewBusy = false, passwordBusy = false;
  const elem = (...args) => node(panel, ...args);
  const heading = elem('h2', 'Manage profile');
  const avatarRow = elem('div', null, 'profile-avatar-row');
  const avatarCircle = elem('div', null, 'profile-avatar-circle');
  const avatarImg = elem('img');
  avatarImg.alt = 'Driver avatar';
  avatarImg.hidden = true;
  const avatarInitial = elem('span', 'CD');
  const avatarLabel = elem('label', 'Profile photo');
  avatarLabel.className = 'profile-upload';
  const avatarInput = elem('input');
  avatarInput.type = 'file';
  avatarInput.accept = 'image/jpeg,image/png,image/webp,image/heic,image/heif';
  avatarLabel.append(avatarInput);
  avatarCircle.append(avatarInitial, avatarImg);
  const removeAvatar = elem('button','Remove photo');
  removeAvatar.type = 'button';
  removeAvatar.hidden = true;
  avatarRow.append(avatarCircle, avatarLabel, removeAvatar);
  const avatarStatus = elem('p', '', 'profile-v24-status');
  const usernameForm = elem('form');
  const usernameLabel = elem('label','Username');
  const username = elem('input');
  username.type = 'text'; username.autocapitalize = 'none'; username.autocomplete = 'off';
  username.spellcheck = false; username.minLength = 3; username.maxLength = 24; username.required = true;
  usernameLabel.append(username);
  const usernameButton = elem('button','Save username');
  const usernameStatus = elem('p', '', 'profile-v24-status');
  usernameForm.append(usernameLabel, usernameButton, usernameStatus);
  const password = elem('button','Email me a password reset link');
  password.type = 'button';
  const passwordStatus = elem('p','', 'profile-v24-status');

  const details = elem('details', null, 'profile-v24-review');
  const summary = elem('summary','Addresses and licence documents');
  const help = elem('p','Submitting changes sends your profile back to admin for review. Calculator, chat and duty access pause until you’re approved again.');
  const privacy = elem('p','Optional masked Aadhaar image only. Hide the first eight digits and any QR code before upload. Do not enter an Aadhaar number. Only you and authorized Call Drivers admins can view it. You can remove it here.');
  const form = elem('form');
  const home = elem('textarea'); const current = elem('textarea');
  const homeLabel = elem('label','Home / permanent address');
  const currentLabel = elem('label','Current address');
  for (const [label, field] of [[homeLabel,home],[currentLabel,current]]) {
    field.required = true; field.minLength = 5; field.maxLength = 400; field.rows = 2;
    label.append(field);
    form.append(label);
  }
  const photoInputs = {}, photoHints = {}, removeFlags = {};
  for (const [id, labelText] of Object.entries(names)) {
    const label = elem('label', labelText);
    photoInputs[id] = elem('input');
    photoInputs[id].type = 'file';
    photoInputs[id].accept = avatarInput.accept;
    photoHints[id] = elem('span', '', 'profile-v24-hint');
    label.append(photoInputs[id], photoHints[id]);
    form.append(label);
    if (id === 'licenceSheet' || id === 'aadhaarMasked') {
      const rm = elem('label','Remove saved ' + labelText.replace(' (optional)','').toLowerCase());
      rm.className = 'profile-remove';
      removeFlags[id] = elem('input');
      removeFlags[id].type = 'checkbox';
      rm.prepend(removeFlags[id]);
      form.append(rm);
    }
  }
  const maskedLabel = elem('label','I confirm the first eight digits and QR code are hidden and agree to share this image with authorized Call Drivers admins.');
  maskedLabel.className = 'profile-remove';
  const masked = elem('input'); masked.type = 'checkbox';
  maskedLabel.prepend(masked); maskedLabel.hidden = true;
  photoInputs.aadhaarMasked.onchange = () => {
    masked.checked = false;
    maskedLabel.hidden = !photoInputs.aadhaarMasked.files?.length;
    masked.required = !maskedLabel.hidden;
  };
  const submit = elem('button','Submit for review');
  const status = elem('p','', 'profile-v24-status');
  form.append(privacy, maskedLabel, submit);
  details.append(summary, help, status, form);
  panel.classList.add('profile-v24');
  panel.replaceChildren(heading, avatarRow, avatarStatus, usernameForm, password, passwordStatus, details);
  for (const p of [status, avatarStatus, usernameStatus, passwordStatus]) p.setAttribute('role','status');

  const ref = (id, ...extra) => doc(db, 'drivers', id, ...extra);
  const avatarRef = (id) => doc(db, 'driverAvatars', id);
  const active = (ticket, account) => ticket === generation && user === account &&
    auth.currentUser?.uid === account?.uid && !!account;
  const notOnline = () => typeof navigator !== 'undefined' && navigator.onLine === false;
  const sayFailure = (target, e, generic = 'Could not save. Reconnect and try again.') =>
    (target.textContent = e?.code ? generic : e?.message || generic);
  function clearReview() {
    baseline = null;
    form.reset();
    home.value = ''; current.value = '';
    for (const id of Object.keys(photoHints)) photoHints[id].textContent = '';
    masked.required = false; maskedLabel.hidden = true;
    form.hidden = true;
  }
  function showAvatar(bytes) {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = '';
    avatarImg.removeAttribute('src');
    if (bytes) {
      photoUrl = URL.createObjectURL(new Blob([bytes.toUint8Array()], { type:'image/jpeg' }));
      avatarImg.src = photoUrl;
    }
    avatarImg.hidden = avatarInitial.hidden = false;
    avatarImg.hidden = !photoUrl;
    avatarInitial.hidden = !!photoUrl;
    removeAvatar.hidden = !photoUrl;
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
    user = null; driver = null;
    showAvatar(null); clearReview(); details.open = false;
    avatarInput.value = ''; username.value = '';
    for (const el of [status, avatarStatus, usernameStatus, passwordStatus]) el.textContent = '';
    avatarBusy = usernameBusy = reviewBusy = passwordBusy = false;
    for (const el of [avatarInput, removeAvatar, usernameButton, submit, password]) el.disabled = false;
    panel.hidden = true;
  }
  function render(data, account) {
    if (!account?.emailVerified || !data?.profileComplete || !data?.username ||
        !['active','approved','pending'].includes(data.status)) {
      if (user) close();
      return;
    }
    const newly = user?.uid !== account.uid;
    if (newly) close();
    const before = driver?.username;
    user = account; driver = data;
    panel.hidden = false;
    if (before && before !== data.username) forgetAlias(before, account.email);
    if (before !== data.username) username.value = data.username;
    avatarInitial.textContent = (data.name || data.username).trim().split(/\s+/u).slice(0,2)
      .map((word) => Array.from(word)[0]).join('').toUpperCase();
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
      home.value = baseline.identity?.address || '';
      current.value = baseline.supplemental?.currentAddress || '';
      for (const id of Object.keys(names)) {
        photoHints[id].textContent = (id in (baseline.identity || {}) || id in (baseline.supplemental || {}))
          ? 'On file. Choose a photo only if replacing it.' : 'No photo on file.';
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
    if (!active(ticket, account) || !loaded || reviewBusy) return;
    const sameView = () => active(ticket, account) && details.open && read === load;
    submit.disabled = reviewBusy = true;
    status.textContent = '';
    try {
      if (notOnline()) throw Error('Reconnect to submit your documents.');
      const files = Object.fromEntries(Object.entries(photoInputs).map(([key,input]) => [key,input.files?.[0]]));
      const addresses = { home: home.value, current: current.value };
      const remove = Object.fromEntries(Object.entries(removeFlags).map(([key,input]) => [key,input.checked]));
      if (files.aadhaarMasked && !masked.checked) throw Error('Confirm the Aadhaar copy is masked.');
      const photos = {};
      for (const [key,file] of Object.entries(files)) if (file) {
        if (!sameView()) return;
        status.textContent = 'Preparing ' + names[key].toLowerCase() + '…';
        photos[key] = await photo(file);
      }
      const { nextIdentity, nextSupplemental, changed } = buildReview({ ...loaded, ...addresses, photos, remove });
      if (!changed) { status.textContent = 'No changes to submit.'; return; }
      if (!sameView()) return;
      status.textContent = 'Submitting your changes for review…';
      const id = ref(account.uid,'private','identity'), supp = ref(account.uid,'private','supplemental');
      await runTransaction(db, async (tx) => {
        if (!sameView()) throw Error('Profile changed. Reopen the form.');
        const [liveId, liveSupp] = await Promise.all([tx.get(id), tx.get(supp)]);
        const same = (a,b) => (!a && !b) || (!!a && !!b && a.isEqual(b));
        if (!same(liveId.data()?.submittedAt,loaded.identity?.submittedAt) ||
            !same(liveSupp.data()?.updatedAt,loaded.supplemental?.updatedAt))
          throw Error('Your documents changed on another device. Close and reopen this section.');
        if (!sameView()) throw Error('Profile changed. Reopen the form.');
        tx.set(id, { ...nextIdentity, submittedAt: serverTimestamp() });
        tx.set(supp, { ...nextSupplemental, updatedAt: serverTimestamp() });
        tx.update(ref(account.uid), { status: 'pending', reviewedAt: deleteField() });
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
      if (active(ticket,account)) submit.disabled = reviewBusy = false;
    }
  });
  usernameForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const ticket = generation, account = user;
    if (!active(ticket, account) || usernameBusy) return;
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
        tx.update(ref(account.uid), { username: name });
        tx.set(doc(db,'usernames',name), { uid: account.uid });
        tx.delete(doc(db,'usernames',old));
      });
      if (active(ticket,account)) {
        forgetAlias(old,account.email);
        const localAlias = rememberAlias(name,account.email);
        usernameStatus.textContent = localAlias ? 'Username saved. Use your email on a new device.'
          : 'Username saved. Use your email to sign in on this device.';
      }
    } catch (e) {
      if (active(ticket,account)) sayFailure(usernameStatus,e,'Username unavailable, or the update could not be saved.');
    } finally {
      if (active(ticket,account)) usernameButton.disabled = usernameBusy = false;
    }
  });
  avatarInput.addEventListener('change', async () => {
    const ticket = generation, account = user, file = avatarInput.files?.[0];
    if (!active(ticket,account) || !file || avatarBusy) return;
    removeAvatar.disabled = avatarInput.disabled = avatarBusy = true;
    avatarStatus.textContent = 'Preparing photo…';
    ++avatarRevision;
    try {
      if (notOnline()) throw Error('Reconnect to change your profile photo.');
      const bytes = await photo(file,{ avatar: true });
      if (!active(ticket,account)) return;
      await persistAvatar(db, sdk, avatarRef(account.uid), bytes, () => active(ticket, account));
      if (!active(ticket,account)) return;
      showAvatar(bytes);
      avatarStatus.textContent = 'Profile photo updated.';
    } catch (e) {
      if (active(ticket,account)) sayFailure(avatarStatus,e);
    } finally {
      if (active(ticket,account)) {
        avatarInput.value = '';
        removeAvatar.disabled = avatarInput.disabled = avatarBusy = false;
      }
    }
  });
  removeAvatar.addEventListener('click', async () => {
    const ticket = generation, account = user;
    if (!active(ticket,account) || avatarBusy) return;
    avatarInput.disabled = removeAvatar.disabled = avatarBusy = true;
    ++avatarRevision;
    try {
      if (notOnline()) throw Error('Reconnect to remove your profile photo.');
      await persistAvatar(db, sdk, avatarRef(account.uid), null, () => active(ticket, account));
      if (!active(ticket,account)) return;
      showAvatar(null);
      avatarStatus.textContent = 'Profile photo removed.';
    } catch(e) {
      if (active(ticket,account)) sayFailure(avatarStatus,e);
    } finally {
      if (active(ticket,account)) avatarInput.disabled = removeAvatar.disabled = avatarBusy = false;
    }
  });
  password.addEventListener('click', async () => {
    const ticket = generation, account = user;
    if (!active(ticket,account) || passwordBusy) return;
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
  return { render, close };
}
