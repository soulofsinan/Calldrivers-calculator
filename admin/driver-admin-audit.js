// Account activity is authorized and paired with driver changes by Firestore rules.
export const accountActions=Object.freeze({
  approved:'Approved driver',
  blocked:'Blocked driver',
  unblocked:'Unblocked driver',
  profile_locked:'Locked profile editing',
  profile_unlocked:'Unlocked profile editing',
  deleted:'Removed driver account',
  managed_created:'Created managed driver',
  managed_renamed:'Changed managed username',
});

export function queueDriverAdminEvent(writer,{db,sdk,driverUid,adminUid,action},change){
  if(!Object.hasOwn(accountActions,action)||!driverUid||!adminUid)throw Error('Invalid driver account action.');
  const event=sdk.doc(sdk.collection(db,'driverAdminAudit'));
  writer.set(event,{driverUid,adminUid,action,changedAt:sdk.serverTimestamp()});
  return {...change,lastAdminEvent:event.id};
}

export async function setDriverProfileLock(db,sdk,adminUid,driverUid,locked){
  const batch=sdk.writeBatch(db);
  batch.update(sdk.doc(db,'drivers',driverUid),queueDriverAdminEvent(batch,{
    db,sdk,driverUid,adminUid,action:locked?'profile_locked':'profile_unlocked',
  },{profileLocked:locked}));
  await batch.commit();
}

export function mountDriverAdminAudit(parent,{auth,db,sdk,driverLabel=()=>''}){
  const document=parent.ownerDocument;
  function el(tag,text='',cls=''){
    const node=document.createElement(tag);
    if(text)node.textContent=text;
    if(cls)node.className=cls;
    return node;
  }
  const section=el('details','','cd-settings-group cd-account-activity');
  const summary=el('summary','Driver account activity');
  const hint=el('p','Recent driver account changes recorded by this app. Older activity and password changes are not included.','cd-settings-note');
  const refresh=el('button','Refresh activity','cd-settings-action');refresh.type='button';
  const more=el('button','Load older activity','cd-settings-action');more.type='button';more.hidden=true;
  const status=el('p','','small');status.setAttribute('role','status');
  const list=el('ol','','cd-account-activity-list');
  section.append(summary,hint,refresh,status,list,more);
  section.hidden=true;parent.append(section);
  let user=null,generation=0,cursor=null,count=0;
  const dateFormat=new Intl.DateTimeFormat('en-IN',{
    dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata',
  });
  function appendRow(record){
    const item=el('li');
    const title=Object.hasOwn(accountActions,record.action)?accountActions[record.action]:'Driver account changed';
    const ref=typeof record.driverUid==='string'?record.driverUid.slice(-8):'';
    const driver=driverLabel(record.driverUid)||('Driver '+(ref?'…'+ref:'(reference unavailable)'));
    const actor=record.adminUid===user?.uid?'You':'Another administrator';
    item.append(el('strong',title),el('span',driver+' · '+actor,'small'));
    const date=record.changedAt?.toDate?.();
    if(date instanceof Date&&Number.isFinite(date.valueOf())){
      const moment=el('time',dateFormat.format(date)+' IST','small');
      moment.dateTime=date.toISOString();item.append(moment);
    }
    list.append(item);
  }
  async function load(older=false){
    if(!user||auth.currentUser!==user||!section.open||older&&!cursor)return;
    const acting=user,token=++generation;
    const active=()=>acting===user&&auth.currentUser===acting&&token===generation&&section.open;
    refresh.disabled=more.disabled=true;
    if(!older){cursor=null;count=0;list.replaceChildren();more.hidden=true;}
    status.textContent='Loading driver activity…';
    try{
      const {getDocsFromServer,collection,query,orderBy,startAfter,limit}=sdk;
      const snapshot=await getDocsFromServer(query(collection(db,'driverAdminAudit'),orderBy('changedAt','desc'),
        ...(older?[startAfter(cursor)]:[]),limit(25)));
      if(!active())return;
      snapshot.docs.forEach(row=>appendRow(row.data()));
      count+=snapshot.docs.length;
      cursor=snapshot.docs.length===25?snapshot.docs.at(-1):null;
      more.hidden=!cursor;
      status.textContent=count?'Showing '+count+' recent account changes.':'No recorded account changes yet.';
    }catch{
      if(active())status.textContent='Could not load driver activity. Check your connection and try again.';
    }finally{if(active())refresh.disabled=more.disabled=false;}
  }
  function clear(){
    generation++;cursor=null;count=0;list.replaceChildren();status.textContent='';
    refresh.disabled=more.disabled=false;more.hidden=true;
  }
  refresh.onclick=()=>load();
  more.onclick=()=>load(true);
  section.addEventListener('toggle',()=>{if(section.open)void load();else clear();});
  function close(){
    user=null;section.hidden=true;section.open=false;clear();
  }
  return {open(next){close();if(next?.emailVerified){user=next;section.hidden=false;}},close,dispose(){close();section.remove();}};
}
