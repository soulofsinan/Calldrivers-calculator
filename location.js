import { doc, deleteDoc, runTransaction, serverTimestamp } from './firebase.js?v=2.2.0';
import { $, message } from './session.js?v=2.2.0';

const interval = 120000;
export function locationSharing(db, auth) {
  const dialog = $('consent');
  let session, asked, cleanup;
  function status(title, detail, sharing = false) {
    $('duty').classList.toggle('sharing', sharing);
    $('dutyState').textContent = title;
    $('gps').textContent = detail;
  }
  function preference(uid, value) {
    try {
      const key = 'cd-location-consent:' + uid;
      if (value === true) localStorage.setItem(key, 'yes');
      if (value === false) localStorage.removeItem(key);
      return localStorage.getItem(key) === 'yes';
    } catch {
      return false;
    }
  }
  function marker(uid, value) {
    try {
      const key = 'cd-duty-' + uid;
      if (value === true) localStorage.setItem(key, '1');
      if (value === false) localStorage.removeItem(key);
      return !!localStorage.getItem(key);
    } catch {
      return false;
    }
  }
  function stop(uid, force = false) {
    if (cleanup) return cleanup;
    const old = session;
    clearInterval(old?.timer);
    if (old?.permission) old.permission.onchange = null;
    session = null;
    if (!uid || (!old && !force && !marker(uid))) return;
    cleanup = (async () => {
      await old?.write?.catch(() => {});
      await deleteDoc(doc(db, 'locations', uid));
      marker(uid, false);
    })().finally(() => (cleanup = null));
    return cleanup;
  }
  function denied(s) {
    if (session !== s) return;
    preference(s.uid, false);
    status('Location permission denied', 'Allow location in browser settings and reopen to share.');
    stop(s.uid)?.catch(() =>
      message('Could not remove the last position. Reconnect and sign out to retry.'),
    );
  }
  async function sample(s) {
    if (session !== s || s.busy) return;
    if (!navigator.onLine) return status('Offline', 'Updates paused until you reconnect.');
    s.busy = true;
    s.attempt = Date.now();
    try {
      const point = await new Promise((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          timeout: 20000,
          maximumAge: 0,
          enableHighAccuracy: true,
        }),
      );
      if (session !== s) return;
      const { latitude, longitude, accuracy } = point.coords;
      s.write = runTransaction(
        db,
        async (tx) => {
          if (session !== s || auth.currentUser?.uid !== s.uid || Date.now() - point.timestamp > 60000)
            throw Error('Expired fix');
          tx.set(doc(db, 'locations', s.uid), {
            latitude,
            longitude,
            accuracy,
            updatedAt: serverTimestamp(),
          });
        },
        { maxAttempts: 1 },
      );
      await s.write;
      if (session === s)
        status(
          'Sharing location',
          'Updated ' + new Date().toLocaleTimeString() + ' · ±' + Math.round(accuracy) + ' m',
          true,
        );
    } catch (e) {
      if (session !== s) return;
      if (e.code === 1) denied(s);
      else if (e.code === 'permission-denied') {
        status('Sharing stopped', 'Access denied. Contact Call Drivers.');
        stop(s.uid)?.catch(() => message('Sign out to retry location removal.'));
      } else status('Location unavailable', 'Check GPS and connection. Retrying in 2 minutes.');
    } finally {
      s.busy = false;
    }
  }
  async function start(uid) {
    if (cleanup) await cleanup.catch(() => {});
    if (session || uid !== auth.currentUser?.uid || $('calculator').hidden) return;
    const s = (session = { uid, attempt: 0 });
    marker(uid, true);
    status('Location sharing enabled', 'Waiting for GPS…', true);
    s.timer = setInterval(() => sample(s), interval);
    sample(s);
    try {
      const permission = await navigator.permissions.query({ name: 'geolocation' });
      if (session !== s) return;
      s.permission = permission;
      permission.onchange = () => {
        if (permission.state !== 'granted') denied(s);
      };
      if (permission.state === 'denied') denied(s);
    } catch {} // Some versions of Safari rely on the geolocation callback instead.
  }
  dialog.onclose = () => {
    if (!asked || asked !== auth.currentUser?.uid || $('calculator').hidden) return;
    if (dialog.returnValue === 'allow') {
      preference(asked, true);
      start(asked);
    } else status('Location not shared', 'Reopen the app to review location permission.');
  };
  function open() {
    const uid = auth.currentUser.uid;
    if (session || asked === uid) return;
    asked = uid;
    if (!navigator.geolocation)
      return status('Location unavailable', 'Your browser does not support GPS.');
    if (preference(uid)) return start(uid);
    stop(uid)?.catch(() => message('Could not remove your previous location.'));
    status('Location not shared', 'Waiting for consent.');
    dialog.returnValue = 'skip';
    dialog.showModal();
  }
  function end() {
    const uid = session?.uid || asked;
    asked = null;
    dialog.close();
    stop(uid)?.catch(() => message('Reconnect to clear your last position.'));
  }
  window.addEventListener('offline', () => {
    if (session) status('Offline', 'Updates paused until you reconnect.');
  });
  window.addEventListener('online', () => {
    if (session) sample(session);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && session && Date.now() - session.attempt >= interval) sample(session);
  });
  return {
    open,
    end,
    async logout() {
      const uid = auth.currentUser.uid;
      preference(uid, false);
      asked = null;
      dialog.close();
      const warning = setTimeout(
        () => message('Waiting for a connection to remove the last position.'),
        5000,
      );
      try {
        await stop(uid);
      } finally {
        clearTimeout(warning);
      }
    },
  };
}
