import { doc, getDocFromServer, serverTimestamp, updateDoc } from '../firebase.js?v=2.3.0';
import { $, element, action, card, show } from '../session.js?v=2.3.0';
import { enabled, approved, stamp, recent } from '../model.js?v=2.3.0';

export const routeFor = (uid) => '#driver/' + encodeURIComponent(uid);
export const displayName = (d) => d?.name || (d?.username ? '@' + d.username : d?.email) || 'Driver';

export function details(db, auth, changeAccess, removeDriver, openChat, modern) {
  let hasDocuments = false, loading = false,
    current,
    urls = [],
    generation = 0;
  function clear() {
    generation++;
    current = null;
    hasDocuments = loading = false;
    for (const url of urls) URL.revokeObjectURL(url);
    urls = [];
    $('identity').replaceChildren();
    $('contact').replaceChildren();
    $('latest').textContent = '';
  }
  async function load(uid) {
    const id = generation;
    const container = $('identity');
    container.textContent = 'Loading private profile…';
    try {
      const result = await getDocFromServer(doc(db, 'drivers', uid, 'private', 'identity'));
      if (id !== generation) return;
      const data = result.data();
      if (!data) throw Error('Missing documents');
      const grid = element('div', '', 'documents');
      for (const [key, title] of [
        ['portrait', 'Portrait'],
        ['front', 'Licence front'],
        ['back', 'Licence back'],
      ]) {
        const figure = element('figure', '');
        const photo = new Image();
        const url = URL.createObjectURL(new Blob([data[key].toUint8Array()], { type: 'image/jpeg' }));
        urls.push(url);
        photo.src = url;
        photo.alt = title;
        figure.append(element('figcaption', title), photo);
        grid.append(figure);
      }
      container.replaceChildren(card('Home address', data.address), grid);
      return true;
    } catch {
      if (id === generation)
        container.textContent = 'Could not load private documents. Reopen this page to retry.';
    }
  }
  function draw(uid, d, pos, ready) {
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
      d.email,
      'Registered · ' + stamp(d.createdAt) + ' IST',
      blocked ? 'Blocked' : ready ? 'Ready for trip' : approved(d) ? 'Approved · Off duty or offline' : 'Awaiting review',
    );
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
      action(item, 'Delete driver', () => removeDriver(uid, d));
    }
    if (!modern) {
      $('identity').textContent = 'Private profiles require the v2.3 Firestore rules.';
      return;
    }
    const container = $('identity');
    if (!d.profileComplete) {
      container.textContent = 'Waiting for the portrait and both sides of the driving licence.';
    } else if (!hasDocuments && !loading && !container.querySelector('button')) {
      container.replaceChildren();
      action(container, 'Inspect licence and profile', async () => {
        if (current !== uid) return;
        loading = true;
        const inspectRequest = generation;
        const inspected = await load(uid);
        if (inspectRequest !== generation || current !== uid) return;
        loading = false;
        hasDocuments = inspected;
        if (inspected) draw(uid, d, pos, ready);
        if (!hasDocuments && current === uid) {
          action(container, 'Try inspection again', () => {
            container.replaceChildren();
            draw(uid, d, pos, ready);
            container.querySelector('button')?.click();
          });
        }
      });
    }
    if (hasDocuments && !approved(d) && !blocked && uid !== auth.currentUser.uid)
      action(item, 'Approve driver', async () => {
        if (!confirm('Approve '+displayName(d)+' after reviewing all three photos?')) return;
        await updateDoc(doc(db,'drivers',uid), { status:'approved', reviewedAt:serverTimestamp() });
      });

  }
  return { draw, clear };
}
