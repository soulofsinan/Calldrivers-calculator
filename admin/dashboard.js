import {mountBulk} from './bulk.js?v=3.3.13';
import {mountDriverAdminAudit,queueDriverAdminEvent,setDriverProfileLock} from './driver-admin-audit.js?v=3.3.13';
import {driverBucket,driverBucketOrder,driverBucketLabel,matchesDriver} from './operations-filters.js?v=3.3.13';
import {mountDriverPins} from './driver-map.js?v=3.3.13';
import {drawFinanceList,matchFinanceRows} from './finance-history.js?v=3.3.13';
import {mountProvisionDriver} from './provision-driver.js?v=3.3.13';
import {mountAdminCalculator} from './calculator.js?v=3.3.13';
import {mountManualBackup} from './manual-backup.js?v=3.3.13';
import {mountPushSettings} from '../push-settings.js?v=3.3.13';
import {recordPayment,showPaymentAudit} from './payment-audit.js?v=3.3.13';
import {mountTrips} from '../trip.js?v=3.3.13';
import {mountDataReset} from './reset.js?v=3.3.13';
import {downloadCustomerCsv} from './customer-export.js?v=3.3.13';
import {mountAdminChatPage} from './chat-page.js?v=3.3.13';
import {mountAppSettings} from '../app-settings.js?v=3.3.13';
import { rangeBounds,downloadContacts } from './overview.js?v=3.3.13';
import { mountChatNotifications } from '../chat-notifications.js?v=3.3.13';
import {adminAccount,adminEmail,acceptAdminInvite,adminTeam} from './account.js?v=3.3.13';
import { mountChat } from '../chat.js?v=3.3.13';
import { workbook } from './excel.js?v=3.3.13';
import { details, displayName, routeFor, avatarImage } from './details.js?v=3.3.13';
import {
  connect,
  createUserWithEmailAndPassword, sendEmailVerification, getDocFromServer, getDocsFromServer, EmailAuthProvider, reauthenticateWithCredential,
  supportsProfiles,
  doc,
  collection,
  onSnapshot,
  query,
  limit,
  orderBy,
  runTransaction,
  where,
  updateDoc,
  serverTimestamp,
  deleteField,
  writeBatch,setDoc,deleteDoc,Bytes,Timestamp,GeoPoint,startAfter,documentId,
} from '../firebase.js?v=3.3.13';
import { $, show, setup, message, card, action, element } from '../session.js?v=3.3.13';
import {
  money,
  total,
  reference,
  enabled,
  approved,
  recent,
  stamp,
  today,
  periodBounds,
} from '../model.js?v=3.3.13';

const { app,auth, db } = connect('CD Admin');
let permissionAlerts,settingsReturnHash='#home';
const isSettingsHash=hash=>hash==='#settings'||hash==='#settings/profile'||hash==='#profile';
const settings=mountAppSettings({app:'admin',inlineHost:$('adminSettingsMount'),onOpenSettings:()=>{location.hash='#settings';},onCloseSettings:()=>{location.hash=settingsReturnHash;},onOpenProfile:()=>{location.hash='#settings/profile';},getProfile:()=>({name:$('adminHeroName')?.textContent,avatar:$('adminHeroAvatar')&&!$('adminHeroAvatar').hidden?$('adminHeroAvatar').src:''}),requestNotifications:()=>permissionAlerts?.requestPermission(),enableSound:()=>permissionAlerts?.enableSound()});
settings.setAccess(false);
const push=mountPushSettings(settings.backgroundControls,{app,db,role:'admin',sdk:{doc,setDoc,deleteDoc,serverTimestamp},currentUid:()=>dispose?auth.currentUser?.uid:null});
const settingsGroup=(id,title)=>{
  const group=document.createElement('details');group.id=id;group.className='cd-settings-group cd-admin-settings-group';group.hidden=true;
  const summary=document.createElement('summary');summary.textContent=title;
  const content=document.createElement('div');content.className='cd-admin-settings-content';
  group.append(summary,content);$('appSettings').append(group);return {group,content};
};
$('appSettings').append($('adminManagedShortcut'));
const dataManagement=settingsGroup('adminDataManagement','Data management');
const manualBackup=mountManualBackup(dataManagement.content,{app,auth,db,sdk:{EmailAuthProvider,reauthenticateWithCredential,doc,collection,query,orderBy,limit,startAfter,documentId,runTransaction,getDocFromServer,getDocsFromServer,serverTimestamp,Timestamp,GeoPoint}});
dataManagement.content.prepend($('contactExports'));
$('appSettings').addEventListener('close',()=>{
  const rotation=$('adminRotateDriver');
  rotation.elements.namedItem('current').value=rotation.elements.namedItem('password').value='';
});
const customerExportBox=document.createElement('section');customerExportBox.className='cd-settings-group';customerExportBox.hidden=true;
const customerExportHeading=document.createElement('h3');customerExportHeading.textContent='Export customer data';
const customerExportHint=document.createElement('p');customerExportHint.className='cd-settings-note';customerExportHint.textContent='Download all customer trips, calculation history and payment audit in an Excel-compatible CSV. Contains private customer details. Keep the file secure; this is a report, not a restorable backup.';
const customerExportButton=document.createElement('button');customerExportButton.type='button';customerExportButton.className='cd-settings-action';customerExportButton.textContent='Export customer data (.csv)';
const customerExportStatus=document.createElement('p');customerExportStatus.className='small';customerExportStatus.setAttribute('role','status');
customerExportBox.append(customerExportHeading,customerExportHint,customerExportButton,customerExportStatus);dataManagement.content.insertBefore(customerExportBox,dataManagement.content.lastElementChild);
customerExportButton.onclick=async()=>{
 const actor=auth.currentUser,rev=generation,valid=()=>!!dispose&&auth.currentUser===actor&&generation===rev&&actor?.emailVerified;
 if(!valid()||customerExportButton.disabled||!confirm('Download all customer trips and transaction records, including customer phone numbers, pickup/drop-off and notes, to this private device?'))return;
 customerExportButton.disabled=true;customerExportButton.setAttribute('aria-busy','true');customerExportStatus.textContent='Checking access and preparing the customer export…';
 const check=async()=>valid()&&(await getDocFromServer(doc(db,'admins',actor.uid))).exists()&&valid();
 try{if(!await check())throw Error('Administrator access changed.');const count=await downloadCustomerCsv(db,{collection,query,limit,getDocsFromServer,orderBy,documentId,startAfter,doc,getDocFromServer},valid,actor.uid);
  if(valid())customerExportStatus.textContent=count+' trip and accounting record'+(count===1?'':'s')+' downloaded.';
 }catch(e){if(valid())customerExportStatus.textContent=e?.code?'Could not export. Check admin access and connection; no partial file downloaded.':e?.message||'Could not export.';}
 finally{if(valid()){customerExportButton.disabled=false;customerExportButton.removeAttribute('aria-busy');}}
};
const danger=settingsGroup('adminDangerZone','Danger Zone');
const reset=mountDataReset(danger.content,{db,auth,sdk:{doc,collection,query,limit,getDocFromServer,getDocsFromServer,runTransaction,writeBatch,serverTimestamp,onSnapshot,EmailAuthProvider,reauthenticateWithCredential}});
const sessionHome=$('sessionUI').nextElementSibling;
let roleStop,
  dispose,
  generation = 0;
function close() {
  generation++;
  roleStop?.();
  dispose?.();
  dispose = null;
  show('dashboard', false);
  show('openSettings',false);$('openSettings').removeAttribute('aria-current');settingsReturnHash='#home';
  settings.setAccess(false);dataManagement.group.hidden=danger.group.hidden=true;dataManagement.group.open=danger.group.open=false;show('adminManagedCredentials',false);show('adminManagedShortcut',false);show('contactExports',false);customerExportBox.hidden=true;customerExportStatus.textContent='';customerExportButton.disabled=false;customerExportButton.removeAttribute('aria-busy');reset.close();manualBackup.close();void push.close();
  $('account').insertBefore($('sessionUI'),sessionHome);show('adminProfileSession',false);show('adminProfilePage',false);settings.showPage(false);
}
async function open(user) {
  const token=++generation;
  try{await acceptAdminInvite(db,user);}catch(error){if(generation===token)message(error.message||error.code);}
  if(generation!==token||auth.currentUser!==user)return;
  roleStop = onSnapshot(
    doc(db, 'admins', user.uid),
    { includeMetadataChanges: true },
    async (snap) => {
      if (snap.metadata.fromCache) return;
      if (!snap.exists()) {
        close();
        $('accountState').textContent = 'Administrator access required.';
        show('refreshAccount', true);
      } else if (!dispose) {
        const token = ++generation;
        let modern;
        try {
          modern = await supportsProfiles(db);
        } catch {
          if (generation === token) message('Reconnect and refresh to load the dashboard.');
          return;
        }
        if (token !== generation || auth.currentUser !== user) return;
        $('accountState').textContent = modern
          ? ''
          : 'Publish the v2.5 Firestore rules and reload to enable review, presence and private chat.';
        $('basis').querySelector('[value="paidAt"]').disabled = !modern;
        show('refreshAccount', false);
        show('dashboard', true);
        show('openSettings',true);
        dispose = dashboard(modern);
        $('adminProfileSignout').append($('sessionUI'));
        settings.setAccess(true);dataManagement.group.hidden=false;danger.group.hidden=snap.data().managed===true;show('adminManagedCredentials',true);show('adminManagedShortcut',true);show('contactExports',true);customerExportBox.hidden=!modern;settings.showPermissions(user.uid);void reset.open(user,snap.data().managed!==true);manualBackup.open(user,snap.data().managed!==true);push.open(user.uid);
      }
    },
    (e) => {
      close();
      message('Unable to verify administrator access. ' + e.code);
    },
  );
}
async function refreshAdminAccess(){
  const user=auth.currentUser,token=generation;
  if(!dispose||!user?.emailVerified)return;
  try{
    const role=await runTransaction(db,async tx=>tx.get(doc(db,'admins',user.uid)),{maxAttempts:1});
    if(token!==generation||auth.currentUser!==user)return;
    if(!role.exists()){close();$('accountState').textContent='Administrator access required.';show('refreshAccount',true);}
  }catch(e){
    if(token===generation&&auth.currentUser===user){close();message('Cannot confirm administrator access. Reconnect and refresh.');show('refreshAccount',true);}
  }
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshAdminAccess()});
setInterval(()=>{if(!document.hidden&&navigator.onLine)void refreshAdminAccess()},30000);
setup(auth, { open, close, beforeLogout:()=>push.close(), resolveEmail:adminEmail, displaySessionName:()=> 'Administrator', register:async(email,password)=>{if(password.length<10)throw Error('Use at least 10 characters.');const {user}=await createUserWithEmailAndPassword(auth,email.trim().toLowerCase(),password);await sendEmailVerification(user);}, themeKey: 'cd-admin-theme' });

$('adminAcceptInvite').onclick=()=>{const input=$('email'), register=input.type!=='email';input.type=register?'email':'text';input.value='';$('password').minLength=register?10:1;$('authSubmit').textContent=register?'Create invited account':'Sign in';$('adminAcceptInvite').textContent=register?'Back to sign in':'Accept admin invitation';$('loginTitle').textContent=register?'Accept admin invitation':'Administrator login';$('authUI').dataset.authMode=register?'signup':'login';$('forgot').hidden=register;};
function dashboard(modern) {
  const bulk=mountBulk($('adminBulk'));
  const disposeCalculator=mountAdminCalculator($('adminCalculator'));
  const trips=mountTrips($('adminTrips'),{db,auth,role:'admin',onSummary:renderActive,sdk:{collection,doc,onSnapshot,orderBy,query,where,limit,runTransaction,serverTimestamp,getDocsFromServer,startAfter},onTrack:uid=>{location.hash='#find/'+encodeURIComponent(uid);}});

  const cleanupAccount=adminAccount(db,auth);
  const managedDrivers=mountProvisionDriver($('adminProvisionDriver'),{db,auth,
    rotateForm:$('adminRotateDriver'),renameForm:$('adminRenameDriver'),list:$('adminManagedList'),
    count:$('adminManagedCount'),editor:$('adminManagedEditor'),selectedTitle:$('adminManagedSelected'),selectionStatus:$('adminManagedStatus')});
  const managePanel=$('adminManagedDrivers'),addedPanel=$('adminManagedCredentials'),addPanel=$('adminAddDriverDisclosure');
  const showManaged=(which)=>{
    location.hash='#settings/profile';
    managePanel.open=true;
    addedPanel.open=which==='added';
    addPanel.open=which==='add';
    requestAnimationFrame(()=>{
      managePanel.scrollIntoView({block:'start'});
      if(which==='add')$('adminProvisionDriver').elements.namedItem('username').focus({preventScroll:true});
      else addedPanel.querySelector('summary').focus({preventScroll:true});
    });
  };
  $('homeAddDriver').onclick=()=>showManaged('add');
  $('openAddedDrivers').onclick=()=>showManaged('added');
  const clearManaged=()=>{managedDrivers.clearSelection();$('adminProvisionDriver').elements.namedItem('password').value='';addedPanel.open=false;addPanel.open=false;};
  managePanel.ontoggle=()=>{if(!managePanel.open)clearManaged();};
  addedPanel.ontoggle=()=>{if(addedPanel.open)addPanel.open=false;else managedDrivers.clearSelection();};
  addPanel.ontoggle=()=>{if(addPanel.open)addedPanel.open=false;else $('adminProvisionDriver').elements.namedItem('password').value='';};
  let wasProfile=false;
  const cleanupTeam=adminTeam(db,auth);
  const avatars=new Map();
  const profiles = new Map(),
    positions = new Map(),
    availability = new Map();
  let liveAssignments = new Map();
  let map,
    driverPins,
    firstFix = true,
    reportStop,
    reportGeneration=0, reportTrusted=false, auditClose=null,
    rows = [],
    destroyed = false;
  if(modern)trips.open();
  const accountActivity=mountDriverAdminAudit($('appSettings'),{
    auth,db,sdk:{collection,query,orderBy,startAfter,limit,getDocsFromServer},
    driverLabel:uid=>profiles.has(uid)?displayName(profiles.get(uid)):'',
  });
  accountActivity.open(auth.currentUser);
  const chat = mountChat($('driverChat'), {db,auth,role:'admin',onBack:()=>{chatId='';location.hash='chat';},onRead:(uid,id)=>chatPage.markRead(uid,id),sdk:{collection, doc, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp,Bytes,getDocFromServer}});
  let chatId = '';
  const readyNow = (uid) => navigator.onLine && approved(profiles.get(uid)) && recent(availability.get(uid));
  const isFind=()=>location.hash==='#drivers'||location.hash==='#find'||location.hash.startsWith('#find/');
  const driverDirectory=()=>['#drivers/list','#drivers/ready','#drivers/pending'].includes(location.hash);
  const focusedDriver=()=>[...profiles.keys()].find(uid=>location.hash==='#find/'+encodeURIComponent(uid));
  const openChat = (uid) => {
    const d = profiles.get(uid);
    if (!approved(d) || auth.currentUser?.uid === uid) return;
    const path='#chat/'+encodeURIComponent(uid);
    if(location.hash!==path){location.hash=path;return;}
    chatId = uid;
    chat.open(uid, {name:displayName(d), ready:readyNow(uid)});

  };
  const chatPage=mountAdminChatPage($('adminChatPage'),{adminUid:auth.currentUser.uid,displayName,isApproved:approved,isReady:readyNow,portrait:(uid,name)=>avatarImage(avatars.get(uid),name),onOpen:openChat});
  const alerts=mountChatNotifications($('chatAlerts'),{db,auth,role:'admin',controlsParent:settings.chatControls,sdk:{collection,doc,onSnapshot},
    canNotify:uid=>approved(profiles.get(uid)),onOpen:openChat,onInbox:e=>chatPage.setInbox(e)});
  permissionAlerts=alerts;
  if(modern)alerts.open(auth.currentUser.uid);
  const page = details(db, auth, changeAccess, removeDriver, openChat, modern);
  for(const [id,format] of [['contactsVcf','vcf'],['contactsCsv','csv']]) $(id).onclick=async()=>{const user=auth.currentUser,epoch=generation;if(!user?.emailVerified||!confirm('Download private driver contact details to this device?'))return;
    try{const role=await getDocFromServer(doc(db,'admins',user.uid));if(!role.exists()||auth.currentUser!==user||epoch!==generation||destroyed){return;}const n=downloadContacts(profiles,format);$('contactsStatus').textContent=n ? n+' contacts prepared for download.' : 'No driver contacts with valid numbers.';}
    catch{$('contactsStatus').textContent='Unable to verify access. Connect and try again.';}};
  let selectedId = '',
    loaded = false;
  const historyFor = (uid) => '#history/' + encodeURIComponent(uid);
  $('showHistory').onclick = () => (location.hash = 'history');
  $('showTrips').onclick=()=>{location.hash='trips';};
  function renderActive(confirmed) {
    if(destroyed)return;
    const next=new Map((confirmed||[]).map(({trip})=>[trip.driverUid,trip.status]));
    if(next.size!==liveAssignments.size||[...next].some(([uid,status])=>liveAssignments.get(uid)!==status)){
      liveAssignments=next;
      queueMicrotask(()=>{if(!destroyed)draw();});
    }
    const list=$('activeTrips');
    list.replaceChildren();
    for (const {trip} of confirmed.slice(0,3)) {
      const name=displayName(profiles.get(trip.driverUid));
      const link=element('a','','active-trip');
      link.href='#trips';
      const copy=element('div','');
      copy.append(element('strong',name),element('p',trip.pickup+' → '+trip.dropoff,'small'));
      link.append(avatarImage(avatars.get(trip.driverUid),name),copy,element('span',trip.status==='started'?'In progress':trip.status,'badge'));
      list.append(link);
    }
    if(!confirmed.length)list.textContent='No confirmed active trips to show.';
  }
  let collectionDay;
  function metricLink(href,title,label){const link=element('a','','metric-link');link.href=href;link.append(card(title,label));return link;}
  function watchCollections() {
    reportStop?.();
    collectionDay=today();
    const [start,end]=periodBounds(collectionDay,'day');
    const generation=++reportGeneration;
    const panel=$('dailyMoney'),meter=$('paidShare');
    panel.textContent='Loading…';
    meter.hidden=true;
    reportStop=onSnapshot(query(collection(db,'calculations'),where('createdAt','>=',start),where('createdAt','<',end)),{includeMetadataChanges:true},snap=>{
      if(destroyed||generation!==reportGeneration)return;
      let paid=0,pending=0;
      for(const doc of snap.docs){
        const row=doc.data();
        if(row.status==='paid')paid+=total(row.amounts);
        else pending+=total(row.amounts);
      }
      panel.replaceChildren(metricLink('#accounts/paid',money(paid),'Paid'),metricLink('#accounts/pending',money(pending),'Pending'));
      if(snap.metadata.fromCache)panel.append(element('small','Cached totals'));
      meter.hidden=!(paid+pending);
      meter.value=paid/(paid+pending||1);
    },()=>{if(!destroyed&&generation===reportGeneration){panel.textContent='Collections unavailable';meter.hidden=true;}});
  }
  function markMode(id,value){
    for(const b of $(id).children)b.setAttribute('aria-pressed',String(b.dataset.mode===value));
  }
  let mapMode='all',pendingMapUid='',locateUid='';
  $('mapModes').onclick=e=>{
    if(!e.target.dataset.mode)return;
    mapMode=e.target.dataset.mode;firstFix=true;draw();
  };
  let wasDirectory=false;
  function route() {
    if (!loaded && !isSettingsHash(location.hash) && location.hash.includes('/')) return;
    if(location.hash==='#profile')history.replaceState(null,'','#settings/profile');
    const historyUid = [...profiles.keys()].find((uid) => location.hash === historyFor(uid));
    const historyOpen = ['#accounts','#calculator','#history','#finance','#accounts/paid','#accounts/pending'].includes(location.hash) || !!historyUid;
    const profileOpen=location.hash==='#settings/profile', settingsOpen=location.hash==='#settings', accountOpen=profileOpen||settingsOpen, findOpen=isFind(),directoryOpen=driverDirectory();
    if(accountOpen)$('openSettings').setAttribute('aria-current','page');
    else {$('openSettings').removeAttribute('aria-current');settingsReturnHash=location.hash||'#home';}
    const chatUid=[...profiles.keys()].find(uid=>approved(profiles.get(uid))&&location.hash==='#chat/'+encodeURIComponent(uid));
    const calculatorOpen=historyOpen,bulkOpen=location.hash==='#bulk';
    const chatOpen=location.hash==='#chat'||location.hash.startsWith('#chat/');
    if(wasProfile&&!profileOpen){clearManaged();managePanel.open=false;}wasProfile=profileOpen;
    settings.showPage(settingsOpen);show('adminProfilePage',profileOpen);
    show('adminManagedDrivers',profileOpen);show('adminAccountSettings',profileOpen);show('adminTeam',profileOpen);show('adminProfileSession',profileOpen);
    for(const link of $('adminDock').querySelectorAll('a')){const tab=accountOpen?'':historyOpen?'#accounts':findOpen||chatOpen||directoryOpen?'#drivers':bulkOpen?'#bulk':'#home';if(link.getAttribute('href')===tab)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
    selectedId = [...profiles.keys()].find((uid) => location.hash === routeFor(uid)) || '';
    if (chatId && chatId !== chatUid) { chatId = ''; chat.close(); }
    show('overview', !historyOpen && !accountOpen && !chatOpen && !calculatorOpen && !bulkOpen);
    show('adminCalculator',calculatorOpen);show('adminBulk',bulkOpen);
    show('adminChatPage',chatOpen);
    show('driverSectionNav',findOpen||chatOpen||directoryOpen);for(const link of $('driverSectionNav').querySelectorAll('a')){if(link.hash===(chatOpen?'#chat':directoryOpen?'#drivers/list':'#drivers'))link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
    if(directoryOpen){$('driverReadiness').value=location.hash==='#drivers/ready'?'ready':location.hash==='#drivers/pending'?'pending':'all';$('search').value='';}
    else if(wasDirectory){$('driverReadiness').value='all';$('search').value='';}wasDirectory=directoryOpen;
    chatPage.render(profiles);
    const home=!selectedId&&!historyOpen&&!accountOpen&&!chatOpen&&!calculatorOpen&&!bulkOpen&&!findOpen&&!directoryOpen&&!['#trips','#manage'].includes(location.hash);
    show('homeSummary', home);
    const shortcuts=home?$('homeSummary').querySelector('.shortcuts'):$('overviewNav');
    shortcuts.append($('showHistory'),$('showTrips'));
    show('overviewNav', !selectedId&&!home&&!directoryOpen);
    window.scrollTo(0,0);
    mapMode='all';
    driverPins?.select('');
    if(findOpen)pendingMapUid=focusedDriver()||locateUid;
    else pendingMapUid=locateUid='';
    if(!findOpen)driverPins?.update([]);
    $('dailyMoney').replaceChildren();
    show('report', historyOpen);
    reportStop?.();
    reportStop = null;
    auditClose?.();auditClose=null;reportGeneration++;reportTrusted=false;
    rows = [];
    $('records').replaceChildren();
    $('totals').replaceChildren();
    if(accountOpen||chatOpen||calculatorOpen||bulkOpen){page.clear();$('dashboard').classList.remove('personal');}
    if(chatOpen&&chatUid)openChat(chatUid);
    if (historyOpen) {
      page.clear();
      $('backHistory').href = historyUid ? routeFor(historyUid) : '#home';
      $('backHistory').textContent = historyUid ? '‹ Driver details' : '‹ Home';
      $('driver').value = historyUid || '';
      $('driver').disabled = !!historyUid;
      $('financeFilters').open=false;
      $('basis').value = 'createdAt';$('financeSort').value='newest';$('financeSearch').value='';$('financeFilterStatus').value=location.hash==='#accounts/paid'?'paid':location.hash==='#accounts/pending'?'pending':'';
      $('period').value = historyUid ? 'all' : 'day';
      $('date').value = today();$('endDate').value=today();
      report();
    } else {
      if(home)watchCollections();
      firstFix = true;
      map?.invalidateSize();
      draw();
    }
    if(location.hash==='#trips')$('adminTrips').scrollIntoView({block:'start'});
    else if(historyOpen&&(historyUid||['#history','#finance','#accounts/paid','#accounts/pending'].includes(location.hash))) $('report').scrollIntoView({block:'start'});
    else if (location.hash !== '#home') window.scrollTo(0, 0);
  }
  const current = (uid) => readyNow(uid) && recent(positions.get(uid));
  const tripCurrent=uid=>current(uid)&&Date.now()-positions.get(uid)?.updatedAt?.toMillis?.()<120000&&positions.get(uid)?.accuracy<=100;
  const fail = (e) => {
    close();
    message('Dashboard unavailable. ' + e.code);
    show('refreshAccount', true);
  };
  function offerTripFor(uid){
    location.hash='trips';
    const field=$('adminTrips').querySelector('select[name=driver]');
    if(field){field.value=uid;const details=field.closest('details');if(details)details.open=true;}
  }
  function setupMap() {
    if (destroyed || map) return;
    if (!window.L && document.readyState !== 'complete') {
      window.addEventListener('load', setupMap, { once: true });
      return;
    }
    if (!window.L) {
      $('map').textContent = 'Map unavailable. Check your connection and reload.';
      return;
    }
    map = L.map('map').setView([10.4, 76.4], 7);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    })
      .on('tileerror', () => ($('mapStatus').textContent = 'Some map tiles could not load.'))
      .addTo(map);
    driverPins = mountDriverPins({
      L,map,sheet:$('mapSelection'),avatar:avatarImage,
      onOffer:offerTripFor,
      onMessage:uid=>openChat(uid),
    });
    draw();
  }
  async function checkNoTrip(uid){
    if((await getDocFromServer(doc(db,'tripAssignments',uid))).exists())throw Error('This driver has an active trip. Cancel or complete the trip before changing access.');
  }
  async function changeAccess(uid, driver) {
    if (!modern || driver.status === 'deleted') return;
    const blocking = enabled(driver.status);
    if(blocking)await checkNoTrip(uid);
    if (!confirm((blocking ? 'Block ' : 'Unblock ') + displayName(driver) + '?')) return;
    const status = blocking ? 'blocked' : approved({...driver,status:'approved'}) ? 'approved' : 'pending';
    const batch = writeBatch(db);
    batch.update(doc(db,'drivers',uid),queueDriverAdminEvent(batch,{
      db,sdk:{doc,collection,serverTimestamp},driverUid:uid,adminUid:auth.currentUser?.uid,action:blocking?'blocked':'unblocked',
    },{status}));
    if (blocking) {
      batch.delete(doc(db, 'locations', uid));
      batch.delete(doc(db, 'availability', uid));
    }
    return batch.commit();
  }
  async function removeDriver(uid, driver) {
    if(!modern)return;
    await checkNoTrip(uid);
    if (!confirm('Remove '+displayName(driver)+'? This removes profile details and licence photos, and disables app access. Accounting records remain.')) return;
    if (prompt('Type DELETE to confirm profile removal.') !== 'DELETE') return;
    const batch = writeBatch(db);
    batch.set(doc(db,'drivers',uid),queueDriverAdminEvent(batch,{
      db,sdk:{doc,collection,serverTimestamp},driverUid:uid,adminUid:auth.currentUser?.uid,action:'deleted',
    },{status:'deleted',deletedAt:serverTimestamp()}));
    if(driver.adminProvisioned===true && driver.username)batch.delete(doc(db,'provisionedLogins',driver.username));
    batch.delete(doc(db, 'drivers', uid, 'private', 'identity'));
    batch.delete(doc(db, 'drivers', uid, 'private', 'supplemental'));
    batch.delete(doc(db, 'driverAvatars', uid));
    batch.delete(doc(db, 'chatInbox', uid));
    batch.delete(doc(db, 'locations', uid));
    batch.delete(doc(db, 'availability', uid));
    await batch.commit();
    location.hash = 'home';
  }
  function draw() {
    const expanded=new Set([...$('drivers').querySelectorAll('details[open]')].map(el=>el.parentElement.querySelector('a').hash));
    trips.setDrivers([...profiles.entries()].filter(([uid,d])=>uid!==auth.currentUser?.uid&&approved(d)).map(([uid,d])=>({uid,name:displayName(d),ready:readyNow(uid)})));
    trips.setTracking([...positions.entries()].map(([uid,p])=>[uid,{...p,live:tripCurrent(uid)}]));
    if (chatId && !approved(profiles.get(chatId))) { chat.close(); chatId = ''; location.hash='chat'; }
    if (chatId) chat.setReady(readyNow(chatId));
    chatPage.render(profiles);
    if (!$('report').hidden || isSettingsHash(location.hash)||location.hash==='#calculator'||location.hash==='#bulk'||location.hash.startsWith('#chat')) return;
    page.draw(selectedId, profiles.get(selectedId), positions.get(selectedId), readyNow(selectedId),avatars.get(selectedId));
    const findOpen=isFind();
    const tripOpen=location.hash==='#trips',focus=focusedDriver();
    show('findPanel',findOpen);show('allDriverMap',!!focus);show('fleet',!findOpen&&!selectedId&&!tripOpen);show('tripPanel',tripOpen&&!selectedId);
    if(findOpen)map?.invalidateSize();
    markMode('mapModes',mapMode);
    $('mapModes').hidden=!!focus;
    const active = [...profiles.keys()].filter(current);
    const search=$('search').value,filter=$('driverReadiness').value;
    const states=new Map([...profiles].map(([uid,d])=>[uid,driverBucket(d,approved(d),readyNow(uid),navigator.onLine?liveAssignments.get(uid):null)]));
    $('stats').replaceChildren(
      metricLink('#drivers/ready',findOpen?[...profiles.keys()].filter(readyNow).length:[...states.values()].filter(s=>s==='ready').length,'Ready for trip'),
      findOpen?card(active.length,'Sharing location'):metricLink('#drivers/pending',[...states.values()].filter(s=>s==='pending').length,'Pending review'),
    );
    $('drivers').replaceChildren();
    const bounds = [],mapRows=[];
    const directory=findOpen||selectedId?[...profiles]:[...profiles].sort(([ua,a],[ub,b])=>driverBucketOrder(states.get(ua))-driverBucketOrder(states.get(ub))||displayName(a).localeCompare(displayName(b)));
    for (const [uid, d] of directory) {
      if(findOpen&&((focus&&uid!==focus)||(!focus&&mapMode==='ready'&&!readyNow(uid))))continue;
      const state=states.get(uid);
      if(!findOpen && (selectedId?uid!==selectedId:(filter!=='all'&&filter!==state)||!matchesDriver(d,displayName(d),search)))continue;
      const pos = positions.get(uid),
        live = focus?tripCurrent(uid):current(uid),
        blocked = !enabled(d.status);
      const label=driverBucketLabel(state);
      const item = card(
        displayName(d),
        [d.username && '@' + d.username, d.phone].filter(Boolean).join(' · ') || 'Profile incomplete',
        pos ? 'Last GPS · ' + stamp(pos.updatedAt) + ' IST' : 'No shared location',
      );
      const link = element('a', displayName(d), 'driverLink');
      link.href = routeFor(uid);
      item.querySelector('strong').replaceChildren(link);
      item.prepend(element('span', label, 'badge ' + state));
      item.prepend(avatarImage(avatars.get(uid),displayName(d)));
      if(modern && uid!==auth.currentUser.uid){
        if(!approved(d)&&d.profileComplete&&!blocked)action(item,'Review and approve',()=>{location.hash=routeFor(uid);});
        action(item,d.profileLocked?'Unlock profile edits':'Lock profile edits',async()=>{if(confirm((d.profileLocked?'Unlock':'Lock')+' profile editing for this driver?'))await setDriverProfileLock(db,{doc,collection,serverTimestamp,writeBatch},auth.currentUser?.uid,uid,!d.profileLocked);});
      }
      action(item, 'History', () => (location.hash = historyFor(uid)));
      if (modern && uid !== auth.currentUser.uid)
        action(item, blocked ? 'Unblock' : 'Block', () => changeAccess(uid, d));
      if (readyNow(uid) && uid !== auth.currentUser.uid) action(item, 'Message', () => {
        openChat(uid);
      });
      const hasPoint=pos && Number.isFinite(pos.latitude) && Math.abs(pos.latitude)<=90 &&
        Number.isFinite(pos.longitude) && Math.abs(pos.longitude)<=180;
      if (hasPoint && !blocked && approved(d) && map && findOpen) {
        const point=[pos.latitude,pos.longitude];
        bounds.push(point);
        mapRows.push({
          uid,point,live,name:displayName(d),username:d.username,photo:avatars.get(uid),
          time:stamp(pos.updatedAt)+' IST',accuracy:pos.accuracy,
          canOffer:uid!==auth.currentUser.uid,canMessage:uid!==auth.currentUser.uid,
        });
        action(item,'Locate',()=>{
          $('map').scrollIntoView({block:'center'});
          map.setView(point,16);
          driverPins.select(uid);
        });
      }
      if(hasPoint && !blocked && approved(d) && !findOpen)action(item,'Find on map',()=>{
        locateUid=uid;
        location.hash='find';
      });
      const more=element('details','','row-actions');
      more.open=expanded.has(link.hash);
      more.append(element('summary','Driver actions'));
      more.append(...item.querySelectorAll('button'));
      item.append(more);
      if (modern && state==='ready' && uid!==auth.currentUser.uid) action(item,'Assign trip',()=>offerTripFor(uid));
      $('drivers').append(item);
    }
    if (!$('drivers').childElementCount) $('drivers').textContent = 'No matching drivers.';
    driverPins?.update(mapRows);
    if (!bounds.length) firstFix = true;
    if (map && bounds.length && firstFix) {
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: focus?16:14 });
      firstFix = false;
    }
    if(pendingMapUid){
      const row=mapRows.find(r=>r.uid===pendingMapUid);
      if(row && driverPins?.select(row.uid)){
        if(locateUid===row.uid){map.setView(row.point,16);locateUid='';}
        pendingMapUid='';
      }
    }
    $('mapStatus').textContent = !navigator.onLine
      ? 'Offline. Showing last received updates.'
      : bounds.length
        ? (focus?displayName(profiles.get(focus))+' · '+(tripCurrent(focus)?'Location live':'Last seen · GPS stale') : bounds.length + ' shared positions · Grey markers are stale')+' · IST'
        : focus?'No GPS available for this driver. Contact driver.':'No shared positions to show.';
  }
  const visibleReportRows=()=>matchFinanceRows(rows,profiles,displayName,$('financeFilterStatus').value,$('financeSearch').value);
  function financeFilterSummary(){
    const picked=id=>$(id).selectedOptions[0]?.textContent;
    $('financeFilterSummary').textContent=[picked('period'),picked('basis'),$('financeFilterStatus').value&&picked('financeFilterStatus'),$('driver').value&&picked('driver')?.split(' · ')[0]].filter(Boolean).join(' · ');
  }
  function drawReport() {
    const sums = { paid: 0, pending: 0 }, visible=visibleReportRows();
    for(const r of visible)sums[r.status==='paid'?'paid':'pending']+=total(r.amounts);
    drawFinanceList($('records'),visible,{
      field:$('basis').value,sort:$('financeSort').value,profiles,displayName,
      avatar:(uid,name)=>avatarImage(avatars.get(uid),name),
      empty:rows.length?'No transactions match your filters.':'No transactions for this selection.',
      renderActions(item,r,amount,paid,name){
      if (r.uid !== auth.currentUser.uid && reportTrusted && navigator.onLine)
        action(item, paid ? 'Mark pending' : 'Mark paid', () => {
          if (
            !confirm(
              (paid ? 'Revert to pending for ' : 'Confirm payment received from ') +
                name +
                ' · ' +
                money(amount) +
                '?',
            )
          )
            return;
          const actor=auth.currentUser, reportRun=reportGeneration;
          const note=paid?prompt('Why are you reversing this payment? (3–250 characters)'):'';
          if(note===null)return;
          return recordPayment(db,{doc,collection,runTransaction,serverTimestamp,deleteField},r,actor.uid,note,()=>!destroyed&&auth.currentUser===actor&&reportRun===reportGeneration).catch(error=>{
            if(!destroyed&&reportRun===reportGeneration)$('financeStatus').textContent=error.code?'Could not update payment. Reconnect and try again.':error.message;
          });
        });
      if(reportTrusted&&navigator.onLine)action(item,'Payment audit / receipt',()=>{auditClose?.();const actor=auth.currentUser,rev=reportGeneration;auditClose=showPaymentAudit(item,{db,sdk:{collection,query,where,getDocsFromServer},row:r,stillCurrent:()=>!destroyed&&auth.currentUser===actor&&rev===reportGeneration});});
      },
    });
    $('totals').replaceChildren(card(money(sums.paid), 'Paid'), card(money(sums.pending), 'Pending'));
    $('financeStatus').textContent = !reportTrusted || !navigator.onLine ? 'Showing cached history. Reconnect to update payments or export.' : '';
    $('export').disabled = !reportTrusted || !navigator.onLine || !visible.length || rows.some((r) => r.saving);
  }
  function report() {
    reportStop?.();
    auditClose?.();auditClose=null;const currentReport=++reportGeneration; reportTrusted=false;
    rows = [];
    $('financeStatus').textContent='';
    $('records').textContent = 'Loading…';
    $('totals').replaceChildren();
    $('export').disabled = true;
    const period = $('period').value,
      date = $('date').value,
      uid = $('driver').value;
    const field = $('basis').value;
    financeFilterSummary();
    show('dateLabel', period !== 'all');show('endDateLabel',period==='custom');
    $('dateLabel').firstChild.textContent=period==='custom'?'From (IST)':period==='month'?'Month (IST)':'Date in India';
    $('export').textContent=uid?'Driver Excel (.xlsx)':'All drivers Excel (.xlsx)';
    const constraints = [];
    $('range').textContent = 'All dates';
    if (period !== 'all') {
      if (!date) {
        $('records').textContent = 'Choose a valid date.';
        return;
      }
      const bounds=period==='custom'?rangeBounds(date,$('endDate').value):periodBounds(date,period);
      if(!bounds){$('records').textContent='Choose a valid start and end date.';return;}
      const [start,end]=bounds;
      constraints.push(where(field, '>=', start), where(field, '<', end));
      $('range').textContent = period === 'custom' ? date+' to '+$('endDate').value : period === 'day' ? date : date.slice(0,7);
    } else if (uid) constraints.push(where('uid', '==', uid));
    // One indexed date range for the fleet. Filter the selected driver locally
    // to avoid requiring a composite index for daily and monthly reports.
    reportStop = onSnapshot(
      query(collection(db, 'calculations'), ...constraints),
      { includeMetadataChanges: true },
      (snap) => {
        if(destroyed||reportGeneration!==currentReport)return;
        reportTrusted=!snap.metadata.fromCache&&!snap.metadata.hasPendingWrites;
        rows = snap.docs
          .map((d) => ({
            ...d.data({ serverTimestamps: 'estimate' }),
            id: d.id,
            saving: d.metadata.hasPendingWrites,
          }))
          .filter((r) => r[field] && (!uid || uid === r.uid))
          ;
        sortReport();
        drawReport();
      },
      (e)=>{if(destroyed||reportGeneration!==currentReport)return;reportTrusted=false;rows=[];$('records').textContent='Could not load transaction history. Change the filter or reconnect and try again.';$('totals').replaceChildren();$('financeStatus').textContent='';$('export').disabled=true;},
    );
  }
  function sortReport(){
    const field=$('basis').value, sort=$('financeSort').value;
    const newest=(a,b)=>b[field].toMillis()-a[field].toMillis();
    rows.sort(sort==='oldest'?(a,b)=>newest(b,a):sort==='largest'?(a,b)=>total(b.amounts)-total(a.amounts)||newest(a,b):newest);
  }
  $('financeSort').onchange=()=>{if(!rows.length)return;sortReport();drawReport();};
  $('financeSearch').oninput=()=>{if(rows.length)drawReport();};
  $('financeFilterStatus').onchange=()=>{financeFilterSummary();if(rows.length)drawReport();};
  $('export').onclick = async () => {
    if(!reportTrusted||!navigator.onLine||!rows.length||rows.some(r=>r.saving))return;
    const user=auth.currentUser,epoch=reportGeneration;
    try{if(!user?.emailVerified||!(await getDocFromServer(doc(db,'admins',user.uid))).exists()||destroyed||auth.currentUser!==user||epoch!==reportGeneration||!reportTrusted)return;}catch{if(!destroyed)$('financeStatus').textContent='Could not verify administrator access. Reconnect and retry.';return;}
    const visible=visibleReportRows();
    if(!visible.length||!navigator.onLine||rows.some(r=>r.saving))return;
    const blob = workbook(visible, profiles, $('range').textContent);
    const a = document.createElement('a');
    a.download =
      'CD-' +
      ($('basis').value === 'paidAt' ? 'Payments' : 'Calculations') +
      '-' +
      ($('driver').value?('Driver-'+displayName(profiles.get($('driver').value)).replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,60)+'-'):'Fleet-') + $('range').textContent +
      '.xlsx';
    a.href = URL.createObjectURL(blob);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
  $('date').value = today();
  $('search').oninput = () => {
    firstFix = true;
    draw();
  };
  for (const id of ['date', 'endDate', 'period', 'driver', 'basis']) $(id).onchange = report;
  const driverStop = onSnapshot(
    collection(db, 'drivers'),
    {includeMetadataChanges:true},
    (snap) => {
      if(destroyed||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
      const selected = $('driver').value;
      $('driver').replaceChildren(new Option('All drivers', ''));
      profiles.clear();
      for (const d of snap.docs.sort((a, b) =>
        displayName(a.data()).localeCompare(displayName(b.data())),
      )) {
        const driver = d.data();
        if (driver.status === 'deleted' || driver.status === 'guest') continue;
        profiles.set(d.id, driver);
        $('driver').add(
          new Option([displayName(driver), driver.phone].filter(Boolean).join(' · '), d.id),
        );
      }
      managedDrivers.renderAccounts(profiles);
      $('driver').value = selected;
      // A deleted driver must not silently switch this report to the entire fleet.
      if(selected&&!profiles.has(selected)&&loaded&&!$('report').hidden){
        if(location.hash.startsWith('#history/')){location.hash='history';return;}
        $('driver').value='';report();
      }
      if (!loaded) {
        loaded = true;
        return route();
      }
      draw();
      if (rows.length) drawReport();
    },
    fail,
  );
  const avatarStop = modern ? onSnapshot(collection(db,'driverAvatars'),{includeMetadataChanges:true},snap=>{
    if(destroyed||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
    for(const url of avatars.values())URL.revokeObjectURL(url);
    avatars.clear();
    for(const avatar of snap.docs){
      const bytes=avatar.data()?.photo;
      if(bytes?.toUint8Array) avatars.set(avatar.id,URL.createObjectURL(new Blob([bytes.toUint8Array()],{type:'image/jpeg'})));
    }
    draw();
    if(rows.length&&!$('report').hidden)drawReport();
  },()=>{}) : null;
  const locationStop = onSnapshot(
    collection(db, 'locations'), {includeMetadataChanges:true},
    (snap) => {
      if(destroyed)return;
      positions.clear();
      if(!snap.metadata.fromCache)snap.forEach((d) => positions.set(d.id, d.data()));
      draw();
    },
    fail,
  );
  const availabilityStop = modern ? onSnapshot(
    collection(db, 'availability'), {includeMetadataChanges:true}, (snap) => {
      availability.clear();
      if (!snap.metadata.fromCache) snap.forEach(d => availability.set(d.id,d.data()));
      draw();
    }, fail) : null;
  $('driverReadiness').onchange=draw;
  setupMap();
  window.addEventListener('hashchange', route);
  if(isSettingsHash(location.hash))route();
  function connectionChanged(){draw();if(!$('report').hidden&&rows.length)drawReport();}
  window.addEventListener('online', connectionChanged);
  window.addEventListener('offline', connectionChanged);
  const timer = setInterval(()=>{
    if(!$('homeSummary').hidden && today()!==collectionDay)watchCollections();
    draw();
  }, 30000);
  return () => {
    destroyed = true;bulk.close();show('adminBulk',false);show('driverSectionNav',false);accountActivity.dispose();disposeCalculator();show('adminCalculator',false);auditClose?.();auditClose=null;
    driverStop();
    trips.close();
    locationStop();
    availabilityStop?.();
    chat.dispose();chatPage.dispose();
    alerts.dispose();permissionAlerts=null;
    cleanupAccount();
    managedDrivers.close();
    $('homeAddDriver').onclick=$('openAddedDrivers').onclick=null;
    managePanel.ontoggle=addedPanel.ontoggle=addPanel.ontoggle=null;
    managePanel.open=addedPanel.open=addPanel.open=false;
    show('adminManagedDrivers',false);show('adminProfilePage',false);settings.showPage(false);
    show('contactExports',false);$('contactsStatus').textContent='';$('contactsVcf').onclick=$('contactsCsv').onclick=null;
    cleanupTeam();
    $('driverReadiness').onchange=null;
    avatarStop?.();
    for(const url of avatars.values())URL.revokeObjectURL(url);
    avatars.clear();
    reportStop?.();
    $('financeSort').onchange=$('financeSearch').oninput=$('financeFilterStatus').onchange=null;
    clearInterval(timer);
    window.removeEventListener('hashchange', route);
    page.clear();
    $('showHistory').onclick = null;
    $('showTrips').onclick = null;
    show('report', false);
    show('overview', true);
    show('adminTeam',false);
    $('driver').disabled = false;
    window.removeEventListener('online', connectionChanged);
    window.removeEventListener('offline', connectionChanged);
    driverPins?.close();
    map?.remove();
    $('mapModes').onclick=null;
    for (const id of ['activeTrips','mapSelection','dailyMoney','drivers', 'records', 'totals', 'stats', 'driver', 'map', 'mapStatus'])
      $(id).replaceChildren();
    $('driver').add(new Option('All drivers', ''));
    $('search').value = '';
    $('period').value = 'month';
    $('export').onclick = $('search').oninput = null;
    for (const id of ['date', 'endDate', 'period', 'driver', 'basis']) $(id).onchange = null;
  };
}
