/** Receives latest-message markers, never message bodies. */
export function inboxTracker(role) {
  const seen = new Map();
  let seeded = false;
  return (entries, usable = () => true) => {
    const incoming = [];
    for (const { uid, data } of entries) {
      const { messageId, senderRole, updatedAt } = data || {};
      if (!messageId || !updatedAt || !['driver','admin'].includes(senderRole)) continue;
      const previous = seen.get(uid);
      const time = updatedAt.toMillis();
      if (previous?.id === messageId || (previous && previous.time > time)) continue;
      seen.set(uid,{ id:messageId, time });
      if (seeded && senderRole !== role && usable(uid)) incoming.push({ uid, time });
    }
    seeded = true;
    return incoming.sort((a,b)=>a.time-b.time);
  };
}

export function mountChatNotifications(parent, { db, auth, sdk, role, onOpen,
  canNotify = () => true, onDenied = () => {}, onInbox = () => {}, network = window, controlsParent = parent }) {
  const { collection, doc, onSnapshot } = sdk;
  const make = (tag, text, name) => {
    const el = parent.ownerDocument.createElement(tag);
    if (text) el.textContent = text;
    if (name) el.className = name;
    return el;
  };
  const controls = make('div',null,'chat-alert-controls');
  const soundLabel = role === 'driver' ? 'chat & trip sound' : 'chat sound';
  const sound = make('button','Enable '+soundLabel);
  const native = make('button','Enable device alerts');
  const retry = make('button','Retry chat alerts');
  retry.hidden = true;
  const status = make('p',null,'chat-alert-status');
  status.setAttribute('role','status');
  const toast = make('div',null,'chat-toast');
  toast.hidden = true;
  const text = make('p');
  text.setAttribute('role','status');
  const view = make('button','Open chat');
  const dismiss = make('button','Dismiss');
  for (const btn of [sound,native,retry,view,dismiss]) btn.type = 'button';
  controls.append(sound,native,retry);
  toast.append(text,view,dismiss);
  if (controlsParent === parent) parent.replaceChildren(controls,status,toast);
  else {
    controlsParent.replaceChildren(controls,status);
    parent.replaceChildren(toast);
  }
  // Keep the toast above a fullscreen chat and outside animated app panels.
  if (parent.ownerDocument.body) parent.ownerDocument.body.append(toast);
  parent.hidden = true;
  const Audio = network.AudioContext || network.webkitAudioContext;
  if (!Audio) sound.hidden = true;
  if (!network.Notification) native.hidden = true;
  let context, stop, account, token = 0, timer, driverUid, soundOn = false, deviceOn = false;
  let disposed = false, permissionPending = false, soundDesired = false, soundPending = false, soundRevision = 0;
  let watchRevision = 0, watchFailed = '', ingest, memoryPreference = '', lastPermission;
  const deniedCopy = 'Device alerts are blocked. Allow them in your browser or phone settings first. In-app alerts still work.';
  const prefKey = () => `cd-alerts:${role}:${account}`;
  function readPreference() {
    try { return memoryPreference || network.localStorage?.getItem(prefKey()) || ''; } catch { return memoryPreference; }
  }
  function writePreference(value) {
    memoryPreference = value;
    try { network.localStorage?.setItem(prefKey(),value); } catch {}
  }
  const soundKey = () => `cd-chat-sound:${role}:${account}`;
  function saveSound(enabled) {
    try { network.localStorage?.setItem(soundKey(),enabled ? 'on' : 'off'); } catch {}
  }
  function refreshSound() {
    sound.textContent = (soundDesired ? 'Mute ' : 'Enable ') + soundLabel;
    sound.setAttribute('aria-pressed',String(soundDesired));
  }
  async function resumeSound({ preview = false, explain = false } = {}) {
    const t = token, revision = soundRevision;
    if (!active(t) || !Audio || !soundDesired || soundPending) return false;
    if (context?.state === 'running') {
      soundOn = true;
      if (preview) ring();
      return true;
    }
    soundPending = true;
    try {
      const audio = context ||= new Audio();
      await audio.resume();
      if (!active(t) || !soundDesired || revision !== soundRevision) return false;
      soundOn = audio.state === 'running';
      if (explain) status.textContent = soundOn
        ? role==='driver'?'Chat and trip alert sound is on while this app is open.':'Chat sound is on while this app is open.' : 'Chat sound will try to start on your next interaction.';
      if (preview) ring();
      return soundOn;
    } catch {
      if (active(t) && revision === soundRevision && explain)
        status.textContent = 'Chat sound will try to start on your next interaction.';
      return false;
    } finally {
      if (active(t) && revision === soundRevision) soundPending = false;
    }
  }
  async function enableSound() {
    if (!active(token) || !Audio) return false;
    soundDesired = true;
    saveSound(true);
    refreshSound();
    return resumeSound({preview:true,explain:true});
  }
  function resumeOnInteraction() {
    if (soundDesired && context?.state !== 'running') void resumeSound();
  }
  network.addEventListener('click',resumeOnInteraction);
  network.addEventListener('keydown',resumeOnInteraction);
  function refreshNative() {
    const permission = network.Notification?.permission;
    const current = readPreference();
    deviceOn = permission === 'granted' && current === 'enabled';
    native.textContent = deviceOn ? 'Turn off device alerts'
      : permission === 'denied' ? 'Device alerts blocked'
      : permission === 'default' && current === 'dismissed' ? 'Retry device alerts'
      : 'Enable device alerts';
    native.setAttribute('aria-pressed',String(deviceOn));
    native.disabled = permissionPending;
    if (permission === 'denied' && !watchFailed) status.textContent = deniedCopy;
    else if (lastPermission === 'denied' && status.textContent === deniedCopy) status.textContent = '';
    lastPermission = permission;
  }
  const message = role === 'admin' ? 'New private driver message.' : 'New private message from Admin.';
  const active = (t) => t === token && !!account && auth.currentUser?.uid === account;
  const refreshPermissionOnReturn = () => {
    if (active(token) && !permissionPending && !parent.ownerDocument.hidden) refreshNative();
  };
  parent.ownerDocument.addEventListener?.('visibilitychange',refreshPermissionOnReturn);
  network.addEventListener('focus',refreshPermissionOnReturn);
  function hide() {
    clearTimeout(timer);
    driverUid = null;
    toast.hidden = true;
    text.textContent = '';
  }
  function ring() {
    if (!soundOn || context?.state !== 'running') return;
    try {
      const now = context.currentTime;
      for (const [index,frequency] of [680,880].entries()) {
        const osc = context.createOscillator(), gain = context.createGain(), start = now + index * .105;
        osc.frequency.value = frequency;
        osc.type = 'sine';
        gain.gain.setValueAtTime(.001,start);
        gain.gain.exponentialRampToValueAtTime(.12,start+.015);
        gain.gain.exponentialRampToValueAtTime(.001,start+.11);
        osc.connect(gain).connect(context.destination);
        osc.start(start); osc.stop(start+.12);
      }
    } catch { /* Visual alerts still work. */ }
  }
  async function deviceAlert(t) {
    if (!deviceOn || network.Notification?.permission !== 'granted' || !parent.ownerDocument.hidden) return;
    const options = { body:'Open Call Drivers to view it.', tag:'cd-private-message' };
    try {
      const registration = await network.navigator?.serviceWorker?.getRegistration();
      if (!active(t) || !deviceOn) return;
      if (registration?.showNotification) await registration.showNotification('Call Drivers',options);
      else new network.Notification('Call Drivers',options);
    } catch { /* Unsupported browser; the foreground toast remains available. */ }
  }
  function announce(entries,t) {
    if (!active(t) || !entries.length) return;
    driverUid = entries[entries.length-1].uid;
    text.textContent = entries.length === 1 ? message : 'New private messages.';
    toast.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(hide,10000);
    ring();
    void deviceAlert(t);
  }
  function close() {
    ++token;
    const off = stop; stop = null; off?.();
    account = null;
    ++watchRevision;
    watchFailed = memoryPreference = '';
    lastPermission = undefined;
    retry.hidden = true;
    ingest = null;
    hide();
    ++soundRevision;
    deviceOn = soundOn = soundDesired = soundPending = false;
    sound.setAttribute('aria-pressed','false');
    native.setAttribute('aria-pressed','false');
    sound.textContent = 'Enable '+soundLabel;
    native.textContent = 'Enable device alerts';
    status.textContent = '';
    parent.hidden = true;
    permissionPending = false;
    controls.hidden = status.hidden = true;
    if (context && context.state !== 'closed') void context.close().catch(()=>{});
    context = null;
  }
  function open(uid) {
    if (disposed || !uid || uid !== auth.currentUser?.uid) return;
    if (uid === account) {
      if (watchFailed && watchFailed !== 'permission-denied') watch();
      return;
    }
    close();
    account = uid;
    parent.hidden = false;
    controls.hidden = status.hidden = false;
    refreshNative();
    try { soundDesired = !!Audio && network.localStorage?.getItem(soundKey()) === 'on'; } catch {}
    refreshSound();
    ingest = inboxTracker(role);
    watch();
  }
  function watch() {
    if (!active(token)) return;
    const t = token, revision = ++watchRevision;
    const current = () => active(t) && revision === watchRevision;
    const previous = stop;
    stop = null;
    previous?.();
    watchFailed = '';
    retry.hidden = true;
    const failed = (error) => {
      if (!current()) return;
      watchFailed = error?.code || 'unknown';
      retry.hidden = false;
      status.textContent = 'Chat alerts disconnected. Retry after reconnecting.';
      if (watchFailed === 'permission-denied') onDenied();
    };
    try {
      const ref = role === 'admin' ? collection(db,'chatInbox') : doc(db,'chatInbox',account);
      stop = onSnapshot(ref,{includeMetadataChanges:true},(snapshot)=>{
        if (!current() || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        if (status.textContent === 'Chat alerts disconnected. Retry after reconnecting.') {
          status.textContent = '';
          if (!permissionPending) refreshNative();
        }
        const docs = role === 'admin' ? snapshot.docs : snapshot.exists() ? [snapshot] : [];
        const entries = docs
          .filter((s)=>!s.metadata.hasPendingWrites)
          .map((s)=>({uid:s.id,data:s.data()}));
        onInbox(entries);
        announce(ingest(entries,canNotify),t);
      },failed);
    } catch (error) { failed(error); }
  }
  retry.addEventListener('click',watch);
  function reconnect() {
    if (watchFailed && watchFailed !== 'permission-denied') watch();
  }
  network.addEventListener('online',reconnect);
  dismiss.addEventListener('click',hide);
  view.addEventListener('click',()=>{
    const uid = driverUid;
    if (uid && active(token) && canNotify(uid)) onOpen(uid);
    hide();
  });
  sound.addEventListener('click',()=>{
    if (!active(token) || !Audio) return;
    if (soundDesired) {
      ++soundRevision;
      soundDesired = soundOn = soundPending = false;
      saveSound(false);
      refreshSound();
      status.textContent = 'Chat sound is off.';
    } else void enableSound();
  });
  async function requestPermission() {
    const t = token, Notify = network.Notification;
    if (!account || !Notify || permissionPending) return false;
    permissionPending = true;
    refreshNative();
    try {
      const grant = Notify.permission === 'default' ? await Notify.requestPermission() : Notify.permission;
      if (!active(t)) return false;
      writePreference(grant === 'granted' ? 'enabled' : grant === 'denied' ? 'denied' : 'dismissed');
      if (grant === 'granted') {
        deviceOn = true; // Continue for this session even if storage is unavailable.
        status.textContent = 'Device alerts are on while this app is open. Alerts are not delivered after closing the app.';
        return true;
      }
      status.textContent = grant === 'denied'
        ? 'Device alerts are blocked. Allow them in your browser or phone settings first. In-app alerts still work.'
        : 'No permission granted. In-app alerts still work. Tap Retry device alerts if you want to try again.';
      return false;
    } catch {
      if (active(t)) status.textContent = 'Device alerts not supported here. In-app alerts still work.';
      return false;
    } finally {
      if (active(t)) {
        permissionPending = false;
        const enabled = deviceOn;
        refreshNative();
        if (enabled && Notify.permission === 'granted') {
          deviceOn = true;
          native.textContent = 'Turn off device alerts';
          native.setAttribute('aria-pressed','true');
        }
      }
    }
  }
  native.addEventListener('click',()=>{
    if (deviceOn && account) {
      writePreference('disabled');
      deviceOn = false;
      native.textContent = 'Enable device alerts';
      native.setAttribute('aria-pressed','false');
      status.textContent = 'Device alerts are off.';
    } else void requestPermission();
  });
  close();
  return {open,close,requestPermission,enableSound,playAlert(){if(active(token))ring();},dispose(){
    close();disposed=true;parent.replaceChildren();
    network.removeEventListener('click',resumeOnInteraction);
    network.removeEventListener('keydown',resumeOnInteraction);
    network.removeEventListener('focus',refreshPermissionOnReturn);
    network.removeEventListener('online',reconnect);
    parent.ownerDocument.removeEventListener?.('visibilitychange',refreshPermissionOnReturn);
    if (controlsParent !== parent) controlsParent.replaceChildren();
    toast.remove?.();
  }};
}
