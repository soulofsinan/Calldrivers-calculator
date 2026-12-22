import { ATTACHMENT, validMedia, compressChatPhoto, startChatRecording } from './chat-media.js?v=3.2.0';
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
  const { collection, doc, limit, onSnapshot, orderBy, query, runTransaction, serverTimestamp, getDocFromServer, Bytes } = sdk;
  const supportsMedia = !!getDocFromServer && !!Bytes;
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
  // Native dialler: this is a regular phone call, not an in-app VoIP service.
  const call=role==='driver'?node(container,'a','☎','chat-call'):null;
  if(call){call.href='tel:+919388813777';call.setAttribute('aria-label','Call Call Drivers');call.title='Call Call Drivers';header.append(call);}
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
  const button = (label,cls) => {
    const el=node(container,'button',label,cls);
    el.type='button';
    return el;
  };
  const controls=node(container,'div',null,'chat-media-controls');
  controls.hidden=!supportsMedia;
  const photo=button('Add photo','chat-attachment-button chat-photo-pick');
  const photoMark=node(container,'span','＋','chat-photo-pick-icon');
  photoMark.setAttribute('aria-hidden','true');
  photo.prepend?.(photoMark);
  const record=button('Record voice','chat-attachment-button');
  record.hidden=!network.MediaRecorder || !network.navigator?.mediaDevices?.getUserMedia;
  const picker=node(container,'input');
  picker.type='file';
  picker.accept='image/jpeg,image/png,image/webp,image/heic,image/heif';
  picker.hidden=true;
  const stage=node(container,'div',null,'chat-media-stage');
  stage.hidden=true;
  const preview=node(container,'div',null,'chat-media-preview');
  const mediaCopy=node(container,'div',null,'chat-media-stage-copy');
  const mediaTitle=node(container,'strong','Attachment preview');
  const mediaHint=node(container,'p','Only sent when you tap Send.','chat-media-stage-hint');
  mediaCopy.append(mediaTitle,mediaHint);
  const mediaActions=node(container,'div',null,'chat-media-stage-actions');
  const sendMediaButton=button('Send attachment','chat-send');
  const replaceMediaButton=button('Replace photo','chat-attachment-button');
  const cancelMediaButton=button('Discard','chat-attachment-button');
  mediaActions.append(sendMediaButton,replaceMediaButton,cancelMediaButton);
  mediaCopy.append(mediaActions);
  stage.append(preview,mediaCopy);
  controls.append(photo,record,picker,stage);
  form.append(controls);
  const viewer=node(container,'div',null,'chat-media-viewer');
  viewer.hidden=true;
  viewer.setAttribute('aria-label','Attachment');
  const viewerClose=button('Close attachment','chat-attachment-button');
  const viewerContent=node(container,'div',null,'chat-media-view-content');
  viewerContent.setAttribute('aria-live','polite');
  viewer.append(viewerClose,viewerContent);
  container.classList.add('driver-chat');
  container.replaceChildren(header, transcript, status, form,viewer);
  let opened = null, stop = null, about = '';
  let disposed = false;
  let draft = null, recorder = null, stageRevision = 0, processing = false, starting = false, stageUrl='';
  let viewUrl='', viewRevision=0, viewOpener=null, viewPhoto=null;
  const rows=new Map(), photosByNode=new Map(), visiblePhotos=new Set();
  let photoReads=0;
  const observer=network.IntersectionObserver ? new network.IntersectionObserver(entries=>{
    for(const item of entries){
      const photo=photosByNode.get(item.target);
      if (!photo || photo.state!=='idle') continue;
      if(item.isIntersecting)visiblePhotos.add(photo);
      else visiblePhotos.delete(photo);
    }
    pumpPhotos();
  },{root:transcript,threshold:.1}) : null;
  const sameThread=(thread)=>opened===thread && auth.currentUser?.uid===thread.self;
  const revoke=(url)=>{if(url)network.URL.revokeObjectURL(url);};
  function closeViewer(restore=true){
    ++viewRevision;
    const opener=viewOpener;
    viewOpener=null;
    viewPhoto=null;
    viewer.hidden=true;
    viewerContent.replaceChildren();
    revoke(viewUrl);viewUrl='';
    if(restore && opener?.isConnected)opener.focus({preventScroll:true});
  }
  function clearDraft(){
    ++stageRevision;
    recorder?.cancel();
    recorder=null;
    starting=processing=false;
    picker.value='';
    draft=null;
    stage.hidden=true;
    preview.replaceChildren();
    revoke(stageUrl);stageUrl='';
  }
  function attachmentElement(kind,url){
    const el=node(container,kind==='voice'?'audio':'img');
    el.src=url;
    if(kind==='voice') {el.controls=true;el.preload='none';}
    else el.alt='Chat photo';
    return el;
  }
  function stageDraft(kind,blob){
    revoke(stageUrl);
    stageUrl=network.URL.createObjectURL(blob);
    draft={kind,blob};
    stage.dataset && (stage.dataset.kind=kind);
    mediaTitle.textContent=kind==='photo'?'Photo preview':'Voice note preview';
    preview.replaceChildren(attachmentElement(kind,stageUrl));
    stage.hidden=false;
    opened.feedback=kind==='photo'?'Photo ready to send.':'Voice note ready to send.';
    sync();
  }
  async function getAttachment(thread,entryId,message){
    const snap=await getDocFromServer(doc(db,'driverChats',thread.uid,'media',entryId));
    const data=snap.data(), bytes=data?.bytes?.toUint8Array?.();
    if(data?.kind!==message.kind || data?.senderUid!==message.senderUid ||
       !validMedia(data.kind,data.mime,bytes?.byteLength)) throw Error('Missing attachment');
    return new Blob([bytes],{type:data.mime});
  }
  function showViewer(trigger){
    closeViewer(false);
    viewOpener=trigger;
    viewer.hidden=false;
    viewerClose.focus?.({preventScroll:true});
    return viewRevision;
  }
  async function openViewer(thread,entryId,message,trigger){
    if(!sameThread(thread) || !thread.verified || !supportsMedia || !entryId)return;
    const revision=showViewer(trigger);
    const current=()=>sameThread(thread) && thread.verified && revision===viewRevision;
    viewerContent.textContent='Loading attachment…';
    try{
      const data=await getAttachment(thread,entryId,message);
      if(!current())return;
      viewUrl=network.URL.createObjectURL(data);
      viewerContent.replaceChildren(attachmentElement(message.kind,viewUrl));
    }catch{
      if(current())viewerContent.textContent='Attachment unavailable. Check your connection and try again.';
    }
  }
  function enlargePhoto(row) {
    if(!sameThread(row.thread) || !row.thread.verified || row.state!=='loaded' || !row.url)return;
    showViewer(row.trigger);
    viewPhoto=row;
    viewerContent.replaceChildren(attachmentElement('photo',row.url));
  }
  function photoLabel(row,text){
    row.status.textContent=text;
    row.status.hidden=!text;
    row.trigger.setAttribute('aria-label',text || 'Enlarge chat photo');
  }
  function pumpPhotos(){
    if(photoReads>=2)return;
    for(const row of visiblePhotos){
      visiblePhotos.delete(row);
      if(photoReads>=2){visiblePhotos.add(row);break;}
      if(row.state==='idle')void loadPhoto(row);
    }
  }
  async function loadPhoto(row){
    const current=()=>!row.removed && sameThread(row.thread) && row.thread.verified;
    if(!current() || !['idle','failed'].includes(row.state))return;
    if(photoReads>=2){
      row.state='idle';
      visiblePhotos.add(row);
      photoLabel(row,'Photo queued');
      return;
    }
    visiblePhotos.delete(row);
    observer?.unobserve(row.element);
    row.state='loading';
    photoReads++;
    photoLabel(row,'Loading photo…');
    try{
      const blob=await getAttachment(row.thread,row.id,row.message);
      if(!current())return;
      row.url=network.URL.createObjectURL(blob);
      const image=attachmentElement('photo',row.url);
      image.decoding='async';
      image.addEventListener('load',()=>{
        if(!current() || !image.naturalWidth || !image.naturalHeight)return;
        const pin=transcript.scrollHeight-transcript.scrollTop-transcript.clientHeight<64;
        const ratio=Math.max(.8,Math.min(1.8,image.naturalWidth/image.naturalHeight));
        row.trigger.style.setProperty('--photo-ratio',String(ratio));
        if(pin)transcript.scrollTop=transcript.scrollHeight;
      },{once:true});
      image.addEventListener('error',()=>{
        if(!current() || row.state!=='loaded')return;
        if(viewPhoto===row)closeViewer(false);
        revoke(row.url);row.url='';
        row.state='failed';
        image.remove();
        photoLabel(row,'Photo unavailable · Retry');
      },{once:true});
      row.trigger.prepend(image);
      row.state='loaded';
      photoLabel(row,'');
    }catch{
      if(current()){
        row.state='failed';
        photoLabel(row,'Photo unavailable · Retry');
      }
    }finally{
      photoReads--;
      pumpPhotos();
    }
  }
  function untrack(row){
    row.removed=true;
    if(row.state){
      observer?.unobserve(row.element);
      photosByNode.delete(row.element);
      visiblePhotos.delete(row);
      if(viewPhoto===row)closeViewer(false);
      revoke(row.url);
    }
  }
  function clearRows(){
    for(const row of rows.values())untrack(row);
    rows.clear();
    transcript.replaceChildren();
  }
  viewerClose.addEventListener('click',()=>closeViewer());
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
      if(!viewer.hidden)closeViewer();
      else dismiss();
    } else if (event.key === 'Tab' && anchor) {
      const liveToast = document.querySelector('.chat-toast:not([hidden])');
      const buttons = (viewer.hidden
        ? [back,...(call?[call]:[]),...(transcript.querySelectorAll?.('button')||[]),input,send,
            photo,record,...(stage.querySelectorAll?.('button,audio[controls]')||[]),
            ...(dock?.querySelectorAll('a[href],button')||[]),...(liveToast?.querySelectorAll('button')||[])]
        : [viewerClose,...(viewerContent.querySelectorAll?.('audio[controls]')||[])]).filter(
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
    photo.disabled = input.disabled || !!recorder || starting || processing || !!draft;
    record.disabled = recorder ? false : photo.disabled;
    record.textContent = recorder ? 'Stop recording' : starting ? 'Waiting for microphone…' : 'Record voice';
    sendMediaButton.disabled = input.disabled || !draft || processing;
    replaceMediaButton.hidden=draft?.kind!=='photo';
    replaceMediaButton.disabled=input.disabled || processing;
    sendMediaButton.textContent = draft?.kind==='voice'?'Send voice note':'Send photo';
    cancelMediaButton.disabled = !!opened?.sending;
    status.textContent = !valid ? '' :
      opened.feedback || (!opened.verified ? about :
        !online() ? copy.offline : role === 'admin' && !opened.ready ? copy.notReady : about);
  }
  function reset() {
    opened = null;
    clearDraft();
    closeViewer(false);
    const unsubscribe = stop;
    stop = null;
    unsubscribe?.();
    clearRows();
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
        const nextIds=new Set(messages.map(entry=>entry.id).filter(Boolean));
        for(const [id,row] of rows)if(!nextIds.has(id)){
          untrack(row);
          row.element.remove();
          rows.delete(id);
        }
        const items=messages.slice().reverse().map((entry) => {
          if(entry.id && rows.has(entry.id))return rows.get(entry.id).element;
          const m = entry.data();
          const item = node(container, 'li', null, 'chat-message');
          const own = m.senderUid === self;
          item.classList.toggle('chat-own', own);
          const header = node(container, 'strong', own ? 'You' : m.role === 'admin' ? 'Admin' : 'Driver');
          header.className = 'chat-sender';
          const time = m.createdAt?.toDate();
          const row={element:item};
          if(entry.id)rows.set(entry.id,row);
          const photoMessage=supportsMedia && m.kind==='photo' && entry.id;
          let clock;
          if (time) {
            clock = node(container, 'time', new Intl.DateTimeFormat(undefined, {
              ...(!photoMessage?{month:'short',day:'numeric'}:{}),hour:'numeric',minute:'2-digit',
            }).format(time));
            clock.dateTime = time.toISOString();
            clock.title=time.toLocaleString();
            if(!photoMessage)header.append(clock);
          }
          item.append(header);
          if(photoMessage){
            item.classList.add('chat-photo-message');
            const trigger=button('','chat-photo-bubble');
            const status=node(container,'span',null,'chat-photo-state');
            status.setAttribute('aria-live','polite');
            trigger.append(status);
            if(clock){
              clock.className='chat-photo-time';
              trigger.append(clock);
            }
            item.append(trigger);
            Object.assign(row,{trigger,status,thread,id:entry.id,message:m,state:'idle',url:''});
            photoLabel(row,'Load photo');
            trigger.addEventListener('click',()=>{
              if(row.state==='loaded')enlargePhoto(row);
              else void loadPhoto(row);
            });
            photosByNode.set(item,row);
            observer?.observe(item);
          }else{
            item.append(node(container,'p',m.text,'chat-text'));
            if(supportsMedia && m.kind==='voice' && entry.id){
              const display=button('Load voice note','chat-attachment-button');
              display.addEventListener('click',()=>void openViewer(thread,entry.id,m,display));
              item.append(display);
            }
          }
          return item;
        });
        if(transcript.insertBefore && messages.every(entry=>entry.id)){
          for(let index=0;index<items.length;index++){
            const at=transcript.children[index]||null;
            if(at!==items[index])transcript.insertBefore(items[index],at);
          }
        }else transcript.replaceChildren(...items);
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
        clearDraft();
        closeViewer(false);
        clearRows();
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
  async function deliver(thread,text,attachment){
    if (!thread || input.disabled || !text || text.length > MESSAGE_LIMIT) return;
    thread.feedback = '';
    thread.sending = true;
    sync();
    const ref = doc(thread.messages);
    try {
      const media=attachment ? Bytes.fromUint8Array(new Uint8Array(await attachment.blob.arrayBuffer())) : null;
      await runTransaction(db, async (tx) => {
        if (!sameThread(thread) || !thread.verified || (role === 'admin' && !thread.ready))
          throw Error('Thread changed');
        const createdAt=serverTimestamp();
        tx.set(ref, {senderUid:thread.self,role,text,createdAt,...(attachment?{kind:attachment.kind}:{})});
        if(attachment)tx.set(doc(db,'driverChats',thread.uid,'media',ref.id),{
          bytes:media,kind:attachment.kind,mime:attachment.blob.type,createdAt,senderUid:thread.self,
        });
        tx.set(doc(db,'chatInbox',thread.uid),{
          messageId:ref.id,senderRole:role,updatedAt:serverTimestamp(),
        });
      });
      if(sameThread(thread)){
        if(attachment)clearDraft();
        else input.value='';
      }
    } catch (error) {
      if(sameThread(thread))thread.feedback = error?.code === 'permission-denied' ? copy.denied : copy.failed;
    } finally {
      if(sameThread(thread)){
        thread.sending=false;
        sync();
      }
    }
  }
  form.addEventListener('submit', (event)=>{
    event.preventDefault();
    void deliver(opened,input.value.trim(),null);
  });
  photo.addEventListener('click',()=>{if(!photo.disabled)picker.click();});
  replaceMediaButton.addEventListener('click',()=>{if(!replaceMediaButton.disabled)picker.click();});
  picker.addEventListener('change',async ()=>{
    const thread=opened,file=picker.files?.[0];
    if(!thread || !file || (photo.disabled && !(draft?.kind==='photo' && !replaceMediaButton.disabled)))return;
    const revision=++stageRevision;
    const current=()=>sameThread(thread)&&revision===stageRevision;
    processing=true;
    thread.feedback='Preparing photo…';
    sync();
    try{
      const blob=await compressChatPhoto(file,document,network);
      if(current())stageDraft('photo',blob);
    }catch(error){
      if(current())thread.feedback=error.message;
    }finally{
      if(current()){processing=false;picker.value='';sync();}
    }
  });
  record.addEventListener('click',async ()=>{
    if(recorder){recorder.stop();return;}
    const thread=opened;
    if(!thread || record.disabled)return;
    const revision=++stageRevision;
    const current=()=>sameThread(thread)&&revision===stageRevision;
    starting=true;
    thread.feedback='Waiting for microphone permission…';
    sync();
    try{
      const activeRecording=await startChatRecording(network,{
        stillActive:current,
        onReady(blob){recorder=null;starting=false;stageDraft('voice',blob);},
        onError(message){recorder=null;starting=false;thread.feedback=message;sync();},
      });
      if(!current()){activeRecording?.cancel();return;}
      recorder=activeRecording;
      starting=false;
      if(recorder)thread.feedback='Recording voice note (30 seconds max). Tap Stop recording when done.';
    }catch(error){
      if(current()){
        starting=false;
        thread.feedback=error?.name==='NotAllowedError'
          ? 'Microphone permission was not granted. Check your phone or browser settings.'
          : 'Microphone unavailable. Check microphone access and try again.';
      }
    }finally{if(current())sync();}
  });
  cancelMediaButton.addEventListener('click',()=>{
    if(!opened || opened.sending)return;
    clearDraft();
    opened.feedback='';
    sync();
  });
  sendMediaButton.addEventListener('click',()=>{
    if(draft && !sendMediaButton.disabled)void deliver(opened,ATTACHMENT[draft.kind].name,draft);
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
      observer?.disconnect();
      network.removeEventListener('online', sync);
      network.removeEventListener('offline', sync);
      network.removeEventListener('keydown',keydown);
      document.removeEventListener?.('visibilitychange',reportRead);
    },
  };
}
