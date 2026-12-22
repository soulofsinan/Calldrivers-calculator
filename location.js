import { doc, runTransaction, serverTimestamp, writeBatch } from './firebase.js?v=2.6.0';
import { $, message } from './session.js?v=2.6.0';

const interval = 120000;
export function locationSharing(db, auth) {
  const dialog = $('consent'),
    ready = $('dutyToggle'),
    locate = $('gpsEnable');
  const prefs = new Map();
  let opened, session, cleanup, pendingCleanup;
  function preference(uid, choice) {
    if (choice) prefs.set(uid, choice);
    const key = 'cd-location-choice:' + uid;
    try {
      if (choice) localStorage.setItem(key, choice);
      return prefs.get(uid) ?? localStorage.getItem(key);
    } catch {
      return prefs.get(uid);
    }
  }
  function status(title, detail, sharing = false) {
    $('duty').classList.toggle('sharing', sharing);
    $('dutyState').textContent = title;
    $('gps').textContent = detail;
    ready.textContent = session ? 'Go off duty' : 'Ready for trip';
    ready.setAttribute('aria-pressed', String(!!session));
    ready.disabled = !!cleanup;
    locate.hidden = !session || session.gps;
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
  function target(s) {
    return session === s && auth.currentUser?.uid === s.uid && !$('calculator').hidden;
  }
  function disableGPS(s) {
    s.gps = false;
    s.fix = null;
    if (s.permission) s.permission.onchange = null;
    s.permission = null;
  }
  function remove(uid, onlyGPS = false) {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'locations', uid));
    if (!onlyGPS) batch.delete(doc(db, 'availability', uid));
    return batch.commit();
  }
  function stop(uid) {
    if (cleanup) return cleanup;
    const old = session;
    if (old) {
      clearInterval(old.timer);
      disableGPS(old);
    }
    session = null;
    if (dialog.open) dialog.close();
    if (!uid || (!old && !marker(uid) && pendingCleanup !== uid)) return;
    pendingCleanup = uid;
    cleanup = (async () => {
      await old?.write?.catch(() => {});
      await old?.removeGPS?.catch(() => {});
      await remove(uid);
      marker(uid, false);
      if (pendingCleanup === uid) pendingCleanup = null;
    })().finally(() => {
      cleanup = null;
      if (opened === uid && !session)
        status('Off duty', pendingCleanup === uid ? 'Could not clear your last status. Try again online.' : 'Location is not shared.');
    });
    return cleanup;
  }
  function deny(s) {
    if (!target(s) || !s.gps) return;
    disableGPS(s);
    preference(s.uid, 'denied');
    status(
      s.online ? 'Ready for trip' : 'Going on duty…',
      'Location is off. Turn on Location Services and allow this site in your phone settings, then tap Enable location.',
    );
    const previous = s.write;
    const removal = (async () => {
      await previous?.catch(() => {});
      if (target(s)) await remove(s.uid, true);
    })();
    s.removeGPS = removal;
    removal.catch(() => message('Could not clear the previous position. Reconnect or go off duty to retry.'));
  }
  function getFix() {
    if (!navigator.geolocation || !window.isSecureContext)
      return Promise.resolve({ error: { message: 'Open the secure HTTPS site on a phone with Location Services.' } });
    // Request from the button click, before awaiting network or permission checks.
    return new Promise((done) => {
      try {
        navigator.geolocation.getCurrentPosition(
          (point) => done({ point }),
          (error) => done({ error }),
          { timeout: 20000, maximumAge: 0, enableHighAccuracy: true },
        );
      } catch (error) {
        done({ error });
      }
    });
  }
  function commit(s, point) {
    return runTransaction(
      db,
      async (tx) => {
        if (!target(s)) throw Error('Off duty');
        tx.set(doc(db, 'availability', s.uid), { updatedAt: serverTimestamp() });
        if (point && s.gps && Date.now() - point.timestamp <= 60000) {
          const { latitude, longitude, accuracy } = point.coords;
          tx.set(doc(db, 'locations', s.uid), {
            latitude, longitude, accuracy, updatedAt: serverTimestamp(),
          });
          return accuracy;
        }
      },
      { maxAttempts: 1 },
    );
  }
  async function sample(s) {
    if (!target(s) || s.busy || document.hidden) return;
    if (!navigator.onLine) return status('Offline', 'Updates paused until you reconnect. Go off duty to stop sharing.');
    s.busy = true;
    s.attempt = Date.now();
    const initialFix = s.fix;
    try {
      await s.removeGPS?.catch(() => {});
      if (!target(s)) return;
      s.write = commit(s);
      await s.write;
      if (!target(s)) return;
      s.online = true;
      if (!s.gps) return status('Ready for trip', s.denied ? 'Location is off. Check your phone and browser location settings, then tap Enable location.' : 'Admin can see you are available. Location is off.');
      status('Ready for trip', 'Waiting for a GPS fix…');
      const fix = s.fix ?? getFix();
      s.fix = fix;
      const { point, error } = await fix;
      if (!target(s) || !s.gps || s.fix !== fix) return;
      s.fix = null;
      if (error?.code === 1 || !window.isSecureContext || !navigator.geolocation) {
        s.denied = true;
        deny(s);
      } else if (error) {
        status('Ready for trip', 'No GPS fix. Check Location Services and move outdoors. Retrying in 2 minutes.');
      } else {
        preference(s.uid, 'granted');
        s.write = commit(s, point);
        const accuracy = await s.write;
        if (target(s) && s.gps)
          status('Ready for trip', accuracy === undefined ? 'Waiting for a fresh GPS fix…' : 'Location shared at ' + new Date().toLocaleTimeString() + ' · ±' + Math.round(accuracy) + ' m', accuracy !== undefined);
      }
    } catch (e) {
      if (target(s))
        status('Availability not confirmed', e.code === 'permission-denied' ? 'Access denied. Contact Call Drivers or try going off duty.' : 'Could not confirm availability. Check your connection; retrying in 2 minutes.');
    } finally {
      s.busy = false;
      if (target(s) && s.fix && s.fix !== initialFix) sample(s);
      else if (s.fix === initialFix) s.fix = null;
    }
  }
  function enable(s, checkedPermission) {
    if (!target(s) || s.gps) return;
    s.denied = false;
    s.gps = true;
    s.fix = getFix();
    status('Ready for trip', 'Allow location when your phone or browser asks.');
    sample(s);
    function monitor(permission) {
      if (!target(s) || !s.gps || !permission) return;
      s.permission = permission;
      permission.onchange = () => {
        if (permission.state !== 'granted') {
          s.denied = true;
          deny(s);
        }
      };
    }
    if (checkedPermission) monitor(checkedPermission);
    else navigator.permissions?.query({ name: 'geolocation' }).then(monitor).catch(() => {});
    // The geolocation callback is authoritative for the initial request.
  }
  function start() {
    const uid = opened;
    if (cleanup || session || !uid || auth.currentUser?.uid !== uid || $('calculator').hidden) return;
    if (!navigator.onLine) return status('Off duty', 'Reconnect before going on duty.');
    const s = (session = { uid, attempt: 0 });
    marker(uid, true);
    status('Going on duty…', 'Confirming your availability.');
    s.timer = setInterval(() => sample(s), interval);
    const choice = preference(uid);
    s.denied = choice === 'denied';
    sample(s);
    if (!choice) {
      dialog.returnValue = 'skip';
      dialog.showModal();
    } else if (choice === 'granted') {
      // Previously opting in is not permission to show another browser prompt.
      // Only share automatically after Ready when the browser confirms a grant.
      navigator.permissions?.query({ name: 'geolocation' }).then((permission) => {
        if (!target(s) || s.gps) return;
        if (permission.state === 'granted') enable(s, permission);
        else if (permission.state === 'denied') {
          preference(uid,'denied');
          s.denied = true;
          status('Ready for trip', 'Location access was denied. Allow it in your phone or browser settings, then tap Enable location.');
        }
      }).catch(() => {});
    }
  }
  ready.onclick = () => {
    if (!session) {
      if (pendingCleanup === opened) {
        stop(opened)?.catch(() => message('Could not clear your last status. Reconnect and try again.'));
        return;
      }
      start();
      return;
    }
    const uid = session.uid;
    stop(uid)?.catch(() => message('Could not clear your last status. Reconnect and try again.'));
    status('Going off duty…', 'Stopped GPS updates. Clearing your last status.');
  };
  locate.onclick = () => {
    if (session && !dialog.open) {
      dialog.returnValue = 'skip';
      dialog.showModal();
    }
  };
  dialog.querySelector('button[value="allow"]').onclick = (event) => {
    event.preventDefault();
    if (session) {
      // Remember the decision even if the device never returns a GPS fix.
      preference(session.uid, 'requested');
      enable(session);
    }
    dialog.returnValue = 'allow';
    dialog.close();
  };
  dialog.onclose = () => {
    if (session && dialog.returnValue !== 'allow' && !preference(session.uid))
      preference(session.uid, 'skipped');
  };
  function open() {
    const uid = auth.currentUser?.uid;
    if (!uid || opened === uid) return;
    opened = uid;
    stop(uid)?.catch(() => message('Could not clear your previous duty status. Reconnect and try again.'));
    status('Off duty', cleanup ? 'Clearing your previous duty status…' : 'Choose Ready for trip to tell admin you are available.');
  }
  function end() {
    const uid = session?.uid || opened;
    opened = null;
    stop(uid)?.catch(() => message('Reconnect to clear your last duty status.'));
  }
  window.addEventListener('offline', () => {
    if (session) status('Offline', 'Updates paused until you reconnect. Go off duty to stop sharing.');
  });
  window.addEventListener('online', () => {
    if (session) sample(session);
    else if (pendingCleanup && auth.currentUser?.uid === pendingCleanup)
      stop(pendingCleanup)?.catch(() => {});
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && session && Date.now() - session.attempt >= interval) sample(session);
  });
  return {
    open,
    end,
    requestPermission() {
      const uid = opened;
      if (!uid || uid !== auth.currentUser?.uid || $('calculator').hidden ||
          !navigator.geolocation || !window.isSecureContext) return Promise.resolve(false);
      const choice = preference(uid);
      if (choice) return Promise.resolve(choice === 'granted');
      // Web permissions only expose query(), not a request() for location.
      // The explicit setup tap performs a one-shot request, discarding the fix.
      // It never starts duty, calls commit(), or receives any coordinates here.
      preference(uid,'requested');
      return new Promise((resolve) => {
        try {
          navigator.geolocation.getCurrentPosition(
            () => { preference(uid,'granted'); resolve(true); },
            (err) => { if (err?.code === 1) preference(uid,'denied'); resolve(false); },
            { timeout: 12000, maximumAge: 60000, enableHighAccuracy: false },
          );
        } catch { resolve(false); }
      });
    },
    async logout() {
      const uid = auth.currentUser?.uid;
      const warning = setTimeout(() => message('Waiting for a connection to clear your last duty status.'), 5000);
      try {
        await stop(uid);
      } finally {
        clearTimeout(warning);
      }
    },
  };
}
