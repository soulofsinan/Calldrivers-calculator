import {emptyTripFilters,filterTripRows,tripDateBounds} from './admin/operations-filters.js?v=3.3.15';
export const liveTrip=status=>['offered','accepted','started'].includes(status);
export function tripMoves(role,status){
 if(role==='admin')return liveTrip(status)?['cancelled']:[];
 return role==='driver'?({offered:['accepted','rejected'],accepted:['started','cancelled'],started:['completed','cancelled']})[status]||[]:[];
}
export function tripDetails(raw){
 const result={};for(const [name,max,required] of [['pickup',300,true],['dropoff',300,true],['amountNotes',300,false],['notes',1000,false]]){
  const value=String(raw[name]??'').trim();if((required&&!value)||value.length>max)throw Error('Enter valid '+(name==='dropoff'?'drop-off':name==='amountNotes'?'fare notes':name)+' (max '+max+' characters).');result[name]=value;
 }
 const phone=String(raw.customerPhone??'').trim().replace(/[\s()-]/g,'');
 if(!/^\+?[0-9]{10,15}$/.test(phone))throw Error('Enter a valid customer phone number (10–15 digits).');
 result.customerPhone=phone;
 const fare=String(raw.amount??'').trim();
 if(fare&&!/^\d{1,7}(?:\.\d{1,2})?$/.test(fare))throw Error('Enter a valid optional fare in rupees (up to two decimal places).');
 result.amountPaise=fare?Math.round(Number(fare)*100):null;
 return result;
}
export function assignTrip(db,sdk,adminUid,driverUid,raw,stillActive){
 const details=tripDetails(raw);
 if(!adminUid||!driverUid||driverUid===adminUid)throw Error('Select an approved driver.');
 const ref=sdk.doc(sdk.collection(db,'trips')),pointer=sdk.doc(db,'tripAssignments',driverUid);
 return sdk.runTransaction(db,async tx=>{
  const snap=await tx.get(pointer);
  if(!stillActive())throw Error('Account changed. Reopen Trips.');
  if(snap.exists())throw Error('This driver already has an active trip.');
  tx.set(ref,{...details,driverUid,createdBy:adminUid,status:'offered',createdAt:sdk.serverTimestamp(),updatedAt:sdk.serverTimestamp()});
  tx.set(pointer,{tripId:ref.id});return ref.id;
 });
}
export function changeTrip(db,sdk,actorUid,role,id,next,stillActive){
 const ref=sdk.doc(db,'trips',id);
 return sdk.runTransaction(db,async tx=>{
  const trip=(await tx.get(ref)).data();
  if(!trip||role==='driver'&&trip.driverUid!==actorUid||!tripMoves(role,trip.status).includes(next))throw Error('This trip changed. Check its latest status.');
  const pointer=sdk.doc(db,'tripAssignments',trip.driverUid),assigned=(await tx.get(pointer)).data();
  if(!stillActive()||assigned?.tripId!==id)throw Error('This trip is no longer active.');
  const update={status:next,updatedAt:sdk.serverTimestamp()};
  if(next==='accepted'){update.acceptedAt=sdk.serverTimestamp();update.acceptedBy=actorUid;}
  if(next==='started'){update.startedAt=sdk.serverTimestamp();update.startedBy=actorUid;}
  if(!liveTrip(next)){update.endedAt=sdk.serverTimestamp();update.endedBy=actorUid;}
  tx.update(ref,update);if(!liveTrip(next))tx.delete(pointer);
 });
}
const moveCopy={accepted:'Accept',rejected:'Reject',started:'Start trip',completed:'Complete trip',cancelled:'Cancel trip'};
const statusCopy={offered:'Awaiting acceptance',accepted:'Accepted',rejected:'Rejected',started:'In progress',completed:'Completed',cancelled:'Cancelled'};
export function sortedTrips(rows,filter='all',order='newest'){
 const time=entry=>entry.trip.updatedAt?.toMillis?.()||0;
 return rows.filter(({trip})=>filter==='all'||filter==='active'&&liveTrip(trip.status)||trip.status===filter)
  .sort((a,b)=>Number(liveTrip(b.trip.status))-Number(liveTrip(a.trip.status))||(order==='oldest'?time(a)-time(b):time(b)-time(a)));
}
export function mountTrips(root,{db,auth,sdk,role,ensureTripLocation,onTripState=()=>{},onTrack=()=>{},onSummary=()=>{},onOffer=()=>{},onMoveFailed=()=>{}}){
 const node=(tag,label,cls)=>{const el=root.ownerDocument.createElement(tag);if(label)el.textContent=label;if(cls)el.className=cls;return el;};
 root.classList.add('trip-workspace');
 const title=node('h2','Trips'),status=node('p','','trip-feedback'),list=node('ol','','trip-list');status.setAttribute('role','status');
 const create=node('details','','trip-create');create.open=true;
 create.append(node('summary','Create trip'));
 const form=node('form','','trip-form'),select=node('select');select.required=true;select.name='driver';
 const label=node('label','Driver');label.append(select);form.append(label);
 const fields={};for(const [key,text,max,required,type] of [
  ['customerPhone','Customer number',24,true,'tel'],['pickup','Pickup',300,true,'text'],['dropoff','Drop-off',300,true,'text'],
  ['amount','Amount (₹, optional)',10,false,'text'],['amountNotes','Amount notes (optional)',300,false,'textarea'],['notes','Trip notes (optional)',1000,false,'textarea']]){
  const wrap=node('label',text),input=node(type==='textarea'?'textarea':'input');
  if(type!=='textarea')input.type=type;input.name=key;input.required=required;input.maxLength=max;
  if(key==='amount'){input.inputMode='decimal';input.placeholder='e.g. 850.00';}
  if(key==='customerPhone'){input.inputMode='tel';input.placeholder='+91…';input.autocomplete='off';}
  wrap.append(input);form.append(wrap);fields[key]=input;
 }
 const offer=node('button','Offer trip');offer.type='submit';form.append(offer);create.append(form);
 const filterBox=node('details','','trip-filter');filterBox.append(node('summary','Show sorting & filters'));
 const filter=node('select'),order=node('select');
 for(const [value,name] of [['all','All trips'],['active','Active trips'],...Object.entries(statusCopy)]){const option=node('option',name);option.value=value;filter.append(option);}
 for(const [value,name] of [['newest','Newest first'],['oldest','Oldest first']]){const option=node('option',name);option.value=value;order.append(option);}
 const filterLabel=node('label','Trip status'),orderLabel=node('label','Sort by');filterLabel.append(filter);orderLabel.append(order);filterBox.append(filterLabel,orderLabel);
 filter.name='tripStatus';order.name='tripOrder';filter.onchange=order.onchange=()=>draw();
 const extra={};
 if(role==='admin')for(const [key,name,type,copy] of [
  ['phone','tripCustomerSearch','search','Customer number'],['from','tripFrom','date','Updated from (IST)'],['through','tripThrough','date','Updated through (IST)']
 ]){
  const label=node('label',copy),input=node('input');input.type=type;input.name=name;
  if(key==='phone'){input.autocomplete='off';input.inputMode='tel';input.maxLength=24;}
  input.oninput=()=>draw();label.append(input);filterBox.append(label);extra[key]=input;
 }
 const tripFilters=()=>role==='admin'?Object.fromEntries(Object.entries(extra).map(([key,input])=>[key,input.value])):emptyTripFilters();
 const hint=node('p','Recent trips · active assignments shown first; load older trips to browse history.','small'),heading=node('h3','Trip management');
 const more=node('button','Load older trips','trip-more');more.type='button';more.hidden=true;
 if(role==='admin')root.replaceChildren(title,create,status,heading,filterBox,hint,list,more);else root.replaceChildren(title,status,heading,filterBox,hint,list,more);
 let user=null,generation=0,off,pointerOff,activeOff,rows=[],pinned=new Map(),drivers=[],busy=false,online=false,selectedActive='',lastState=null,offerId='',tracking=new Map(),older=new Map(),cursor=null,hasMore=false,paging=false,pageBase=null,pageFilters=[];
 const active=(t,uid)=>t===generation&&user===uid&&auth.currentUser?.uid===uid;
 const stamp=t=>t?.toDate?.().toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})||'';
 const setState=(state,id='')=>{if(role!=='driver')return;if(state!==lastState){lastState=state;onTripState(state);}const next=state==='offered'?id:'';if(next!==offerId){offerId=next;onOffer(next);}};
 function setDrivers(items){
  const previous=select.value;drivers=items;
  const next=JSON.stringify(items.map(({uid,name,ready})=>[uid,name,ready]));
  if(select.dataset.options!==next){select.dataset.options=next;const placeholder=node('option','Choose a driver');placeholder.value='';
   select.replaceChildren(placeholder,...[...items].sort((a,b)=>Number(b.ready)-Number(a.ready)||a.name.localeCompare(b.name)).map(({uid,name,ready})=>{const el=node('option',(name||'Driver')+' · '+(ready?'Ready':'Off duty / offline'));el.value=uid;return el;}));
   if(items.some(item=>item.uid===previous))select.value=previous;
  }draw();
 }
 function setTracking(items){tracking=new Map(items);draw();}
 function draw(){
  offer.disabled=busy||!drivers.length||!online;
  more.hidden=!hasMore||!sdk.getDocsFromServer||!sdk.startAfter;more.disabled=paging||!online;more.textContent=paging?'Loading…':'Load older trips';
  const combined=new Map(older);for(const r of rows)combined.set(r.id,r);for(const [id,trip] of pinned)combined.set(id,{id,trip});
  // The server-confirmed assignment pointer is authoritative for driver actions, not a cached history row.
  if(role==='admin')onSummary(sortedTrips([...pinned].map(([id,trip])=>({id,trip})),'active','newest'));
  const filters=tripFilters(),validRange=tripDateBounds(filters.from,filters.through)!==null;
  const shown=sortedTrips(filterTripRows([...combined.values()],filters),filter.value,order.value);
  if(role==='admin')hint.textContent=hasMore?'Filters apply to loaded trips. Load older trips to search further back.':'Active assignments appear first. Dates use the last trip update (IST).';
  if(role==='driver'&&selectedActive){const current=combined.get(selectedActive);if(current&&liveTrip(current.trip.status)&&!shown.includes(current))shown.unshift(current);}
  if(!shown.length){list.replaceChildren(node('li',!validRange?'Choose a valid date range.':'No matching trips.'));return;}
  list.replaceChildren(...shown.map(({id,trip})=>{
   const li=node('li','','trip-card');li.dataset.status=trip.status;
   const header=node('div','','trip-card-header');
   header.append(node('h3',role==='driver'&&trip.status==='offered'?'New trip offer':statusCopy[trip.status]||'Trip'),node('span',stamp(trip.updatedAt),'small'));li.append(header);
   if(role==='admin')li.append(node('p','Driver: '+(drivers.find(d=>d.uid===trip.driverUid)?.name||'Driver')));
   if(trip.customerPhone){const valid=/^\+?[0-9]{10,15}$/.test(trip.customerPhone);const contact=node(valid?'a':'span',trip.customerPhone,'trip-call');if(valid)contact.href='tel:'+trip.customerPhone;const p=node('p','Customer: ');p.append(contact);li.append(p);}
   li.append(node('p','Pickup: '+trip.pickup,'pickup'),node('p','Drop-off: '+trip.dropoff,'dropoff'));
   if(Number.isInteger(trip.amountPaise))header.append(node('strong','₹'+(trip.amountPaise/100).toFixed(2),'fare'));
   for(const [field,label] of [['amountNotes','Amount notes: '],['notes','Notes: ']])if(trip[field]){const description=node('p',label+trip[field]);description.dataset.readMore='';description.dataset.readMoreKey='trip:'+id+':'+field;li.append(description);}
   const times=node('details','','trip-times');times.open=role==='admin';times.append(node('summary','Activity history'));
   for(const [key,actor,name] of [['createdAt','createdBy','Offered'],['acceptedAt','acceptedBy','Accepted'],['startedAt','startedBy','Started'],['endedAt','endedBy',trip.status==='rejected'?'Rejected':trip.status==='cancelled'?'Cancelled':'Ended']]){
    if(trip[key]){const by=trip[actor]?(trip[actor]===trip.driverUid?'Driver':'Admin'):'';const line=node('p',name+': '+stamp(trip[key])+' IST','small');if(by)line.append(node('span',' · '+by));times.append(line);}
   }
   const start=trip.startedAt?.toMillis?.(),end=trip.endedAt?.toMillis?.();
   if(start!=null&&end!=null&&end>=start){const mins=Math.floor((end-start)/60000);times.append(node('p','Duration: '+Math.floor(mins/60)+' hr '+(mins%60)+' min','small'));}
   li.append(times);
   const actions=node('div','','trip-actions');
   if(role==='admin'&&liveTrip(trip.status)){
    const p=tracking.get(trip.driverUid);
    if(trip.status==='accepted'||trip.status==='started'){
     li.append(node('p',p?.updatedAt?(p.live?'GPS live · ':'GPS last seen · ')+stamp(p.updatedAt)+' IST':'GPS not available · contact driver','trip-tracking'));
     const track=node('button','Track on map');track.type='button';track.onclick=()=>onTrack(trip.driverUid,id);actions.append(track);
    }else li.append(node('p','Sent · not yet accepted','small'));
   }
   for(const next of tripMoves(role,trip.status)){
    const btn=node('button',moveCopy[next]);btn.type='button';btn.disabled=busy||!online||(role==='driver'&&id!==selectedActive);
    btn.onclick=()=>{
     if((next==='cancelled'||next==='rejected')&&!window.confirm(moveCopy[next]+'?'))return;
     if(busy||!online||!user)return;
     // Permission request must be invoked directly by the click, before any asynchronous wait.
     const needsGPS=role==='driver'&&['accepted','started'].includes(next);
     void run(async(uid,guard)=>{
      if(needsGPS){status.textContent='Checking GPS… Allow location to continue.';if(!ensureTripLocation||!await ensureTripLocation())throw Error('GPS is required. Enable location on your device and try again.');}
      if(!guard())throw Error('Account changed. Reopen Trips.');
      await changeTrip(db,sdk,uid,role,id,next,guard);
     },'Trip updated.',needsGPS);
    };actions.append(btn);
   }li.append(actions);if(role==='driver')li.append(times);return li;
  }));
 }
 async function run(action,ok,needsGPS=false){
  const t=generation,uid=user,guard=()=>active(t,uid);if(!uid||!guard()||busy||!online)return;
  busy=true;status.textContent='Saving…';draw();try{await action(uid,guard);if(guard())status.textContent=ok;}catch(e){if(guard()){if(needsGPS)onMoveFailed();status.textContent=e?.code==='permission-denied'&&needsGPS?'GPS or trip status changed. Enable location and retry.':e?.code?'Could not save. Check access and connection, then try again.':e?.message||'Could not save.';}}finally{if(guard()){busy=false;draw();}}
 }
 more.onclick=async()=>{const t=generation,uid=user;if(!active(t,uid)||paging||!hasMore||!cursor||!online)return;paging=true;draw();try{const snap=await sdk.getDocsFromServer(sdk.query(pageBase,...pageFilters,sdk.orderBy('updatedAt','desc'),sdk.startAfter(cursor),sdk.limit(30)));if(!active(t,uid))return;for(const doc of snap.docs)older.set(doc.id,{id:doc.id,trip:doc.data()});hasMore=snap.docs.length===30;cursor=snap.docs.at(-1)||cursor;}catch{if(active(t,uid))status.textContent='Could not load older trips. Reconnect and retry.';}finally{if(active(t,uid)){paging=false;draw();}}};
 form.onsubmit=e=>{e.preventDefault();if(role!=='admin')return;const target=select.value,raw=Object.fromEntries(Object.entries(fields).map(([key,input])=>[key,input.value]));if(!drivers.some(d=>d.uid===target))return;void run(async(uid,guard)=>{await assignTrip(db,sdk,uid,target,raw,guard);if(guard())form.reset();},'Trip offered. Waiting for driver to accept.');};
 function close(){++generation;off?.();pointerOff?.();activeOff?.();off=pointerOff=activeOff=null;user=null;busy=false;online=false;rows=[];pinned.clear();older.clear();cursor=null;hasMore=false;paging=false;more.hidden=true;selectedActive='';lastState=null;if(offerId){offerId='';onOffer('');}form.reset();for(const input of Object.values(extra))input.value='';filter.value='all';order.value='newest';status.textContent='';list.replaceChildren();root.hidden=true;}
 function open(){
  const uid=auth.currentUser?.uid;if(!uid||user===uid)return;close();user=uid;const t=generation;root.hidden=false;status.textContent='Loading trips…';
  const base=sdk.collection(db,'trips'),filters=role==='driver'?[sdk.where('driverUid','==',uid)]:[];pageBase=base;pageFilters=filters;
  const subscribe=(fallback=false)=>{off=sdk.onSnapshot(sdk.query(base,...filters,...(fallback?[]:[sdk.orderBy('updatedAt','desc')]),sdk.limit(fallback?100:30)),{includeMetadataChanges:true},snapshot=>{
   if(!active(t,uid)||snapshot.metadata.hasPendingWrites)return;
   online=!snapshot.metadata.fromCache&&navigator.onLine;
   rows=snapshot.docs.map(d=>({id:d.id,trip:d.data()}));
   if(online&&!fallback&&!older.size&&!paging){cursor=snapshot.docs.at(-1)||null;hasMore=snapshot.docs.length===30;}
   if(fallback){hasMore=false;hint.textContent='Temporary history view · reopen the app when the trip index is ready.';}else hint.textContent='Recent trips · active assignments shown first; load older trips to browse history.';
   if(role==='driver'&&selectedActive&&online){const terminal=rows.find(r=>r.id===selectedActive&&!liveTrip(r.trip.status));if(terminal)setState(terminal.trip.status);}
   if(status.textContent==='Loading trips…'||!online||status.textContent.startsWith('Offline'))status.textContent=online?'':'Offline · trip actions paused.';draw();
  },e=>{if(!active(t,uid))return;if(!fallback&&role==='driver'&&e?.code==='failed-precondition'){subscribe(true);return;}rows=[];online=false;status.textContent='Could not load trips. Reopen the app or contact Call Drivers.';draw();});};
  subscribe();
  if(role==='admin')activeOff=sdk.onSnapshot(sdk.query(base,sdk.where('status','in',['offered','accepted','started'])),{includeMetadataChanges:true},snapshot=>{
   if(!active(t,uid)||snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)return;
   pinned.clear();for(const doc of snapshot.docs)pinned.set(doc.id,doc.data());draw();
  },()=>{if(active(t,uid)){pinned.clear();draw();}});
  if(role==='driver')pointerOff=sdk.onSnapshot(sdk.doc(db,'tripAssignments',uid),{includeMetadataChanges:true},snapshot=>{
   if(!active(t,uid)||snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)return;
   const id=snapshot.data()?.tripId||'';if(id===selectedActive)return;if(selectedActive&&['accepted','started'].includes(lastState))setState(null);selectedActive=id;activeOff?.();pinned.clear();
   if(!id)setState(null);draw();
   if(id)activeOff=sdk.onSnapshot(sdk.doc(db,'trips',id),{includeMetadataChanges:true},snap=>{
    if(!active(t,uid)||snap.metadata.fromCache||snap.metadata.hasPendingWrites||id!==selectedActive)return;
    if(snap.exists()){const trip=snap.data();pinned.set(id,trip);setState(trip.status,id);}else{pinned.delete(id);setState(null);}draw();
   },()=>{if(active(t,uid)){pinned.delete(id);draw();}});
  },()=>{if(active(t,uid)){pinned.clear();draw();}});
 }
 close();return {open,close,setDrivers,setTracking};
}
