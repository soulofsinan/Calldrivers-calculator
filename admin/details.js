import {queueDriverAdminEvent,setDriverProfileLock} from './driver-admin-audit.js?v=3.3.15';
import { doc, getDocFromServer, serverTimestamp, runTransaction, collection, writeBatch } from '../firebase.js?v=3.3.15';
import { $, element, action, card, show } from '../session.js?v=3.3.15';
import { enabled, approved, stamp, recent } from '../model.js?v=3.3.15';

export function avatarImage(src,name='Driver'){
  if(src){const el=new Image(); el.alt='';el.className='driver-avatar';el.src=src;return el;}
  const el=element('span',name.trim().split(/\s+/).slice(0,2).map(x=>x[0]).join('').toUpperCase(),'driver-avatar avatar-placeholder');
  el.setAttribute('aria-hidden','true');return el;
}
export const routeFor = (uid) => '#driver/' + encodeURIComponent(uid);
export const displayName = (d) => d?.name || (d?.username ? '@' + d.username : '') || 'Driver';

export function details(db, auth, changeAccess, removeDriver, openChat, modern) {
  let hasDocuments = false, loading = false,
    current, inspectedVersion,
    urls = [],
    generation = 0;
  function clear() {
    generation++;
    current = null;
    inspectedVersion = null;
    hasDocuments = loading = false;
    for (const url of urls) URL.revokeObjectURL(url);
    urls = [];
    $('identity').replaceChildren();
    $('approvalAction').replaceChildren();
    $('contact').replaceChildren();
    $('latest').textContent = '';
  }
  async function load(uid) {
    const id = generation;
    const container = $('identity');
    container.textContent = 'Loading private profile…';
    try {
      const [result,extra] = await Promise.all(['identity','supplemental'].map(key=>getDocFromServer(doc(db,'drivers',uid,'private',key))));
      if (id !== generation) return;
      const data=result.data(), supplemental=extra.data();
      inspectedVersion=[data?.submittedAt??null,supplemental?.updatedAt??null];
      if (!data) throw Error('Missing documents');
      const grid = element('div', '', 'documents');
      for (const [key, title] of [
        ['portrait', 'Portrait'],
        ['front', 'Licence front'],
        ['back', 'Licence back'],
        ['aadhaarMasked', 'Optional masked Aadhaar'],
      ]) {
        const imageBytes=data[key]??supplemental?.[key];
        if(!imageBytes)continue;
        const figure = element('figure', '');
        const photo = new Image();
        const url = URL.createObjectURL(new Blob([imageBytes.toUint8Array()], { type: 'image/jpeg' }));
        urls.push(url);
        photo.src = url;
        photo.alt = title;
        figure.append(element('figcaption', title), photo);
        grid.append(figure);
      }
      const address=element('dl','','driver-address-card');
      address.append(element('dt','Address'),element('dd',data.address || supplemental?.currentAddress || 'Not supplied'));
      container.replaceChildren(address);
      if(grid.childElementCount)container.append(grid);else container.append(element('p','No optional documents uploaded.','small'));
      return true;
    } catch {
      if (id === generation)
        container.textContent = 'Could not load private documents. Reopen this page to retry.';
    }
  }
  function draw(uid, d, pos, ready, avatar) {
    show('driverDetails', !!uid);
    show('fleet', !uid);
    show('stats', !uid);
    $('dashboard').classList.toggle('personal', !!uid);
    if (!uid) {
      if (current) clear();
      return;
    }
    if (!d) {
      clear();
      $('contact').textContent = 'Driver profile unavailable.';
      return;
    }
    if (current !== uid) {
      clear();
      current = uid;
    }
    const blocked = !enabled(d.status);
    const item = card(
      displayName(d),
      d.username ? '@' + d.username : 'Username not selected',
      d.phone || 'Mobile not provided',
      'Joined · ' + (d.createdAt ? stamp(d.createdAt) + ' IST' : 'Not recorded'),
      blocked ? 'Blocked' : ready ? 'Ready for trip' : approved(d) ? 'Approved · Off duty or offline' : 'Awaiting review',
    );
    item.prepend(avatarImage(avatar,displayName(d)));
    $('contact').replaceChildren(item);
    $('latest').textContent =
      pos && ready
        ? (recent(pos) ? 'Recent location' : 'Stale location') +
          ' · ' +
          stamp(pos.updatedAt) +
          ' IST · ' +
          pos.latitude.toFixed(5) +
          ', ' +
          pos.longitude.toFixed(5) +
          ' · ±' +
          Math.round(pos.accuracy) +
          ' m'
        : 'No location shared';
    action(item, 'History', () => (location.hash = 'history/' + encodeURIComponent(uid)));
    if (modern && uid !== auth.currentUser.uid) {
      action(item, blocked ? 'Unblock' : 'Block', () => changeAccess(uid, d));
      if (approved(d)) action(item, 'Open private chat', () => openChat(uid));
      action(item, d.profileLocked?'Unlock profile edits':'Lock profile edits', async()=>{if(confirm((d.profileLocked?'Unlock':'Lock')+' profile editing for this driver?'))await setDriverProfileLock(db,{doc,collection,serverTimestamp,writeBatch},auth.currentUser?.uid,uid,!d.profileLocked);});
      action(item, 'Delete driver', () => removeDriver(uid, d))?.classList.add('destructive');
    }
    if (!modern) {
      $('identity').textContent = 'Private profiles require the v2.5 Firestore rules.';
      return;
    }
    const container = $('identity');
    if (!d.profileComplete) {
      container.textContent = 'Waiting for driver application details.';
    } else if (!hasDocuments && !loading && !container.querySelector('button')) {
      container.replaceChildren();
      action(container, 'Review driver profile', async () => {
        if (current !== uid) return;
        loading = true;
        const inspectRequest = generation;
        const inspected = await load(uid);
        if (inspectRequest !== generation || current !== uid) return;
        loading = false;
        hasDocuments = inspected;
        if (inspected) draw(uid, d, pos, ready, avatar);
        if (!hasDocuments && current === uid) {
          action(container, 'Try inspection again', () => {
            container.replaceChildren();
            draw(uid, d, pos, ready, avatar);
            container.querySelector('button')?.click();
          });
        }
      });
    }
    $('approvalAction').replaceChildren();
    if (hasDocuments && !approved(d) && !blocked && uid !== auth.currentUser.uid)
      action($('approvalAction'), 'Approve driver', async () => {
        if (!confirm('Approve '+displayName(d)+' after reviewing the submitted address and available optional documents? This approves app access, not verification of eligibility to drive.')) return;
        const version=inspectedVersion, inspectGeneration=generation;
        try {
          await runTransaction(db,async tx=>{
            const [identity,extra,profile]=await Promise.all([tx.get(doc(db,'drivers',uid,'private','identity')),tx.get(doc(db,'drivers',uid,'private','supplemental')),tx.get(doc(db,'drivers',uid))]);
            const latest=profile.data();
            if(!latest||latest.name!==d.name||latest.phone!==d.phone||latest.username!==d.username||latest.status!==d.status)throw Error('Driver details changed. Inspect the latest profile before approval.');
            const same=(a,b)=>a?.isEqual ? a.isEqual(b) : a===b;
            if(!version || generation!==inspectGeneration || !same(version[0],identity.data()?.submittedAt??null) || !same(version[1],extra.data()?.updatedAt??null)) throw Error('Profile changed. Reopen the driver and inspect the latest documents.');
            tx.update(doc(db,'drivers',uid),queueDriverAdminEvent(tx,{
              db,sdk:{doc,collection,serverTimestamp},driverUid:uid,adminUid:auth.currentUser?.uid,action:'approved',
            },{status:'approved',reviewedAt:serverTimestamp()}));
          });
        } catch(error) {
           if(current===uid && generation===inspectGeneration){clear();draw(uid,d,pos,ready,avatar);}
           throw error;
        }

      });

  }
  return { draw, clear };
}
