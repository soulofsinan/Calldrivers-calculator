// The caller supplies the Firebase SDK methods from its existing Firebase module.
// Access is enforced by Firestore Rules; these state checks only guide the UI.
const MESSAGE_LIMIT = 1000;
const PAGE_SIZE = 50;

const copy = {
  loading: 'Connecting to chat…',
  unavailable: 'Chat is unavailable. Reopen it to try again.',
  offline: 'You’re offline. Connect to the internet to send.',
  notReady: 'This driver is not ready for a trip right now.',
  failed: 'Message not sent. Check the connection and try again.',
  denied: 'Message not sent. Access or driver availability changed.',
};

function node(container, tag, text, className) {
  const el = container.ownerDocument.createElement(tag);
  if (text != null) el.textContent = text;
  if (className) el.className = className;
  return el;
}

/** Reusable single-thread view, one document subtree per driver. */
export function mountChat(container, { db, auth, sdk, role, network = window, onBack = () => {}, onRead = () => {} }) {
  const { collection, doc, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp } = sdk;
  if (!['driver', 'admin'].includes(role)) throw new TypeError('Invalid chat role');
  const title = node(container, 'h2', '', 'chat-title');
  const back = node(container,'button','‹','chat-back');
  back.type = 'button';
  back.setAttribute('aria-label','Back from chat');
  container.setAttribute('role','dialog');
  container.setAttribute('aria-label','Private chat');
  container.setAttribute('aria-modal','true');
  const header = node(container,'header',null,'chat-header');
  const badge = node(container,'span','CD','chat-avatar');
  badge.setAttribute('aria-hidden','true');
  const headingText = node(container,'div',null,'chat-heading-text');
  const subtitle = node(container,'p','Private conversation','chat-subtitle');
  headingText.append(title,subtitle);
  header.append(back,badge,headingText);
  const transcript = node(container, 'ol', '', 'chat-transcript');
  transcript.setAttribute('aria-label', 'Latest 50 messages');
  const status = node(container, 'p', '', 'chat-status');
  status.setAttribute('role', 'status');
  const form = node(container, 'form', null, 'chat-form');
  const label = node(container, 'label', 'Message', 'chat-label');
  const input = node(container, 'textarea', null, 'chat-input');
  input.required = true;
  input.placeholder = 'Type a message';
  input.maxLength = MESSAGE_LIMIT;
  input.rows = 2;
  const send = node(container, 'button', 'Send', 'chat-send');
  send.type = 'submit';
  input.setAttribute('aria-label','Message');
  label.textContent = '';
  label.append(input);
  form.append(label, send);
  container.classList.add('driver-chat');
  container.replaceChildren(header, transcript, status, form);
  let opened = null, stop = null, about = '';
  let disposed = false;
  const document = container.ownerDocument;
  let anchor = null, opener = null, dock = null, dockAnchor = null;
  const viewport = network.visualViewport;
  function fit() {
    if (!anchor || !viewport || !container.style) return;
    container.style.setProperty('--chat-top', viewport.offsetTop + 'px');
    container.style.setProperty('--chat-left', viewport.offsetLeft + 'px');
    container.style.setProperty('--chat-height', viewport.height + 'px');
    container.style.setProperty('--chat-width', viewport.width + 'px');
  }
  function enterViewport() {
    if (!document.body || !container.parentNode || !document.createComment) return;
    anchor = document.createComment('chat viewport anchor');
    opener = document.activeElement;
    container.parentNode.insertBefore(anchor,container);
    document.body.append(container);
    dock = document.getElementById?.(role === 'admin' ? 'adminDock' : 'driverTabs');
    if (dock?.parentNode && !dock.hidden && !container.contains(dock)) {
      dockAnchor = document.createComment('chat dock anchor');
      dock.parentNode.insertBefore(dockAnchor,dock);
      container.append(dock);
      container.classList.add('chat-dock-visible');
    } else dock = null;
    document.body.classList.add('cd-chat-open');
    viewport?.addEventListener('resize',fit);
    viewport?.addEventListener('scroll',fit);
    fit();
    back.focus({preventScroll:true});
  }
  function leaveViewport() {
    if (!anchor) return;
    viewport?.removeEventListener('resize',fit);
    viewport?.removeEventListener('scroll',fit);
    for (const key of ['--chat-top','--chat-left','--chat-height','--chat-width'])
      container.style?.removeProperty(key);
    document.body.classList.remove('cd-chat-open');
    const focusInDock = dock?.contains(document.activeElement);
    if (dockAnchor?.parentNode) dockAnchor.replaceWith(dock);
    else if (dockAnchor) dock.remove();
    dockAnchor = dock = null;
    container.classList.remove?.('chat-dock-visible');
    if (anchor.parentNode) anchor.replaceWith(container);
    else container.remove();
    anchor = null;
    const prior = opener;
    opener = null;
    if (!focusInDock && prior?.isConnected && prior.getClientRects().length) prior.focus({preventScroll:true});
  }
  function dismiss() {
    if (!opened) return;
    reset();
    onBack();
  }
  back.addEventListener('click',dismiss);
  function keydown(event) {
    if (!opened || event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      dismiss();
    } else if (event.key === 'Tab' && anchor) {
      const liveToast = document.querySelector('.chat-toast:not([hidden])');
      const buttons = [back,input,send,...(dock?.querySelectorAll('a[href],button') || []),
        ...(liveToast?.querySelectorAll('button') || [])].filter(
        (e)=>!e.disabled && e.tabIndex !== -1 && e.getClientRects().length);
      if (!buttons.length) return;
      const i = buttons.indexOf(document.activeElement);
      event.preventDefault();
      const next = i < 0 ? (event.shiftKey ? buttons.length - 1 : 0)
        : (i + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length;
      buttons[next].focus({preventScroll:true});
    }
  }
  network.addEventListener('keydown',keydown);
  function reportRead() {
    if (opened?.latest && opened.verified && auth.currentUser?.uid === opened.self && !document.hidden)
      onRead(opened.uid,opened.latest);
  }
  document.addEventListener?.('visibilitychange',reportRead);

  function online() {
    return network.navigator?.onLine !== false;
  }
  function sync() {
    const valid = !!opened && auth.currentUser?.uid === opened.self;
    const allowed = valid && opened.verified && online() &&
      (role === 'driver' || opened.ready);
    subtitle.textContent = role === 'admin' && valid
      ? (opened.ready ? 'Ready for a trip · Private chat' : 'Off duty · Private chat')
      : 'Private conversation';
    input.disabled = !allowed || !!opened?.sending;
    send.disabled = input.disabled;
    status.textContent = !valid ? '' :
      opened.feedback || (!opened.verified ? about :
        !online() ? copy.offline : role === 'admin' && !opened.ready ? copy.notReady : about);
  }
  function reset() {
    opened = null;
    const unsubscribe = stop;
    stop = null;
    unsubscribe?.();
    transcript.replaceChildren();
    input.value = '';
    title.textContent = '';
    badge.textContent = 'CD';
    about = '';
    container.hidden = true;
    leaveViewport();
    sync();
  }
  function open(uid, { name = '', ready = false } = {}) {
    const self = auth.currentUser?.uid;
    if (disposed) return;
    if (!uid || !self || (role === 'driver' ? uid !== self : uid === self)) {
      reset();
      return;
    }
    if (opened?.uid === uid && opened.self === self && !opened.failed) {
      setReady(ready);
      if (role === 'admin') title.textContent = 'Chat with ' + (name || 'driver');
      return;
    }
    reset();
    const messages = collection(db, 'driverChats', uid, 'messages');
    const thread = opened = { uid, self, ready, messages, verified: false, feedback: '', sending: false };
    title.textContent = role === 'admin' ? 'Chat with ' + (name || 'driver') : 'Chat with Admin';
    if (role === 'admin' && name.trim()) badge.textContent = Array.from(name.trim())[0].toUpperCase();
    about = copy.loading;
    container.hidden = false;
    enterViewport();
    sync();
    stop = onSnapshot(
      query(messages, orderBy('createdAt', 'desc'), limit(PAGE_SIZE)),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (opened !== thread || auth.currentUser?.uid !== self || snapshot.metadata.fromCache) return;
        thread.verified = true;
        const messages = snapshot.docs.filter((d) => !d.metadata.hasPendingWrites);
        const nearBottom = transcript.childElementCount === 0 ||
          transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 64;
        const oldOffset = transcript.scrollTop;
        transcript.replaceChildren(...messages.slice().reverse().map((entry) => {
          const m = entry.data();
          const item = node(container, 'li', null, 'chat-message');
          const own = m.senderUid === self;
          item.classList.toggle('chat-own', own);
          const header = node(container, 'strong', own ? 'You' : m.role === 'admin' ? 'Admin' : 'Driver');
          header.className = 'chat-sender';
          const time = m.createdAt?.toDate();
          if (time) {
            const clock = node(container, 'time', new Intl.DateTimeFormat(undefined, {
              month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
            }).format(time));
            clock.dateTime = time.toISOString();
            header.append(clock);
          }
          item.append(header, node(container, 'p', m.text, 'chat-text'));
          return item;
        }));
        transcript.scrollTop = nearBottom ? transcript.scrollHeight : oldOffset;
        about = messages.length ? '' : 'No messages yet.';
        sync();
        thread.latest = messages[0]?.id;
        reportRead();
      },
      () => {
        if (opened !== thread) return;
        thread.verified = false;
        thread.failed = true;
        thread.feedback = '';
        transcript.replaceChildren();
        input.value = '';
        about = copy.unavailable;
        sync();
      },
    );
  }
  function setReady(ready) {
    if (!opened) return;
    opened.ready = !!ready;
    sync();
  }
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const thread = opened;
    const text = input.value.trim();
    if (!thread || send.disabled || !text || text.length > MESSAGE_LIMIT) return;
    thread.feedback = '';
    thread.sending = true;
    sync();
    const ref = doc(thread.messages);
    try {
      // Transactions fail offline rather than queuing a private send silently.
      // Each retry retains the exact same document ID and recipient.
      await runTransaction(db, async (tx) => {
        if (opened !== thread || auth.currentUser?.uid !== thread.self ||
            (role === 'admin' && !thread.ready)) throw Error('Thread changed');
        tx.set(ref, { senderUid: thread.self, role, text, createdAt: serverTimestamp() });
        tx.set(doc(db,'chatInbox',thread.uid), {
          messageId: ref.id, senderRole: role, updatedAt: serverTimestamp(),
        });
      });
      if (opened === thread) input.value = '';
    } catch (error) {
      if (opened === thread) {
        thread.feedback = error?.code === 'permission-denied' ? copy.denied : copy.failed;
      }
    } finally {
      if (opened === thread) {
        thread.sending = false;
        sync();
      }
    }
  });
  input.addEventListener('input', () => {
    if (!opened?.feedback) return;
    opened.feedback = '';
    sync();
  });
  network.addEventListener('online', sync);
  network.addEventListener('offline', sync);
  reset();
  return {
    open,
    close: reset,
    setReady,
    dispose() {
      disposed = true;
      reset();
      network.removeEventListener('online', sync);
      network.removeEventListener('offline', sync);
      network.removeEventListener('keydown',keydown);
      document.removeEventListener?.('visibilitychange',reportRead);
    },
  };
}
