export const liveTrip=status=>['offered','accepted','started'].includes(status);
export function tripMoves(role,status){
 if(role==='admin')return liveTrip(status)?['cancelled']:[];
 return role==='driver'?({offered:['accepted','rejected'],accepted:['started','cancelled'],started:['completed','cancelled']})[status]||[]:[];
}
export function tripDetails(raw){
 const result={};for(const [name,max,required] of [['pickup',300,true],['dropoff',300,true],['notes',1000,false]]){
  const value=String(raw[name]??'').trim();if((required&&!value)||value.length>max)throw Error('Enter valid '+(name==='dropoff'?'drop-off':name)+' (max '+max+' characters).');result[name]=value;
 }return result;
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
  tx.update(ref,{status:next,updatedAt:sdk.serverTimestamp()});if(!liveTrip(next))tx.delete(pointer);
 });
}
const moveCopy={accepted:'Accept',rejected:'Reject',started:'Start trip',completed:'Complete trip',cancelled:'Cancel trip'};
const statusCopy={offered:'Trip offered',accepted:'Accepted',rejected:'Rejected',started:'In progress',completed:'Completed',cancelled:'Cancelled'};
export function mountTrips(root,{db,auth,sdk,role}){
 const node=(tag,label,cls)=>{const el=root.ownerDocument.createElement(tag);if(label)el.textContent=label;if(cls)el.className=cls;return el;};
 root.classList.add('trip-workspace');
 const title=node('h2','Trips'),status=node('p','','trip-feedback'),list=node('ol','','trip-list');status.setAttribute('role','status');
 const form=node('form','','trip-form'),select=node('select');select.required=true;
 const label=node('label','Driver');label.append(select);form.append(label);
 const fields={};for(const [key,text,max] of [['pickup','Pickup',300],['dropoff','Drop-off',300],['notes','Trip notes (optional)',1000]]){
  const wrap=node('label',text),input=node(key==='notes'?'textarea':'input');input.required=key!=='notes';input.maxLength=max;wrap.append(input);form.append(wrap);fields[key]=input;
 }
 const offer=node('button','Offer trip');offer.type='submit';form.append(offer);
 const hint=node('p','Recent trip history · active assignments are shown first.','small');
 if(role==='admin')root.replaceChildren(title,form,status,hint,list);else root.replaceChildren(title,status,hint,list);
 let user=null,generation=0,off,pointerOff,activeOff,rows=[],pinned=new Map(),drivers=[],busy=false,online=true,selectedActive='';
 const active=(t,uid)=>t===generation&&user===uid&&auth.currentUser?.uid===uid;
 const stamp=t=>t?.toDate?.().toLocaleString('en-IN',{timeZone:'Asia/Kolkata'})||'';
 function setDrivers(items){
  const previous=select.value;drivers=items;const placeholder=node('option','Choose a driver');placeholder.value='';
  select.replaceChildren(placeholder,...items.map(({uid,name})=>{const el=node('option',name||'Driver');el.value=uid;return el;}));
  if(items.some(item=>item.uid===previous))select.value=previous;draw();
 }
 function draw(){
  offer.disabled=busy||!drivers.length||!online;
  const combined=new Map(rows.map(r=>[r.id,r]));for(const [id,trip] of pinned)combined.set(id,{id,trip});
  const shown=[...combined.values()].sort((a,b)=>Number(liveTrip(b.trip.status))-Number(liveTrip(a.trip.status))||(b.trip.updatedAt?.toMillis?.()||0)-(a.trip.updatedAt?.toMillis?.()||0));
  if(!shown.length){list.replaceChildren(node('li','No trips yet.'));return;}
  list.replaceChildren(...shown.map(({id,trip})=>{
   const li=node('li','','trip-card');if(role==='admin')li.append(node('p',drivers.find(d=>d.uid===trip.driverUid)?.name||'Driver'));
   li.append(node('h3',statusCopy[trip.status]||'Trip'),node('p','Pickup: '+trip.pickup),node('p','Drop-off: '+trip.dropoff));
   if(trip.notes)li.append(node('p',trip.notes));li.append(node('p',stamp(trip.updatedAt),'small'));
   const actions=node('div','','trip-actions');
   for(const next of tripMoves(role,trip.status)){
    const btn=node('button',moveCopy[next]);btn.type='button';btn.disabled=busy||!online;
    btn.onclick=()=>{if((next==='cancelled'||next==='rejected')&&!window.confirm(moveCopy[next]+'?'))return;void run((uid,guard)=>changeTrip(db,sdk,uid,role,id,next,guard),'Trip updated.');};actions.append(btn);
   }li.append(actions);return li;
  }));
 }
 async function run(action,ok){
  const t=generation,uid=user,guard=()=>active(t,uid);if(!uid||!guard()||busy||!online)return;
  busy=true;status.textContent='Saving…';draw();try{await action(uid,guard);if(guard())status.textContent=ok;}catch(e){if(guard())status.textContent=e?.code?'Could not save. Check access and connection, then try again.':e?.message||'Could not save.';}finally{if(guard()){busy=false;draw();}}
 }
 form.onsubmit=e=>{e.preventDefault();if(role!=='admin')return;const target=select.value,raw=Object.fromEntries(Object.entries(fields).map(([key,input])=>[key,input.value]));if(!drivers.some(d=>d.uid===target))return;void run(async(uid,guard)=>{await assignTrip(db,sdk,uid,target,raw,guard);if(guard())form.reset();},'Trip offered.');};
 function close(){++generation;off?.();pointerOff?.();activeOff?.();off=pointerOff=activeOff=null;user=null;busy=false;rows=[];pinned.clear();selectedActive='';form.reset();status.textContent='';list.replaceChildren();root.hidden=true;}
 function open(){
  const uid=auth.currentUser?.uid;if(!uid||user===uid)return;close();user=uid;const t=generation;root.hidden=false;status.textContent='Loading trips…';
  const base=sdk.collection(db,'trips'),filters=role==='driver'?[sdk.where('driverUid','==',uid)]:[];
  const subscribe=(fallback=false)=>{off=sdk.onSnapshot(sdk.query(base,...filters,...(fallback?[]:[sdk.orderBy('updatedAt','desc')]),sdk.limit(fallback?100:30)),{includeMetadataChanges:true},snapshot=>{
   if(!active(t,uid)||snapshot.metadata.hasPendingWrites)return;
   online=!snapshot.metadata.fromCache&&navigator.onLine;
   rows=snapshot.docs.map(d=>({id:d.id,trip:d.data()}));
   if(status.textContent==='Loading trips…'||!online||status.textContent.startsWith('Offline'))status.textContent=online?'':'Offline · trip actions paused.';draw();
  },e=>{if(!active(t,uid))return;if(!fallback&&role==='driver'&&e?.code==='failed-precondition'){subscribe(true);return;}rows=[];online=false;status.textContent='Could not load trips. Reopen the app or contact Call Drivers.';draw();});};
  subscribe();
  if(role==='admin')activeOff=sdk.onSnapshot(sdk.query(base,sdk.where('status','in',['offered','accepted','started'])),{includeMetadataChanges:true},snapshot=>{
   if(!active(t,uid)||snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)return;
   pinned.clear();for(const doc of snapshot.docs)pinned.set(doc.id,doc.data());draw();
  },()=>{if(active(t,uid)){pinned.clear();draw();}});
  if(role==='driver')pointerOff=sdk.onSnapshot(sdk.doc(db,'tripAssignments',uid),{includeMetadataChanges:true},snapshot=>{
   if(!active(t,uid)||snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites)return;
   const id=snapshot.data()?.tripId||'';if(id===selectedActive)return;selectedActive=id;activeOff?.();pinned.clear();draw();
   if(id)activeOff=sdk.onSnapshot(sdk.doc(db,'trips',id),{includeMetadataChanges:true},snap=>{
    if(!active(t,uid)||snap.metadata.fromCache||snap.metadata.hasPendingWrites||id!==selectedActive)return;
    if(snap.exists())pinned.set(id,snap.data());else pinned.delete(id);draw();
   },()=>{if(active(t,uid)){pinned.delete(id);draw();}});
  },()=>{if(active(t,uid)){pinned.clear();draw();}});
 }
 close();return {open,close,setDrivers};
}
