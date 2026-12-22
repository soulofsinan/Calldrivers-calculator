import { mountChat } from './chat.js?v=2.3.0';
import { saveNumbered } from './numbered.js?v=2.3.0';
import './calculator.js?v=2.3.0';
import {
  connect,
  supportsProfiles,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  doc,
  runTransaction,
  getDocFromServer,
  collection,
  query,
  limit,
  orderBy,
  where,
  onSnapshot,
  serverTimestamp,
} from './firebase.js?v=2.3.0';
import { $, show, setup, message, attempt, card } from './session.js?v=2.3.0';
import { money, total, stamp, reference } from './model.js?v=2.3.0';
import { locationSharing } from './location.js?v=2.3.0';
import { onboarding, resolveEmail } from './profile.js?v=2.3.0';

const { auth, db } = connect('CD Drivers');
const chat = mountChat($('driverChat'), {db,auth,role:'driver',sdk:{collection, doc, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp}});
const gps = locationSharing(db, auth);
const profile = onboarding(db, auth);
let signature,
  versionCheck = 0,
  unsubscribe,
  historyStop,
  active = false,
  busy = false;
function mode(register) {
  $('identifierLabel').textContent = register ? 'Email address' : 'Username or email';
  $('email').type = register ? 'email' : 'text';
  $('email').value = '';
  $('email').autocomplete = register ? 'email' : 'username';
  $('loginTitle').textContent = register ? 'Driver registration' : 'Driver login';
  $('authSubmit').textContent = register ? 'Register' : 'Sign in';
  $('switchAuth').textContent = register ? 'Already registered? Sign in' : 'Create driver account';
  $('password').autocomplete = register ? 'new-password' : 'current-password';
  $('password').minLength = register ? 8 : 1;
  message('');
}
$('switchAuth').onclick = () => mode($('email').type !== 'email');
async function register(email, password) {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254)
    throw Error('Enter a valid email address.');
  const { user } = await createUserWithEmailAndPassword(auth, email, password);
  await sendEmailVerification(user);
}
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
            [reference(r.number), stamp(r.createdAt)].filter(Boolean).join(' · '),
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
    chat.close();
    gps.end();
    window.cdReset();
    $('past').open = false;
  }
  if (active) {
    gps.open();
    chat.open(auth.currentUser.uid);
  }
  history();
  syncSend();
}
function close() {
  versionCheck++;
  unsubscribe?.();
  profile.close();
  access(false);
}
async function open(user) {
  const check = ++versionCheck;
  let modern;
  try {
    modern = await supportsProfiles(db);
  } catch {
    if (check === versionCheck) message('Reconnect and refresh to load your account.');
    return;
  }
  if (check !== versionCheck || user !== auth.currentUser) return;

  let lastProfile;
  unsubscribe = onSnapshot(
    doc(db, 'drivers', user.uid),
    { includeMetadataChanges: true },
    (snap) => {
      if (user !== auth.currentUser || snap.metadata.hasPendingWrites || snap.metadata.fromCache) return;
      const version = JSON.stringify(snap.data() ?? null);
      if (version === lastProfile) return;
      lastProfile = version;
      message('');
      signature = snap.data()?.username ? '@' + snap.data().username : snap.data()?.name;
      access(profile.render(snap.data(), user, modern));
    },
    (e) => {
      profile.close();
      access(false);
      message('Could not load profile. ' + e.code);
    },
  );
}
setup(auth, {
  open,
  close,
  register,
  resolveEmail,
  beforeLogout: gps.logout,
  themeKey: 'calculator-theme',
});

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
    const record = {
      uid: user.uid,
      amounts: draft.amounts,
      status: 'pending',
      createdAt: serverTimestamp(),
    };
    const code = reference(
      await saveNumbered(db, record, () => active && user === auth.currentUser, {
        doc,
        runTransaction,
        getDocFromServer,
      }),
    );
    if (!active || user !== auth.currentUser) return;
    if (window.cdDraft === draft) window.cdReset();
    $('saveStatus').textContent = (code ? code + ' · ' : '') + 'Saved as pending. Opening WhatsApp…';
    $('continueWA').href =
      'https://wa.me/919388813777?text=' +
      encodeURIComponent(draft.summary + '\n' + signature + (code ? '\nRef: ' + code : ''));
    show('continueWA', true);
    try {
      location.assign($('continueWA').href);
    } catch {
      $('saveStatus').textContent = 'Saved. Tap Reopen WhatsApp to send.';
    }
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
