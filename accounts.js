import './calculator.js?v=2.1.0';
import {
  connect,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  doc,
  setDoc,
  collection,
  query,
  where,
  onSnapshot,
  serverTimestamp,
} from './firebase.js?v=2.1.0';
import { $, show, setup, message, attempt, card } from './session.js?v=2.1.0';
import { money, total, enabled, stamp } from './model.js?v=2.1.0';
import { duty } from './duty.js?v=2.1.0';

const { auth, db } = connect('CD Drivers');
const gps = duty(db, auth);
let unsubscribe,
  historyStop,
  active = false,
  busy = false;
function mode(register) {
  show('regFields', register);
  $('fullName').required = $('phone').required = register;
  $('loginTitle').textContent = register ? 'Driver registration' : 'Driver login';
  $('authSubmit').textContent = register ? 'Register' : 'Sign in';
  $('switchAuth').textContent = register ? 'Already registered? Sign in' : 'Create driver account';
  $('password').autocomplete = register ? 'new-password' : 'current-password';
  $('password').minLength = register ? 8 : 1;
  message('');
}
$('switchAuth').onclick = () => mode($('regFields').hidden);
function contact(nameField, phoneField) {
  const name = $(nameField).value.trim(),
    phone = $(phoneField).value.replace(/[\s-]/g, '');
  if (!name || !/^\+?[0-9]{10,15}$/.test(phone))
    throw Error('Enter your full name and a mobile number with 10–15 digits.');
  return { name, phone };
}
function saveProfile(user, details) {
  return setDoc(doc(db, 'drivers', user.uid), {
    ...details,
    email: user.email,
    status: 'active',
    createdAt: serverTimestamp(),
  });
}
async function register(email, password) {
  const details = contact('fullName', 'phone');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254)
    throw Error('Enter a valid email address.');
  const { user } = await createUserWithEmailAndPassword(auth, email, password);
  await Promise.all([saveProfile(user, details), sendEmailVerification(user)]);
}
$('complete').onsubmit = (e) => {
  e.preventDefault();
  attempt(e.submitter, () => saveProfile(auth.currentUser, contact('profileName', 'profilePhone')));
};
function syncSend() {
  const allowed = active && !busy && !!window.cdDraft;
  $('wa1').setAttribute('aria-disabled', String(!allowed));
  $('wa1').tabIndex = allowed ? 0 : -1;
}
window.addEventListener('cd-draft-change', () => {
  syncSend();
  show('continueWA', false);
  $('continueWA').removeAttribute('href');
  $('saveStatus').textContent = '';
});
function history() {
  historyStop?.();
  $('history').replaceChildren();
  if (!active || !$('past').open) return;
  $('history').textContent = 'Loading…';
  const q = query(collection(db, 'calculations'), where('uid', '==', auth.currentUser.uid));
  historyStop = onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => d.data())
        .sort((a, b) => b.createdAt?.toMillis() - a.createdAt?.toMillis());
      $('history').replaceChildren(
        ...rows.map((r) =>
          card(
            money(total(r.amounts)),
            stamp(r.createdAt),
            r.amounts.map(money).join(' + '),
            r.status === 'paid' ? 'Paid' : 'Pending',
          ),
        ),
      );
      if (!rows.length) $('history').textContent = 'No submitted calculations yet.';
    },
    (e) => ($('history').textContent = 'History unavailable. ' + e.code),
  );
}
$('past').ontoggle = history;
function access(allowed) {
  active = allowed;
  show('calculator', active);
  show('reset', active);
  if (!active) {
    gps.end();
    window.cdReset();
    $('past').open = false;
  }
  history();
  syncSend();
}
function close() {
  unsubscribe?.();
  show('complete', false);
  access(false);
}
function open(user) {
  gps.recover(user.uid);
  unsubscribe = onSnapshot(
    doc(db, 'drivers', user.uid),
    (snap) => {
      const d = snap.data();
      show('complete', !d);
      $('sessionName').textContent = d?.name || user.email;
      access(enabled(d?.status));
      show('refreshAccount', !active);
      $('accountState').textContent = !d
        ? 'Add your name and mobile to continue.'
        : active
          ? ''
          : d.status === 'blocked'
            ? 'Account blocked. Contact Call Drivers.'
            : 'Unknown account status. Contact Call Drivers.';
    },
    (e) => {
      access(false);
      message('Could not load profile. ' + e.code);
    },
  );
}
setup(auth, { open, close, register, beforeLogout: gps.logout, themeKey: 'calculator-theme' });

$('wa1').onclick = async (e) => {
  e.preventDefault();
  const draft = window.cdDraft,
    user = auth.currentUser;
  if (!active || busy || !draft || !user) return;
  if (!navigator.onLine) {
    $('saveStatus').textContent = 'Reconnect before sending.';
    return;
  }
  busy = true;
  syncSend();
  $('saveStatus').textContent = 'Saving calculation…';
  try {
    const ref = doc(collection(db, 'calculations'));
    await setDoc(ref, {
      uid: user.uid,
      amounts: draft.amounts,
      status: 'pending',
      createdAt: serverTimestamp(),
    });
    if (!active || user !== auth.currentUser) return;
    if (window.cdDraft === draft) window.cdReset();
    $('saveStatus').textContent = 'Saved as pending. Open WhatsApp to send the saved summary.';
    $('continueWA').href =
      'https://wa.me/919388813777?text=' + encodeURIComponent(draft.summary + '\nRef: ' + ref.id);
    show('continueWA', true);
  } catch (e) {
    $('saveStatus').textContent = 'Not saved. Check your connection. ' + (e.code || '');
  } finally {
    busy = false;
    syncSend();
  }
};
$('wa1').onkeydown = (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    $('wa1').click();
  }
};
