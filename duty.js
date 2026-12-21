import { doc, deleteDoc, runTransaction, serverTimestamp } from './firebase.js?v=2.1.0';
import { $, show, message } from './session.js?v=2.1.0';

const interval = 120000;
export function duty(db, auth) {
  let session = null,
    cleanup = null,
    needsRemoval = false;
  const status = (text) => ($('gps').textContent = text);
  function display(active, text) {
    $('duty').classList.toggle('sharing', active);
    $('dutyState').textContent = active ? 'GPS sharing active' : 'Off duty';
    show('start', !active);
    show('end', active);
    status(text);
  }
  function remember(uid, yes) {
    needsRemoval = yes;
    try {
      if (yes) localStorage.setItem('cd-duty-' + uid, '1');
      else localStorage.removeItem('cd-duty-' + uid);
    } catch {}
  }
  async function stop(reason = 'GPS sharing is off.', force = false) {
    if (cleanup) return cleanup;
    const old = session,
      uid = old?.uid || auth.currentUser?.uid;
    if (!old && !force) return;
    session = null;
    clearInterval(old?.timer);
    display(false, 'Removing your last position. Stay connected…');
    $('start').disabled = true;
    cleanup = (async () => {
      // A transaction already sent to the server must settle before deletion.
      await old?.write?.catch(() => {});
      await deleteDoc(doc(db, 'locations', uid));
      remember(uid, false);
      status(reason);
    })()
      .catch((e) => {
        status('Location removal failed. Sign out to retry.');
        throw e;
      })
      .finally(() => {
        cleanup = null;
        $('start').disabled = false;
      });
    return cleanup;
  }
  function end(reason) {
    stop(reason).catch(() => message('Reconnect and sign out to remove your last position.'));
  }
  async function sample(s) {
    if (session !== s || s.busy || document.hidden) return;
    if (!navigator.onLine) {
      status('Offline. Updates paused until you reconnect.');
      return;
    }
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
      if (session !== s || document.hidden) return;
      const { latitude, longitude, accuracy } = point.coords;
      // Transactions fail offline instead of replaying an old fix as a fresh update.
      s.write = runTransaction(
        db,
        async (tx) => {
          if (
            session !== s ||
            auth.currentUser?.uid !== s.uid ||
            document.hidden ||
            Date.now() - point.timestamp > 60000
          )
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
        status('Updated ' + new Date().toLocaleTimeString() + ' · ±' + Math.round(accuracy) + ' m');
    } catch (e) {
      if (session !== s) return;
      if (e.code === 1) end('Location permission denied. Allow location in browser settings to start.');
      else if (e.code === 'permission-denied') end('Access denied. GPS sharing stopped.');
      else status('No update. Check GPS and connection. Retrying in 2 minutes.');
    } finally {
      s.busy = false;
    }
  }
  $('start').onclick = () => {
    if (session || cleanup || !auth.currentUser || $('calculator').hidden) return;
    if (!navigator.geolocation) return status('This browser does not support GPS.');
    if (
      !confirm(
        'Share your latest precise location and accuracy with Call Drivers administrators every two minutes while on duty? Keep this app visible and your phone unlocked. Closing the app can leave your last position stored. Use End Duty to remove it.',
      )
    )
      return;
    if (!navigator.onLine) return status('Reconnect before starting duty.');
    const s = (session = { uid: auth.currentUser.uid, attempt: 0 });
    remember(s.uid, true);
    display(true, 'Requesting a GPS fix…');
    s.timer = setInterval(() => sample(s), interval);
    sample(s);
  };
  $('end').onclick = () => end();
  window.addEventListener('offline', () => {
    if (session) status('Offline. Updates paused until you reconnect.');
  });
  window.addEventListener('online', () => {
    if (session) sample(session);
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && session && Date.now() - session.attempt >= interval) sample(session);
  });
  return {
    end,
    recover(uid) {
      try {
        needsRemoval = !!localStorage.getItem('cd-duty-' + uid);
        if (needsRemoval)
          stop('Previous duty ended. GPS sharing is off.', true).catch(() =>
            message('Could not clear your previous location.'),
          );
      } catch {}
    },
    async logout() {
      if (!needsRemoval && !session && !cleanup) return;
      const warning = setTimeout(
        () => message('Waiting for a connection to remove your location before signing out.'),
        5000,
      );
      try {
        await stop('GPS sharing is off.', true);
      } finally {
        clearTimeout(warning);
      }
    },
  };
}
