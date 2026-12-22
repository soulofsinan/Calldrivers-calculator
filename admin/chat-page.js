// Admin-only chat list: uses the approved roster and latest inbox markers
// already loaded by the dashboard. It never reads message bodies.
export function chatRows(profiles, { adminUid, displayName, isApproved, isReady, inbox, seen, search='' }) {
  const q = search.trim().toLocaleLowerCase();
  return [...profiles].flatMap(([uid,driver]) => {
    if (uid === adminUid || !isApproved(driver)) return [];
    const name = displayName(driver), username = driver.username || '';
    if (q && !name.toLocaleLowerCase().includes(q) &&
        !username.toLocaleLowerCase().includes(q.replace(/^@/,''))) return [];
    const marker = inbox.get(uid);
    const unread = marker?.senderRole === 'driver' && marker.messageId !== seen(uid);
    return [{
      uid, name, username, ready: !!isReady(uid), unread,
      last: marker?.updatedAt?.toMillis?.() || 0,
    }];
  }).sort((a,b)=>Number(b.unread)-Number(a.unread) || b.last-a.last ||
    Number(b.ready)-Number(a.ready) || a.name.localeCompare(b.name) || a.uid.localeCompare(b.uid));
}

export function mountAdminChatPage(container, { adminUid, displayName, isApproved, isReady, onOpen, portrait,
  storage = () => window.localStorage }) {
  const make = (tag, text, cls) => {
    const el=container.ownerDocument.createElement(tag);
    if (text) el.textContent=text;
    if (cls) el.className=cls;
    return el;
  };
  const title=make('h2','Chats');
  const tip=make('p','Choose an approved driver. You can view conversations anytime and send messages when the driver is ready for a trip.','small');
  const label=make('label','Find a driver');
  const filter=make('input');
  filter.type='search';
  filter.placeholder='Search drivers';
  label.append(filter);
  const list=make('ul',null,'admin-chat-list');
  const empty=make('p',null,'small');
  empty.setAttribute('role','status');
  container.classList.add('admin-chat-page');
  const modes=make('div',null,'pills');
  let mode='All';
  for(const name of ['All','Unread','Ready for trip']){
    const button=make('button',name);
    button.type='button';
    button.onclick=()=>{mode=name;repaint();};
    modes.append(button);
  }
  container.replaceChildren(title,label,modes,empty,list,tip);
  let profiles=new Map(), inbox=new Map();
  const listeners = new Map(), read=new Map();
  const key=(uid)=>'cd-chat-read:'+adminUid+':'+uid;
  const seen=(uid)=>{
    if (read.has(uid)) return read.get(uid);
    try { const id=storage().getItem(key(uid)); if (id) read.set(uid,id); return id; } catch {return null;}
  };
  function repaint() {
    if (container.hidden) return;
    for(const b of modes.children)b.setAttribute('aria-pressed',String(mode===b.textContent));
    const rows=chatRows(profiles,{adminUid,displayName,isApproved,isReady,inbox,seen,search:filter.value||''}).filter(r=>mode==='All'||(mode==='Unread'?r.unread:r.ready));
    const focus=container.ownerDocument.activeElement;
    const active=[...listeners].find(([,button])=>button===focus)?.[0];
    listeners.clear();
    list.replaceChildren(...rows.map((r)=>{
      const li=make('li'), b=make('button',null,'admin-chat-row');
      b.type='button';
      const avatar=make('span',Array.from(r.name.trim())[0]?.toUpperCase()||'D','admin-chat-initial');
      avatar.setAttribute('aria-hidden','true');
      const meta=make('span',null,'admin-chat-person');
      meta.append(make('strong',r.name),make('small',r.username?'@'+r.username:'Driver'));
      const labels=make('span',null,'admin-chat-flags');
      labels.append(make('small',r.ready?'Ready':'Not ready',r.ready?'chat-driver-ready':'chat-driver-off'));
      if (r.unread) labels.append(make('small','New','chat-driver-unread'));
      if(r.last)labels.prepend(make('small',new Date(r.last).toLocaleTimeString('en-IN',{hour:'numeric',minute:'2-digit'})));
      b.append(portrait?.(r.uid,r.name)||avatar,meta,labels);
      b.setAttribute('aria-label',r.name + (r.ready?', ready':', not ready') + (r.unread?', new message':''));
      b.onclick=()=>{
        if (r.uid!==adminUid && isApproved(profiles.get(r.uid))) onOpen(r.uid);
      };
      li.append(b);
      listeners.set(r.uid,b);
      return li;
    }));
    if (active && listeners.has(active)) listeners.get(active).focus({preventScroll:true});
    empty.textContent=rows.length?'':filter.value||mode!=='All'?'No matching approved drivers.':'No approved drivers to chat with.';
  }
  filter.addEventListener('input',repaint);
  return {
    render(next){profiles=next;repaint();},
    setInbox(entries){inbox=new Map(entries.map((e)=>[e.uid,e.data]));repaint();},
    markRead(uid,id){
      if (!uid || !id || seen(uid)===id) return;
      read.set(uid,id);
      try { storage().setItem(key(uid),id); } catch {}
      repaint();
    },
    dispose(){
      filter.removeEventListener('input',repaint);
      profiles=new Map();inbox.clear();read.clear();listeners.clear();
      container.replaceChildren();
      container.hidden=true;
    },
  };
}
