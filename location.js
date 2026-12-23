import { doc, runTransaction, serverTimestamp, writeBatch } from './firebase.js?v=3.3.10';
import { $, message } from './session.js?v=3.3.10';

const interval = 120000;
const tripInterval = 60000, proofAge = 30000;
const preciseFix = p => !!p && Number.isFinite(p.timestamp) && Date.now() - p.timestamp >= 0 && Date.now() - p.timestamp <= proofAge && Number.isFinite(p.coords?.accuracy) && p.coords.accuracy >= 0 && p.coords.accuracy <= 100 && Number.isFinite(p.coords.latitude) && Number.isFinite(p.coords.longitude);
export function locationSharing(db, auth) {
  const ready = $('dutyToggle');
  let opened, session, cleanup, pendingCleanup;
  let tripActive = false, tripFixPending, epoch = 0, provisionalSession;
  let settingsStatus;
  function status(title, detail, sharing = false) {
    settingsStatus = {title,detail};
    const road = $('road');
    if (road) {
      const connecting = !tripActive && (title === 'Going on duty…' || detail === 'Waiting for a GPS fix…');
      const online = sharing && title === 'Ready for trip' && !tripActive;
      const idle = title === 'Off duty';
      road.dataset.phase = connecting ? 'starting' : online ? 'online' : idle ? 'idle' : 'waiting';
      $('roadBadge').textContent = connecting ? 'Connecting' : online ? 'Online' : title;
      if (idle || !session || tripActive || title === 'Offline' || title === 'Availability not confirmed') road.classList.remove('launch');
      if (connecting) title = 'Going online…';
      if (online) { title = 'You’re online'; detail = 'Waiting for trip offers. ' + detail; }
      if (idle) title = 'You’re off duty';
    }
    $('duty').classList.toggle('sharing', sharing);
    $('dutyState').textContent = tripActive&&title==='Ready for trip'?'Trip tracking':title;
    $('gps').textContent = detail;
    syncReady();
    window.dispatchEvent?.(new Event('cd-gps-status'));
  }
  function syncReady() {
    ready.textContent = tripActive ? (session?.gps ? 'Trip GPS on' : 'Resume trip GPS') : session ? 'Go off duty' : 'Ready for trip';
    if (session && !tripActive && $('road')?.dataset.phase==='starting') ready.textContent='Cancel';
    ready.setAttribute('aria-pressed', String(!!session));
    const shortcut=$('profileRide');
    if(shortcut)(shortcut.querySelector?.('span:last-child') || shortcut).textContent=tripActive?'View trip':session?'View status':'Ready for trip';
    ready.disabled = !!cleanup || !!tripFixPending || (tripActive && !!session?.gps);
  }
  function currentInterval() { return tripActive ? tripInterval : interval; }
  function schedule(s) { clearInterval(s.timer); s.timer = setInterval(() => sample(s), currentInterval()); }
  function monitorPermission(s) {
    navigator.permissions?.query({ name: 'geolocation' }).then(permission => {
      if (!target(s) || !s.gps || !permission) return;
      if (s.permission && s.permission !== permission) s.permission.onchange = null;
      s.permission = permission;
      permission.onchange = () => { if (permission.state !== 'granted') deny(s); };
    }).catch(() => {});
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
    if(provisionalSession===old)provisionalSession=null;
    if (old) {
      clearInterval(old.timer);
      disableGPS(old);
    }
    session = null;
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
    s.denied = true;
    status(
      s.online ? 'Ready for trip' : 'Going on duty…',
      tripActive ? 'Location is off. Allow precise location in device settings, then tap Resume trip GPS.' : 'Location is off. Allow it in device settings. Accepting and starting trips require precise GPS.',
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
  function commit(s, point, mandatory = false) {
    return runTransaction(
      db,
      async (tx) => {
        if (!target(s)) throw Error('Off duty');
        tx.set(doc(db, 'availability', s.uid), { updatedAt: serverTimestamp() });
        if (mandatory && (!s.gps || document.hidden || !preciseFix(point))) throw Error('Get a fresh, precise location and try again.');
        if (point && s.gps && !document.hidden && (mandatory || tripActive ? preciseFix(point) : Date.now() - point.timestamp <= 60000)) {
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
    if (!target(s) || s.busy || document.hidden || tripFixPending) return;
    if (!navigator.onLine) return status('Offline', 'Updates paused until you reconnect. Go off duty to stop sharing.');
    s.busy = true;
    s.attempt = Date.now();
    const initialFix = s.fix;
    try {
      await s.removeGPS?.catch(() => {});
      if (!target(s) || tripFixPending) return;
      s.write = commit(s);
      await s.write;
      if (!target(s) || tripFixPending) return;
      s.online = true;
      if (!s.gps) return status(tripActive?'Trip GPS needs attention':'Ready for trip', tripActive?'Allow precise location and tap Resume trip GPS.':s.denied ? 'Location is off. Allow it in device settings, then go off duty and tap Ready for trip again.' : 'Admin can see you are available. Location is off.');
      if(document.hidden){s.fix=null;return;}
      if(!s.fix&&s.permission&&s.permission.state!=='granted')return deny(s);
      if(!s.fix&&!s.permission&&!s.granted)return status('Ready for trip','Go off duty and tap Ready again to retry location.');
      status('Ready for trip', 'Waiting for a GPS fix…');
      const fix = s.fix ?? getFix();
      s.fix = fix;
      const { point, error } = await fix;
      if (!target(s) || !s.gps || s.fix !== fix || tripFixPending) return;
      s.fix = null;
      if (error?.code === 1 || !window.isSecureContext || !navigator.geolocation) {
        s.denied = true;
        deny(s);
      } else if(document.hidden)return;
      else if (error) {
        status('Ready for trip', 'No GPS fix. Check Location Services and move outdoors. Retrying automatically.');
      } else {
        s.granted=true;
        s.write = commit(s, point);
        const accuracy = await s.write;
        if (target(s) && s.gps)
          status(tripActive?'Trip GPS active':'Ready for trip', accuracy === undefined ? 'Waiting for a fresh GPS fix…' : 'Location shared at ' + new Date().toLocaleTimeString() + ' · ±' + Math.round(accuracy) + ' m', accuracy !== undefined);
      }
    } catch (e) {
      if (target(s))
        status('Availability not confirmed', e.code === 'permission-denied' ? 'Access denied. Contact Call Drivers or try going off duty.' : 'Could not confirm availability. Check your connection; retrying automatically.');
    } finally {
      s.busy = false;
      if (target(s) && s.fix && s.fix !== initialFix) sample(s);
      else if (s.fix === initialFix) s.fix = null;
    }
  }
  function start() {
    const uid = opened;
    if (cleanup || session || !uid || auth.currentUser?.uid !== uid ||
        $('calculator').hidden || document.hidden) return;
    if (!navigator.onLine) return status('Off duty', 'Reconnect before going on duty.');
    const s = (session = { uid, attempt: 0, gps: true });
    // Request in the Ready click itself, before network checks; OS grants
    // are reused by the browser.
    s.fix = getFix();
    const road=$('road');
    if(road){
      road.classList.add('launch');
      road.querySelector('.sedan').onanimationend=()=>road.classList.remove('launch');
    }
    marker(uid, true);
    status('Going on duty…', 'Allow location if your device asks. Availability works without GPS.');
    schedule(s);
    sample(s);
    monitorPermission(s);
  }
  async function ensureTripLocation() {
    const uid = opened, issued = epoch;
    const valid = () => uid && epoch === issued && opened === uid && auth.currentUser?.uid === uid && !$('calculator').hidden && !document.hidden && navigator.onLine;
    if (!valid() || cleanup || tripFixPending) throw Error('Keep Call Drivers open and connected, then try again.');
    const ticket = (tripFixPending = {});
    const fix = getFix(); // Request in the Accept or Start gesture.
    const previous = session;
    if (previous) previous.fix = null;
    status('Checking trip GPS', 'Allow precise location if your phone asks.');
    let created;
    try {
      const {point,error} = await fix;
      if (!valid()) throw Error('Keep Call Drivers in the foreground and try again.');
      if (error?.code === 1) {
        if (previous?.gps && target(previous)) deny(previous);
        throw Error('Precise location is required. Allow it in device or browser settings and try again.');
      }
      if (error || !preciseFix(point)) throw Error('A fresh, precise location is required (within 100 m). Turn on Precise Location and try again.');
      await previous?.write?.catch(() => {});
      await previous?.removeGPS?.catch(() => {});
      if (!valid() || cleanup || !preciseFix(point)) throw Error('Location was no longer fresh. Try again.');
      if (!session) { created = session = {uid,attempt:Date.now()}; provisionalSession=created; marker(uid,true); }
      const s = session;
      if (!target(s)) throw Error('Account changed. Reopen Ride and try again.');
      s.gps = true; s.denied = false;
      s.write = commit(s,point,true);
      const accuracy = await s.write;
      if (!valid() || !target(s) || !s.gps || accuracy === undefined || !preciseFix(point)) throw Error('Could not confirm a fresh location. Try again.');
      s.online = s.granted = true; s.attempt = Date.now();
      schedule(s); monitorPermission(s);
      status(tripActive ? 'Trip in progress' : 'Ready for trip', 'Precise location shared (±' + Math.round(accuracy) + ' m).',true);
      return true;
    } catch (error) {
      if (created && target(created)) stop(uid)?.catch(() => message('Reconnect to clear your last duty status.'));
      if (valid()) status(tripActive ? 'Trip GPS needs attention' : 'Trip GPS not confirmed', error?.code ? 'Reconnect and try again.' : error.message);
      throw error;
    } finally {
      if (tripFixPending === ticket) { tripFixPending = null; syncReady(); }
    }
  }
  function onTripState(state) {
    if (state === 'accepted' || state === 'started') {
      if (tripActive) {if(state==='started')status('Trip in progress','Keep the app open for GPS tracking.',!!session?.gps);return;}
      tripActive = true; provisionalSession=null;
      if (session) schedule(session);
      status(state === 'started' ? 'Trip in progress' : 'Trip accepted', session?.gps ? 'Keep this app open while sharing your location.' : 'Tap Resume trip GPS to share your location again.', !!session?.gps);
      // Restore after reopening only if the browser permits without another prompt.
      if (!session?.gps) {
        const issued = epoch;
        Promise.resolve(cleanup).then(() => navigator.permissions?.query({name:'geolocation'})).then(p => {
          if (p?.state === 'granted' && tripActive && epoch === issued && !document.hidden && !tripFixPending && !session?.gps) return ensureTripLocation();
        }).catch(() => {});
      }
    } else if (tripActive && (state === 'completed' || state === 'cancelled' || state===null)) {
      tripActive = false; epoch++; tripFixPending = null;
      stop(session?.uid || opened)?.catch(() => message('Reconnect to clear your last duty status.'));
      status('Trip ended', 'GPS sharing stopped. Tap Ready for trip when available again.');
    }
  }
  function onTripMoveFailed(){const s=provisionalSession; if (!tripActive && s && session===s){provisionalSession=null; stop(s.uid)?.catch(()=>message('Reconnect to clear GPS.'));}}
  ready.onclick = () => {
    if (tripFixPending) return;
    if (tripActive) { if (!session?.gps) void ensureTripLocation().catch(()=>{}); return; }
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
  function open() {
    const uid = auth.currentUser?.uid;
    if (!uid || opened === uid) return;
    opened = uid; epoch++;
    stop(uid)?.catch(() => message('Could not clear your previous duty status. Reconnect and try again.'));
    status('Off duty', cleanup ? 'Clearing your previous duty status…' : 'Go online to receive trip offers.');
  }
  function end() {
    epoch++; tripActive=false; tripFixPending=null; provisionalSession=null;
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
    if (!document.hidden && session && Date.now() - session.attempt >= currentInterval()) sample(session);
  });
  return {
    open,
    end,
    getStatus: () => opened && settingsStatus ? {...settingsStatus} : null,
    ensureTripLocation,onTripState,onTripMoveFailed,
    async logout() {
      epoch++; tripActive=false; tripFixPending=null; provisionalSession=null;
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
