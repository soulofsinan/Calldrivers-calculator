import {mountPushSettings} from './push-settings.js?v=3.3.15';
import {mountTrips} from './trip.js?v=3.3.15';
import { driverNavigation } from './navigation.js?v=3.3.15';
import { mountAppSettings } from './app-settings.js?v=3.3.15';
import { mountChatNotifications } from './chat-notifications.js?v=3.3.15';
import { mountChat } from './chat.js?v=3.3.15';
import { saveNumbered } from './numbered.js?v=3.3.15';
import './calculator.js?v=3.3.15';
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
  onSnapshot, getDocsFromServer, startAfter,
  serverTimestamp,
  deleteField, setDoc, deleteDoc, Bytes,
} from './firebase.js?v=3.3.15';
import { $, show, setup, message, attempt, card } from './session.js?v=3.3.15';
import { money, total, stamp, reference, enabled, whatsappLink } from './model.js?v=3.3.15';
import { locationSharing } from './location.js?v=3.3.15';
import { onboarding, resolveEmail } from './profile.js?v=3.3.15';
import {driverMayOpen,isProvisionedAlias,isReservedProvisionedEmail,resolveDriverLogin,finishVerifiedDriverEmail} from './provisioned-login.js?v=3.3.15';

const { app, auth, db } = connect('CD Drivers');
const settings = mountAppSettings({app:'driver', getLocationStatus:()=>gps.getStatus(), onOpenSupport:()=>navigation.select('chat'),
  onOpenRide: () => navigation.select('ride'),
  onOpenProfile: () => navigation.select('profile'),
  getProfile:()=>{const panel=$('managedProfileV24'),image=panel?.querySelector('.profile-avatar-circle img');return {name:panel?.querySelector('.profile-v25-name')?.textContent,subtitle:panel?.querySelector('.profile-v25-handle')?.textContent,avatar:image&&!image.hidden?image.src:''};},
  requestNotifications: () => alerts.requestPermission(),
  enableSound: () => alerts.enableSound(),
});
settings.setAccess(false);
const push=mountPushSettings(settings.backgroundControls,{app,db,role:'driver',sdk:{doc,setDoc,deleteDoc,serverTimestamp},currentUid:()=>active?auth.currentUser?.uid:null});
const chat = mountChat($('driverChat'), {db,auth,role:'driver', onBack:()=>navigation.select(previousChatPage), sdk:{collection, doc, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp,Bytes,getDocFromServer}});
const gps = locationSharing(db, auth);
const trips=mountTrips($('driverTrips'),{db,auth,role:'driver',sdk:{collection,doc,onSnapshot,orderBy,query,where,limit,runTransaction,serverTimestamp,getDocsFromServer,startAfter},ensureTripLocation:gps.ensureTripLocation,onTripState:gps.onTripState,onMoveFailed:gps.onTripMoveFailed,onOffer:id=>{const banner=$('tripOfferBanner');banner.hidden=!id||navigation.current==='ride';$('tab-ride').classList.toggle('trip-unread',!!id);if(id){try{const key='cd-last-trip-offer:'+auth.currentUser.uid;if(localStorage.getItem(key)!==id){localStorage.setItem(key,id);alerts.playAlert();}}catch{/* Visual alert remains available. */}}}});
const profile = onboarding(db, auth);
const navigation = driverNavigation($('driverWorkspace'), (page, previous) => {
  $('tripOfferBanner').hidden=page==='ride'||!$('tab-ride').classList.contains('trip-unread');
  if (previous === 'chat') chat.close();
  if (page) window.scrollTo(0,0);
  if (previous === 'profile') profile.onLeave();
  if (page === 'chat' && active) {
    previousChatPage = previous || 'finance';
    chat.open(auth.currentUser.uid);
  }
  show('reset', active && page === 'finance');
  history();
});
document.body.append($('tripOfferBanner'));
$('tripOfferBanner').onclick=()=>navigation.select('ride');
const alerts = mountChatNotifications($('chatAlerts'), {
  db, auth, role: 'driver', controlsParent: settings.chatControls, sdk: { collection, doc, onSnapshot },
  onOpen: () => navigation.select('chat'),
  onDenied: () => refreshAccess(true),
});
let signature, previousChatPage = 'finance', currentModern=false, refreshSeq=0,
  versionCheck = 0,
  unsubscribe,
  historyStop,
  active = false,
  busy = false;
function mode(register) {
  $('authUI').dataset.authMode = register ? 'signup' : 'login';
  $('identifierLabel').textContent = register ? 'Email address' : 'Username or email';
  $('email').type = register ? 'email' : 'text';
  $('email').autocomplete = register ? 'email' : 'username';
  $('loginTitle').textContent = register ? 'Create a Call Drivers account' : 'Sign in to Call Drivers';
  $('authSubmit').textContent = register ? 'Register' : 'Sign in';
  $('switchAuth').textContent = register ? 'Already registered? Sign in' : 'Create account';
  $('password').autocomplete = register ? 'new-password' : 'current-password';
  $('password').minLength = register ? 8 : 1;
  message('');
}
$('switchAuth').onclick = () => mode($('email').type !== 'email');
async function register(email, password) {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254)
    throw Error('Enter a valid email address.');
  if(isReservedProvisionedEmail(email))throw Error('This email domain is reserved for Call Drivers managed accounts.');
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
  historyStop = null;
  $('history').replaceChildren();
  if (!active || navigation.current !== 'finance' || !$('past').open) return;
  $('history').textContent = 'Loading…';
  const historyUser = auth.currentUser;
  if (!historyUser) return;
  const q = query(collection(db, 'calculations'), where('uid', '==', historyUser.uid));
  historyStop = onSnapshot(
    q,{includeMetadataChanges:true},
    (snap) => {
      if(auth.currentUser!==historyUser||!active||navigation.current!=='finance'||!$('past').open)return;
      if(snap.metadata.fromCache){$('history').textContent='Reconnect to view your current history.';return;}
      const rows = snap.docs
        .map((d) => d.data())
        .sort((a, b) => b.createdAt?.toMillis() - a.createdAt?.toMillis());
      $('history').replaceChildren(
        ...rows.filter(r=>r.uid===historyUser.uid && Array.isArray(r.amounts)).map((r) => {
          const item = card(
            money(total(r.amounts)),
            [reference(r.number), stamp(r.createdAt)].filter(Boolean).join(' · '),
            r.amounts.map(money).join(' + '),
            r.status === 'paid' ? 'Paid' : 'Pending',
          );
          // If WhatsApp is closed, blocked by the browser or the user returns
          // without sending, reopen the saved receipt, not a second transaction.
          if (r.status === 'pending' && reference(r.number)) {
            const link=document.createElement('a');
            link.className='wa receipt-reopen';link.textContent='Reopen WhatsApp';
            link.href=whatsappLink(r.amounts,signature,r.number);
            link.target='_blank';link.rel='noopener noreferrer';
            link.onclick=(e)=>{if(!active||auth.currentUser!==historyUser)e.preventDefault();};
            item.append(link);
          } else if(r.status==='paid'&&r.paidAt?.toDate&&reference(r.number)){
            const button=document.createElement('button');button.type='button';button.textContent='Download receipt';
            button.onclick=()=>{if(!active||auth.currentUser!==historyUser)return;
              const body=['Call Drivers • Payment receipt',reference(r.number),'Driver: '+signature,'Amount: '+money(total(r.amounts)),'Recorded paid: '+stamp(r.paidAt)+' IST','Marked paid by Call Drivers. This is an app record, not a bank confirmation.'].join('\n');
              const url=URL.createObjectURL(new Blob([body],{type:'text/plain;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=reference(r.number)+'-receipt.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);};
            item.append(button);
          }
          return item;
        }),
      );
      if (!rows.length) $('history').textContent = 'No submitted calculations yet.';
    },
    (e) => ($('history').textContent = 'History unavailable. ' + e.code),
  );
}
$('past').ontoggle = history;
function access(allowed, pending = false) {
  active = allowed;
  settings.setAccess(active);
  show('calculator', active);
  navigation.show(active ? 'approved' : pending ? 'pending' : 'off');
  if (!active) {
    chat.close();
    trips.close();void push.close();
    alerts.close();
    gps.end();
    window.cdReset();
    $('past').open = false;
  } else {
    gps.open();
    trips.open();push.open(auth.currentUser.uid);
    const route=new URLSearchParams(location.search).get('open');if(['ride','chat'].includes(route)){navigation.select(route);const url=new URL(location.href);url.searchParams.delete('open');window.history.replaceState(null,'',url);}
    alerts.open(auth.currentUser.uid);
    settings.showPermissions(auth.currentUser.uid);
  }
  syncSend();
}
function close() {
  versionCheck++;
  currentModern=false;
  show('guestWelcome',false);
  ++refreshSeq;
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
    if (check === versionCheck) message(isProvisionedAlias(user.email)?
      'This managed account could not be confirmed. Reconnect or contact Call Drivers.':
      'Reconnect and refresh to load your account.');
    return;
  }
  if (check !== versionCheck || user !== auth.currentUser) return;
  if (modern) {
    try {
      const ref = doc(db, 'drivers', user.uid);
      const snap=await getDocFromServer(ref),exists=snap.exists();
      if(exists && snap.data()?.adminProvisioned===true && user.emailVerified && !isReservedProvisionedEmail(user.email)){
        await user.getIdToken(true);
        await finishVerifiedDriverEmail({db,doc,runTransaction,deleteField},user,
          ()=>check===versionCheck&&auth.currentUser===user);
      }
      if(!exists && isProvisionedAlias(user.email))throw Error('No managed profile.');
      if (!exists && check === versionCheck && user === auth.currentUser) {
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (check !== versionCheck || user !== auth.currentUser || snap.exists()) return;
          tx.set(ref, { email: user.email, status: 'guest', createdAt: serverTimestamp() });
        });
      }
    } catch {
      if (check === versionCheck && user === auth.currentUser)
        message('Could not open your Call Drivers account. Reconnect and refresh to try again.');
      return;
    }
  }
  if (check !== versionCheck || user !== auth.currentUser) return;

  currentModern=modern;
  let lastProfile;
  unsubscribe = onSnapshot(
    doc(db, 'drivers', user.uid),
    { includeMetadataChanges: true },
    (snap) => {
      if (user !== auth.currentUser || snap.metadata.hasPendingWrites || snap.metadata.fromCache) return;
      const version = JSON.stringify(snap.data() ?? null);
      if (version === lastProfile) return;
      lastProfile = version;
      applyDriverState(snap.data(),user,modern);
    },
    (e) => {
      profile.close();
      access(false);
      message('Could not load profile. ' + e.code);
    },
  );

}
function applyDriverState(data,user,modern){
  message('');
  signature=data?.username?'@'+data.username:data?.name;
  access(profile.render(data,user,modern),modern&&!!data&&(data.status==='guest'||enabled(data.status)));
}
async function refreshAccess(denied=false){
  if(!driverMayOpen(auth.currentUser)||!currentModern)return;
  const user=auth.currentUser,check=versionCheck,seq=++refreshSeq;
  if(denied){access(false);message('Checking updated account access…');}
  try{
    const snap=await runTransaction(db,async tx=>tx.get(doc(db,'drivers',user.uid)),{maxAttempts:1});
    if(check===versionCheck&&seq===refreshSeq&&auth.currentUser===user)applyDriverState(snap.data(),user,currentModern);
  }catch(e){
    if(check===versionCheck&&seq===refreshSeq&&auth.currentUser===user){access(false);message('Cannot confirm your account access. Reconnect and refresh.');}
  }
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshAccess()});
// Recheck the authoritative profile while open: a delayed Firestore watch or
// individual subscription failure must not leave stale unlocked screens.
setInterval(()=>{if(!document.hidden&&navigator.onLine&&driverMayOpen(auth.currentUser)&&currentModern) void refreshAccess()},30000);
function openGuest(user){
  if(user!==auth.currentUser)return;
  navigation.show('pending');
  show('guestWelcome',true);
  show('verifyAgain',false);show('refreshAccount',false);
  $('accountState').textContent='Guest account';
}
$('guestApply').onclick=()=>{
  show('verifyAgain',true);show('refreshAccount',true);
  $('accountState').textContent='Verify your email to apply. Open your verification email, then return here. No need to sign in again.';
};
setup(auth, {
  open,openGuest,
  close,
  register,
  resolveEmail:(name)=>resolveDriverLogin(name,{db,doc,getDocFromServer,existing:resolveEmail}),
  canOpen:driverMayOpen,
  allowEmailReset:(address)=>!isReservedProvisionedEmail(address),
  displaySessionName:(user)=>isProvisionedAlias(user.email)?'Managed driver':user.email,
  beforeLogout:()=>Promise.allSettled([gps.logout(),push.close()]),
  themeKey: 'calculator-theme',
});

$('wa1').onclick = async (e) => {
  e.preventDefault();
  const draft = window.cdDraft,
    user = auth.currentUser,
    tag = signature;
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
    const number = await saveNumbered(db, record, () => active && user === auth.currentUser, {
        doc,
        runTransaction,
        getDocFromServer,
      });
    const code = reference(number);
    if (!active || user !== auth.currentUser) return;
    if (window.cdDraft === draft) window.cdReset();
    $('saveStatus').textContent = (code ? code + ' · ' : '') + 'Saved as pending. Opening WhatsApp…';
    $('continueWA').href =
      whatsappLink(draft.amounts,tag,number);
    show('continueWA', true);
    try {
      location.assign($('continueWA').href);
    } catch {
      $('saveStatus').textContent = 'Saved. Tap Reopen WhatsApp to send.';
    }
  } catch (e) {
    if(user===auth.currentUser && active)$('saveStatus').textContent = 'Not saved. Check your connection. ' + (e.code || '');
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
