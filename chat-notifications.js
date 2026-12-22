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
  canNotify = () => true, onDenied = () => {}, network = window }) {
  const { collection, doc, onSnapshot } = sdk;
  const make = (tag, text, name) => {
    const el = parent.ownerDocument.createElement(tag);
    if (text) el.textContent = text;
    if (name) el.className = name;
    return el;
  };
  const controls = make('div',null,'chat-alert-controls');
  const sound = make('button','Enable chat sound');
  const native = make('button','Enable device alerts');
  const status = make('p',null,'chat-alert-status');
  status.setAttribute('role','status');
  const toast = make('div',null,'chat-toast');
  toast.hidden = true;
  const text = make('p');
  text.setAttribute('role','status');
  const view = make('button','Open chat');
  const dismiss = make('button','Dismiss');
  for (const btn of [sound,native,view,dismiss]) btn.type = 'button';
  controls.append(sound,native);
  toast.append(text,view,dismiss);
  parent.replaceChildren(controls,status,toast);
  parent.hidden = true;
  const Audio = network.AudioContext || network.webkitAudioContext;
  if (!Audio) sound.hidden = true;
  if (!network.Notification) native.hidden = true;
  let context, stop, account, token = 0, timer, driverUid, soundOn = false, deviceOn = false;
  let disposed = false;
  const message = role === 'admin' ? 'New private driver message.' : 'New private message from Admin.';
  const active = (t) => t === token && !!account && auth.currentUser?.uid === account;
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
    hide();
    deviceOn = soundOn = false;
    sound.setAttribute('aria-pressed','false');
    native.setAttribute('aria-pressed','false');
    sound.textContent = 'Enable chat sound';
    native.textContent = 'Enable device alerts';
    status.textContent = '';
    parent.hidden = true;
    if (context && context.state !== 'closed') void context.close().catch(()=>{});
    context = null;
  }
  function open(uid) {
    if (disposed || !uid || uid !== auth.currentUser?.uid || uid === account) return;
    close();
    account = uid;
    parent.hidden = false;
    const t = token;
    const ingest = inboxTracker(role);
    const ref = role === 'admin' ? collection(db,'chatInbox') : doc(db,'chatInbox',uid);
    stop = onSnapshot(ref,{includeMetadataChanges:true},(snapshot)=>{
      if (!active(t) || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
      const docs = role === 'admin' ? snapshot.docs : snapshot.exists() ? [snapshot] : [];
      const entries = docs
        .filter((s)=>!s.metadata.hasPendingWrites)
        .map((s)=>({uid:s.id,data:s.data()}));
      announce(ingest(entries,canNotify),t);
    },error=>{
      if (active(t)) {
        status.textContent = 'Chat alerts unavailable. Sign in again to retry.';
        if(error?.code==='permission-denied') onDenied();
      }
    });
  }
  dismiss.addEventListener('click',hide);
  view.addEventListener('click',()=>{
    const uid = driverUid;
    if (uid && active(token) && canNotify(uid)) onOpen(uid);
    hide();
  });
  sound.addEventListener('click',async()=>{
    if (!account || !Audio) return;
    const t = token;
    if (soundOn) {
      soundOn = false;
      sound.textContent = 'Enable chat sound';
      sound.setAttribute('aria-pressed','false');
      status.textContent = 'Chat sound is off.';
      return;
    }
    try {
      context ||= new Audio();
      await context.resume();
      if (!active(t)) return;
      soundOn = context.state === 'running';
      sound.textContent = soundOn ? 'Mute chat sound' : 'Enable chat sound';
      sound.setAttribute('aria-pressed',String(soundOn));
      status.textContent = soundOn ? 'Chat sound is on while this app is open.' : 'This browser did not enable chat sound.';
      ring();
    } catch {
      if (active(t)) status.textContent = 'This browser did not enable chat sound.';
    }
  });
  native.addEventListener('click',async()=>{
    const t = token, Notify = network.Notification;
    if (!account || !Notify) return;
    if (deviceOn) {
      deviceOn = false;
      native.textContent = 'Enable device alerts';
      native.setAttribute('aria-pressed','false');
      status.textContent = 'Device alerts are off for this session.';
      return;
    }
    try {
      const grant = Notify.permission === 'default' ? await Notify.requestPermission() : Notify.permission;
      if (!active(t)) return;
      deviceOn = grant === 'granted';
      native.textContent = deviceOn ? 'Turn off device alerts' : 'Enable device alerts';
      native.setAttribute('aria-pressed',String(deviceOn));
      status.textContent = deviceOn
        ? 'Device alerts are on while this app is open. Alerts are not delivered after closing the app.'
        : 'Device alerts not enabled. In-app alerts still work.';
    } catch {
      if (active(t)) status.textContent = 'Device alerts not supported here. In-app alerts still work.';
    }
  });
  return {open,close,dispose(){close();disposed=true;parent.replaceChildren();}};
}
