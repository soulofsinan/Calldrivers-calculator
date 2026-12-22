/** Map presentation only. Its caller supplies server-authorized, eligible drivers. */
export function mountDriverPins({L,map,sheet,avatar,onOffer,onMessage}) {
  const d=sheet.ownerDocument, layer=L.layerGroup().addTo(map), pins=new Map();
  let selected='', rendered='';
  const node=(tag,text,cls)=>{
    const el=d.createElement(tag);
    if(text)el.textContent=text;
    if(cls)el.className=cls;
    if(tag==='button')el.type='button';
    return el;
  };
  const button=(name,fn,cls)=>{
    const el=node('button',name,cls);
    el.onclick=fn;
    return el;
  };
  function updateState(pin, active) {
    const el=pin.marker.getElement();
    if(!el)return;
    el.classList.toggle('driver-pin-selected',active);
    el.classList.toggle('driver-pin-stale',!pin.row.live);
    el.setAttribute('aria-pressed',String(active));
    el.setAttribute('aria-label',pin.row.name+(pin.row.live?', GPS live':', last shared location'));
    pin.marker.setZIndexOffset(active?500:0);
  }
  function showCard(pin) {
    if(!pin){sheet.hidden=true;sheet.replaceChildren();rendered='';return;}
    const r=pin.row, signature=JSON.stringify([r.uid,r.name,r.username,r.photo,r.live,r.time,r.accuracy,r.canOffer,r.canMessage]);
    if(rendered===signature)return;
    rendered=signature;
    const head=node('div',null,'driver-map-selection-head');
    const face=avatar(r.photo,r.name);
    face.setAttribute('aria-hidden','true');
    const identity=node('div',null,'driver-map-identity');
    const title=node('h3',r.name);
    identity.append(title);
    if(r.username)identity.append(node('p','@'+r.username,'driver-map-handle'));
    head.append(face,identity,button('Close',()=>select('',{restoreFocus:true}),'driver-map-close'));
    const meta=node('p',null,'driver-map-meta');
    meta.append(node('span',r.live?'GPS live':'Last seen',r.live?'map-gps-live':'map-gps-stale'),
      node('time',r.time||'Time unavailable'));
    if(Number.isFinite(r.accuracy))meta.append(node('span','±'+Math.round(r.accuracy)+' m'));
    const actions=node('div',null,'driver-map-actions');
    if(r.canOffer)actions.append(button('Offer trip',()=>onOffer(r.uid),'driver-map-primary'));
    if(r.canMessage)actions.append(button('Message',()=>onMessage(r.uid)));
    sheet.replaceChildren(head,meta,actions);
    sheet.hidden=false;
  }
  function select(uid,{restoreFocus=false}={}) {
    const previous=selected;
    selected=pins.has(uid)?uid:'';
    if(previous!==selected && pins.has(previous))updateState(pins.get(previous),false);
    if(selected)updateState(pins.get(selected),true);
    showCard(pins.get(selected));
    if(!selected&&restoreFocus)pins.get(previous)?.marker.getElement()?.focus();
    return !!selected;
  }
  function mapClick(){select('');}
  map.on('click',mapClick);
  function add(row) {
    const face=node('span',null,'driver-map-face');
    face.append(avatar(row.photo,row.name));
    const icon=L.divIcon({className:'driver-pin',html:face,iconSize:[42,42],iconAnchor:[21,21]});
    const marker=L.marker(row.point,{icon,keyboard:true,bubblingMouseEvents:false}).addTo(layer);
    const pin={row,face,marker};
    pins.set(row.uid,pin);
    const el=marker.getElement();
    el.setAttribute('role','button');
    el.dataset.driverPin=row.uid;
    el.addEventListener('keydown',event=>{
      if(event.key!=='Enter'&&event.key!==' ')return;
      event.preventDefault();event.stopPropagation();
      select(row.uid);
    });
    marker.on('click',event=>{
      if(event.originalEvent)L.DomEvent.stopPropagation(event.originalEvent);
      select(row.uid);
    });
    updateState(pin,false);
  }
  function update(rows) {
    const ids=new Set(rows.map(row=>row.uid));
    for(const [uid,pin] of pins){
      if(!ids.has(uid)){layer.removeLayer(pin.marker);pins.delete(uid);}
    }
    for(const row of rows){
      const pin=pins.get(row.uid);
      if(!pin){add(row);continue;}
      if(pin.row.point[0]!==row.point[0]||pin.row.point[1]!==row.point[1])pin.marker.setLatLng(row.point);
      if(pin.row.photo!==row.photo||pin.row.name!==row.name)pin.face.replaceChildren(avatar(row.photo,row.name));
      pin.row=row;
      updateState(pin,row.uid===selected);
    }
    if(selected&&!pins.has(selected))select('');
    else if(selected)showCard(pins.get(selected));
  }
  return {update,select,
    close(){select('');map.off('click',mapClick);layer.remove();pins.clear();},
  };
}
