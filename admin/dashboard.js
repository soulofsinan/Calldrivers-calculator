import {mountAppSettings} from '../app-settings.js?v=2.6.0';
import { rangeBounds,overviewBounds,renderOverview,downloadContacts } from './overview.js?v=2.6.0';
import { mountChatNotifications } from '../chat-notifications.js?v=2.6.0';
import {adminAccount,adminEmail,acceptAdminInvite,adminTeam} from './account.js?v=2.6.0';
import { mountChat } from '../chat.js?v=2.6.0';
import { workbook } from './excel.js?v=2.6.0';
import { details, displayName, routeFor, avatarImage } from './details.js?v=2.6.0';
import {
  connect,
  createUserWithEmailAndPassword, sendEmailVerification, getDocFromServer,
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
  writeBatch,
} from '../firebase.js?v=2.6.0';
import { $, show, setup, message, card, action, element } from '../session.js?v=2.6.0';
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
} from '../model.js?v=2.6.0';

const { auth, db } = connect('CD Admin');
let permissionAlerts;
const settings=mountAppSettings({app:'admin',requestNotifications:()=>permissionAlerts?.requestPermission(),enableSound:()=>permissionAlerts?.enableSound()});
settings.setAccess(false);
$('appSettings').append($('contactExports'));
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
  settings.setAccess(false);show('contactExports',false);
  $('account').insertBefore($('sessionUI'),sessionHome);show('adminProfileSession',false);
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
        dispose = dashboard(modern);
        $('adminProfileSession').append($('sessionUI'));
        settings.setAccess(true);show('contactExports',true);settings.showPermissions(user.uid);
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
setup(auth, { open, close, resolveEmail:adminEmail, displaySessionName:()=> 'Administrator', register:async(email,password)=>{if(password.length<10)throw Error('Use at least 10 characters.');const {user}=await createUserWithEmailAndPassword(auth,email.trim().toLowerCase(),password);await sendEmailVerification(user);}, themeKey: 'cd-admin-theme' });

$('adminAcceptInvite').onclick=()=>{const input=$('email'), register=input.type!=='email';input.type=register?'email':'text';input.value='';$('password').minLength=register?10:1;$('authSubmit').textContent=register?'Create invited account':'Sign in';$('adminAcceptInvite').textContent=register?'Back to sign in':'Accept admin invitation';$('loginTitle').textContent=register?'Accept admin invitation':'Administrator login';$('forgot').hidden=register;};
function dashboard(modern) {
  const cleanupAccount=adminAccount(db,auth);
  const cleanupTeam=adminTeam(db,auth);
  const avatars=new Map();
  const profiles = new Map(),
    positions = new Map(),
    availability = new Map();
  let map,
    markers,
    firstFix = true,
    reportStop,
    rows = [],
    destroyed = false;
  const chat = mountChat($('driverChat'), {db,auth,role:'admin',onBack:()=>{chatId='';},sdk:{collection, doc, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp}});
  let chatId = '';
  const readyNow = (uid) => navigator.onLine && approved(profiles.get(uid)) && recent(availability.get(uid));
  const openChat = (uid) => {
    const d = profiles.get(uid);
    if (!approved(d) || auth.currentUser?.uid === uid) return;
    chatId = uid;
    chat.open(uid, {name:displayName(d), ready:readyNow(uid)});

  };
  const alerts=mountChatNotifications($('chatAlerts'),{db,auth,role:'admin',controlsParent:settings.chatControls,sdk:{collection,doc,onSnapshot},
    canNotify:uid=>approved(profiles.get(uid)),onOpen:uid=>{location.hash=routeFor(uid);openChat(uid);}});
  permissionAlerts=alerts;
  if(modern)alerts.open(auth.currentUser.uid);
  const page = details(db, auth, changeAccess, removeDriver, openChat, modern);
  let insightsStop, insightsRows=[], insightsLoading=false, insightsError=false, insightsEpoch=0;
  const isOverview=()=>!location.hash||location.hash==='#overview';
  const paintInsights=()=>{if(isOverview())renderOverview($('overviewInsights'),profiles,readyNow,insightsRows,{loading:insightsLoading,error:insightsError});};
  function subscribeInsights(){
    const version=++insightsEpoch;insightsStop?.();insightsStop=null;insightsRows=[];insightsError=false;insightsLoading=isOverview();paintInsights();if(!isOverview())return;
    const [a,z]=overviewBounds();insightsStop=onSnapshot(query(collection(db,'calculations'),where('createdAt','>=',a),where('createdAt','<',z)),{includeMetadataChanges:true},snap=>{if(snap.metadata.fromCache||version!==insightsEpoch)return;insightsRows=snap.docs.filter(d=>!d.metadata.hasPendingWrites).map(d=>d.data());insightsLoading=false;paintInsights();},()=>{if(version===insightsEpoch){insightsLoading=false;insightsError=true;paintInsights();}});
  }
  for(const [id,format] of [['contactsVcf','vcf'],['contactsCsv','csv']]) $(id).onclick=async()=>{const user=auth.currentUser,epoch=generation;if(!user?.emailVerified||!confirm('Download private driver contact details to this device?'))return;
    try{const role=await getDocFromServer(doc(db,'admins',user.uid));if(!role.exists()||auth.currentUser!==user||epoch!==generation||destroyed){return;}const n=downloadContacts(profiles,format);$('contactsStatus').textContent=n ? n+' contacts prepared for download.' : 'No driver contacts with valid numbers.';}
    catch{$('contactsStatus').textContent='Unable to verify access. Connect and try again.';}};
  let selectedId = '',
    loaded = false;
  const historyFor = (uid) => '#history/' + encodeURIComponent(uid);
  $('showHistory').onclick = () => (location.hash = 'history');
  function route() {
    if (!loaded) return;
    const historyUid = [...profiles.keys()].find((uid) => location.hash === historyFor(uid));
    const historyOpen = location.hash === '#history' || !!historyUid;
    const profileOpen=location.hash==='#profile', findOpen=location.hash==='#find';
    show('adminAccountSettings',profileOpen);show('adminTeam',profileOpen);show('adminProfileSession',profileOpen);show('overviewInsights',isOverview());subscribeInsights();
    if(profileOpen) $('adminAccountSettings').open=true;
    for(const link of $('adminDock').querySelectorAll('a')){const tab=historyOpen?'#history':profileOpen?'#profile':findOpen?'#find':isOverview()?'#overview':'#drivers';if(link.getAttribute('href')===tab)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
    selectedId = [...profiles.keys()].find((uid) => location.hash === routeFor(uid)) || '';
    if (chatId && chatId !== selectedId) { chatId = ''; chat.close(); }
    show('overview', !historyOpen && !profileOpen && !isOverview());
    show('overviewNav', !selectedId);
    $('overviewNav').querySelector('h2').textContent=findOpen?'Driver locations':'Manage drivers';
    show('report', historyOpen);
    reportStop?.();
    reportStop = null;
    rows = [];
    $('records').replaceChildren();
    $('totals').replaceChildren();
    if(profileOpen||isOverview()){page.clear();$('dashboard').classList.remove('personal');}
    if (historyOpen) {
      page.clear();
      $('backHistory').href = historyUid ? routeFor(historyUid) : '#overview';
      $('backHistory').textContent = historyUid ? '‹ Driver details' : '‹ Dashboard';
      $('driver').value = historyUid || '';
      $('driver').disabled = !!historyUid;
      $('basis').value = 'createdAt';
      $('period').value = historyUid ? 'all' : 'day';
      $('date').value = today();$('endDate').value=today();
      report();
    } else {
      firstFix = true;
      map?.invalidateSize();
      draw();
    }
    if (location.hash !== '#drivers') window.scrollTo(0, 0);
  }
  const current = (uid) => readyNow(uid) && recent(positions.get(uid));
  const fail = (e) => {
    close();
    message('Dashboard unavailable. ' + e.code);
    show('refreshAccount', true);
  };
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
    markers = L.layerGroup().addTo(map);
    draw();
  }
  function changeAccess(uid, driver) {
    if (!modern || driver.status === 'deleted') return;
    const blocking = enabled(driver.status);
    if (!confirm((blocking ? 'Block ' : 'Unblock ') + displayName(driver) + '?')) return;
    const status = blocking ? 'blocked' : approved({...driver,status:'approved'}) ? 'approved' : 'pending';
    const batch = writeBatch(db);
    batch.update(doc(db, 'drivers', uid), { status });
    if (blocking) {
      batch.delete(doc(db, 'locations', uid));
      batch.delete(doc(db, 'availability', uid));
    }
    return batch.commit();
  }
  async function removeDriver(uid, driver) {
    if (!modern || !confirm('Remove '+displayName(driver)+'? This removes profile details and licence photos, and disables app access. Accounting records remain.')) return;
    if (prompt('Type DELETE to confirm profile removal.') !== 'DELETE') return;
    const batch = writeBatch(db);
    batch.set(doc(db, 'drivers', uid), { status:'deleted', deletedAt:serverTimestamp() });
    batch.delete(doc(db, 'drivers', uid, 'private', 'identity'));
    batch.delete(doc(db, 'drivers', uid, 'private', 'supplemental'));
    batch.delete(doc(db, 'driverAvatars', uid));
    batch.delete(doc(db, 'chatInbox', uid));
    batch.delete(doc(db, 'locations', uid));
    batch.delete(doc(db, 'availability', uid));
    await batch.commit();
    location.hash = 'overview';
  }
  function draw() {
    if(isOverview()){paintInsights();return;}
    if (!$('report').hidden || location.hash==='#profile') return;
    if (chatId && !approved(profiles.get(chatId))) { chat.close(); chatId = ''; }
    if (chatId) chat.setReady(readyNow(chatId));
    page.draw(selectedId, profiles.get(selectedId), positions.get(selectedId), readyNow(selectedId),avatars.get(selectedId));
    const findOpen=location.hash==='#find';
    show('findPanel',findOpen);show('fleet',!findOpen&&!selectedId);
    if(findOpen)map?.invalidateSize();
    const active = [...profiles.keys()].filter(current);
    $('stats').replaceChildren(
      card(profiles.size, 'Registered drivers'),
      card([...profiles.keys()].filter(readyNow).length, 'Ready for trip'),
      card(active.length, 'Sharing location'),
    );
    const search = $('search').value.trim().toLowerCase();
    const digits = search.replace(/[\s()+-]/g, '');
    $('drivers').replaceChildren();
    markers?.clearLayers();
    const bounds = [];
    for (const [uid, d] of profiles) {
      const filter=$('driverReadiness').value;
      if(!findOpen && !selectedId && ((filter==='ready'&&!readyNow(uid))||(filter==='offline'&&readyNow(uid))))continue;
      if (!findOpen && (
        selectedId
          ? uid !== selectedId
          : !displayName(d).toLowerCase().includes(search) &&
            !d.username?.includes(search) &&
            !(digits && d.phone?.includes(digits))
      ))
        continue;
      const pos = positions.get(uid),
        live = current(uid),
        blocked = !enabled(d.status);
      const label = blocked ? 'Blocked' : !approved(d) ? 'Awaiting review' : readyNow(uid) ? 'Ready for trip' : 'Off duty or offline';
      const item = card(
        displayName(d),
        [d.username && '@' + d.username, d.phone].filter(Boolean).join(' · ') || 'Profile incomplete',
        pos ? 'Last GPS · ' + stamp(pos.updatedAt) + ' IST' : 'No shared location',
      );
      const link = element('a', displayName(d), 'driverLink');
      link.href = routeFor(uid);
      item.querySelector('strong').replaceChildren(link);
      item.prepend(element('span', label, 'badge ' + label));
      item.prepend(avatarImage(avatars.get(uid),displayName(d)));
      action(item, 'History', () => (location.hash = historyFor(uid)));
      if (modern && uid !== auth.currentUser.uid)
        action(item, blocked ? 'Unblock' : 'Block', () => changeAccess(uid, d));
      if (readyNow(uid) && uid !== auth.currentUser.uid) action(item, 'Message', () => {
        location.hash = routeFor(uid);
        openChat(uid);
      });
      if (pos && !blocked && approved(d) && map && findOpen) {
        const point = [pos.latitude, pos.longitude];
        bounds.push(point);
        const content = element('div', '');
        content.append(
          element('strong', displayName(d)),
          element('p', d.phone || ''),
          element('p', stamp(pos.updatedAt) + ' IST · ±' + Math.round(pos.accuracy) + ' m'),
        );
        const badge=element('div', '', 'map-driver'+(live?'':' stale'));
        badge.append(avatarImage(avatars.get(uid),displayName(d)));
        badge.append(element('strong',displayName(d)));
        if(!live)badge.append(element('small','Last seen '+stamp(pos.updatedAt)+' IST'));
        const pin=L.marker(point,{icon:L.divIcon({className:'driver-pin',html:badge,iconSize:null})})
          .bindPopup(content)
          .addTo(markers);
        action(item, 'Locate', () => {
          $('map').scrollIntoView({ block: 'center' });
          map.setView(point, 16);
          pin.openPopup();
        });
      }
      if(pos && !blocked && approved(d) && !findOpen) action(item,'Find on map',()=>{location.hash='find';});
      $('drivers').append(item);
    }
    if (!$('drivers').childElementCount) $('drivers').textContent = 'No matching drivers.';
    if (!bounds.length) firstFix = true;
    if (map && bounds.length && firstFix) {
      map.fitBounds(bounds, { padding: [28, 28], maxZoom: 14 });
      firstFix = false;
    }
    $('mapStatus').textContent = !navigator.onLine
      ? 'Offline. Showing last received updates.'
      : bounds.length
        ? bounds.length + ' shared positions · Grey markers are stale · IST'
        : 'No shared positions to show.';
  }
  function drawReport() {
    const sums = { paid: 0, pending: 0 };
    const list = $('records');
    list.replaceChildren();
    for (const r of rows) {
      const amount = total(r.amounts),
        paid = r.status === 'paid';
      sums[paid ? 'paid' : 'pending'] += amount;
      const driver = profiles.get(r.uid);
      const name = displayName(driver);
      const item = card(
        money(amount),
        name + ' · ' + stamp(r.createdAt),
        r.amounts.map(money).join(' + '),
        [driver?.username && '@' + driver.username, reference(r.number)].filter(Boolean).join(' · '),
        ...(paid && r.paidAt ? ['Marked paid · ' + stamp(r.paidAt) + ' IST'] : []),
      );
      item.prepend(element('span', paid ? 'Paid' : 'Pending', 'badge ' + r.status));
      if (r.uid !== auth.currentUser.uid)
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
          return updateDoc(doc(db, 'calculations', r.id), {
            status: paid ? 'pending' : 'paid',
            ...(modern ? { paidAt: paid ? deleteField() : serverTimestamp() } : {}),
          });
        });
      list.append(item);
    }
    if (!rows.length) list.textContent = 'No calculations for this selection.';
    $('totals').replaceChildren(card(money(sums.paid), 'Paid'), card(money(sums.pending), 'Pending'));
    $('export').disabled = !rows.length || rows.some((r) => r.saving);
  }
  function report() {
    reportStop?.();
    rows = [];
    $('records').textContent = 'Loading…';
    $('totals').replaceChildren();
    $('export').disabled = true;
    const period = $('period').value,
      date = $('date').value,
      uid = $('driver').value;
    const field = $('basis').value;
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
        rows = snap.docs
          .map((d) => ({
            ...d.data({ serverTimestamps: 'estimate' }),
            id: d.id,
            saving: d.metadata.hasPendingWrites,
          }))
          .filter((r) => r[field] && (!uid || uid === r.uid))
          .sort((a, b) => b[field].toMillis() - a[field].toMillis());
        drawReport();
      },
      fail,
    );
  }
  $('export').onclick = () => {
    const blob = workbook(rows, profiles, $('range').textContent);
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
    (snap) => {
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
      $('driver').value = selected;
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
    if(snap.metadata.fromCache)return;
    for(const url of avatars.values())URL.revokeObjectURL(url);
    avatars.clear();
    for(const avatar of snap.docs){
      const bytes=avatar.data()?.photo;
      if(bytes?.toUint8Array) avatars.set(avatar.id,URL.createObjectURL(new Blob([bytes.toUint8Array()],{type:'image/jpeg'})));
    }
    draw();
  },()=>{}) : null;
  const locationStop = onSnapshot(
    collection(db, 'locations'),
    (snap) => {
      positions.clear();
      snap.forEach((d) => positions.set(d.id, d.data()));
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
  window.addEventListener('online', draw);
  window.addEventListener('offline', draw);
  const timer = setInterval(draw, 30000);
  return () => {
    destroyed = true;
    driverStop();
    locationStop();
    availabilityStop?.();
    chat.dispose();
    alerts.dispose();permissionAlerts=null;
    cleanupAccount();
    insightsEpoch++;insightsStop?.();show('contactExports',false);show('overviewInsights',false);$('overviewInsights').replaceChildren();$('contactsStatus').textContent='';$('contactsVcf').onclick=$('contactsCsv').onclick=null;
    cleanupTeam();
    $('driverReadiness').onchange=null;
    avatarStop?.();
    for(const url of avatars.values())URL.revokeObjectURL(url);
    avatars.clear();
    reportStop?.();
    clearInterval(timer);
    window.removeEventListener('hashchange', route);
    page.clear();
    $('showHistory').onclick = null;
    show('report', false);
    show('overview', true);
    show('adminTeam',false);
    $('driver').disabled = false;
    window.removeEventListener('online', draw);
    window.removeEventListener('offline', draw);
    map?.remove();
    for (const id of ['drivers', 'records', 'totals', 'stats', 'driver', 'map', 'mapStatus'])
      $(id).replaceChildren();
    $('driver').add(new Option('All drivers', ''));
    $('search').value = '';
    $('period').value = 'month';
    $('export').onclick = $('search').oninput = null;
    for (const id of ['date', 'endDate', 'period', 'driver', 'basis']) $(id).onchange = null;
  };
}
