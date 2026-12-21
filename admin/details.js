import { doc, getDocFromServer, writeBatch } from '../firebase.js?v=2.2.0';
import { $, element, action, card, show } from '../session.js?v=2.2.0';
import { enabled, stamp, recent } from '../model.js?v=2.2.0';

export const routeFor = (uid) => '#driver/' + encodeURIComponent(uid);
export const displayName = (d) => d?.name || (d?.username ? '@' + d.username : d?.email) || 'Driver';

export function details(db, auth, changeAccess, modern) {
  let hasDocuments = false,
    current,
    urls = [],
    generation = 0;
  function clear() {
    generation++;
    current = null;
    hasDocuments = false;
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
    } catch {
      if (id === generation)
        container.textContent = 'Could not load private documents. Reopen this page to retry.';
    }
  }
  function draw(uid, d, pos) {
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
      blocked ? 'Blocked' : 'Active',
    );
    $('contact').replaceChildren(item);
    $('latest').textContent =
      pos && !blocked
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
    if (uid !== auth.currentUser.uid)
      action(item, blocked ? 'Unblock' : 'Block', () => changeAccess(uid, d));
    if (!modern) {
      $('identity').textContent = 'Private profiles require the v2.2 Firestore rules.';
      return;
    }
    if (d.profileComplete) {
      if (!hasDocuments) {
        hasDocuments = true;
        load(uid);
      }
    } else {
      $('identity').textContent = d.waived ? 'Admin approved · documents waived' : 'Profile incomplete';
      if (uid !== auth.currentUser.uid)
        action(item, d.waived ? 'Require profile' : 'Approve without documents', async () => {
          if (
            !confirm(
              (d.waived
                ? 'Require the full profile for '
                : 'Waive address, contact and photo requirements for ') +
                displayName(d) +
                '?',
            )
          )
            return;
          const batch = writeBatch(db);
          batch.update(doc(db, 'drivers', uid), { waived: !d.waived });
          if (d.waived) batch.delete(doc(db, 'locations', uid));
          await batch.commit();
        });
    }
  }
  return { draw, clear };
}
