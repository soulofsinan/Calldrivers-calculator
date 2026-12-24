// Local, deliberate WhatsApp drafts only. No network or persistent storage.
export const MAX_CONTACTS=80,MAX_SELECTED=8,MAX_FILE_BYTES=256*1024;
export function normalizePhone(raw){
 let p=String(raw??'').trim().replace(/^tel:/i,'');
 if(!/^[+\d() .-]+$/.test(p))return '';
 p=p.replace(/[() .-]/g,'');
 if(/^00\d{8,15}$/.test(p))p='+'+p.slice(2);
 if(/^0[6-9]\d{9}$/.test(p))p=p.slice(1);
 if(/^[6-9]\d{9}$/.test(p))p='+91'+p;
 else if(/^91[6-9]\d{9}$/.test(p))p='+'+p;
 if(!/^\+[1-9]\d{7,14}$/.test(p))return '';
 if(p.startsWith('+91')&&!/^\+91[6-9]\d{9}$/.test(p))return '';
 return p;
}
const cleanName=s=>String(s??'').replace(/\\[nN]/g,' ').replace(/\\([,;\\])/g,'$1').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,80);
export function parseVCF(text){
 if(typeof text!=='string'||new TextEncoder().encode(text).length>MAX_FILE_BYTES)throw Error('Choose a vCard file under 256 KB.');
 const lines=text.replace(/\r\n?/g,'\n').replace(/\n[ \t]/g,'').split('\n');
 const entries=[],seen=new Set();let card=null,skipped=0,truncated=false;
 for(const line of lines){
  if(/^BEGIN:VCARD\s*$/i.test(line)){card={name:'',numbers:[]};continue;}
  if(/^END:VCARD\s*$/i.test(line)){
   if(card){
    for(const number of card.numbers){
     if(seen.has(number)){skipped++;continue;}
     if(entries.length>=MAX_CONTACTS){truncated=true;break;}
     seen.add(number);entries.push({name:card.name,phone:number});
    }
   }card=null;continue;
  }
  if(!card)continue;
  const colon=line.indexOf(':');if(colon<0)continue;
  const property=line.slice(0,colon),value=line.slice(colon+1);
  const name=property.split(';')[0].split('.').at(-1).toUpperCase();
  if(name==='FN'&&!/ENCODING=(QUOTED-PRINTABLE|BASE64|B)(;|$)/i.test(property))card.name=cleanName(value);
  if(name==='TEL'){
   const phone=normalizePhone(value);
   if(!phone||card.numbers.length>=12){skipped++;continue;}
   card.numbers.push(phone);
  }
 }
 return {entries,skipped,truncated};
}
export function draftText(message,link=''){
 const plain=String(message??'').trim(),url=String(link??'').trim();
 if(plain.length>1000||url.length>500)throw Error('Message: 1,000 characters; link: 500 maximum.');
 if(url){
  let parsed;try{parsed=new URL(url);}catch{throw Error('Enter a complete https:// link.');}
  if(parsed.protocol!=='https:'||parsed.username||parsed.password||/\s/.test(url))throw Error('Enter a complete https:// link.');
 }
 return [plain,url].filter(Boolean).join('\n');
}
export function draftURL(phone,message,link){
 const verified=normalizePhone(phone),text=draftText(message,link);
 if(!verified||!text)throw Error('Select a valid number and write a message.');
 return 'https://wa.me/'+verified.slice(1)+'?text='+encodeURIComponent(text);
}
export function mountBulk(parent,{openDraft=url=>window.open(url,'_blank','noopener,noreferrer')}={}){
 const d=parent.ownerDocument,find=s=>parent.querySelector(s);
 const file=find('#bulkFile'),manual=find('#bulkManual'),phone=find('#bulkPhone'),name=find('#bulkName');
 const list=find('#bulkContacts'),message=find('#bulkMessage'),link=find('#bulkLink'),consent=find('#bulkConsent'),preview=find('#bulkPreview'),count=find('#bulkCount'),status=find('#bulkStatus'),clear=find('#bulkClear');
 const contacts=new Map(),selected=new Set();
 let closed=false,generation=0;
 function el(tag,txt){const node=d.createElement(tag);if(txt)node.textContent=txt;return node;}
 function draft(){
  try{return {text:draftText(message.value,link.value),error:''};}
  catch(error){return {text:'',error:error.message};}
 }
 function update(){
  const {text,error}=draft();
  count.textContent=selected.size+' of '+MAX_SELECTED+' selected';
  preview.textContent=error||text||'Your draft appears here.';
  consent.disabled=selected.size===0;
  for(const row of list.children){
   const checked=selected.has(row.dataset.phone),box=row.querySelector('input'),button=row.querySelector('[data-open-draft]');
   box.checked=checked;box.disabled=!checked&&selected.size>=MAX_SELECTED;
   button.disabled=closed||!checked||!consent.checked||!text||!!error;
  }
 }
 function changed(){consent.checked=false;update();}
 function render(){
  list.replaceChildren();
  for(const [number,n] of contacts){
   const row=el('li');row.dataset.phone=number;
   const label=el('label'),box=el('input');box.type='checkbox';box.checked=selected.has(number);
   label.append(box,el('span',n?n+' · '+number:number));
   box.onchange=()=>{
    if(box.checked&&selected.size>=MAX_SELECTED){box.checked=false;status.textContent='Select at most eight people.';return;}
    if(box.checked)selected.add(number);else selected.delete(number);
    changed();
   };
   const actions=el('div');actions.className='bulk-actions';
   const open=el('button','Open WhatsApp draft');open.type='button';open.dataset.openDraft='true';
   open.setAttribute('aria-label','Open WhatsApp draft for '+(n||number));
   open.onclick=()=>{
    if(closed||parent.hidden||!selected.has(number)||!consent.checked)return;
    try{openDraft(draftURL(number,message.value,link.value));status.textContent='A draft was requested in WhatsApp. Review and send it yourself if appropriate.';}catch(e){status.textContent=e.message;}
   };
   const remove=el('button','Remove');remove.type='button';remove.setAttribute('aria-label','Remove '+(n||number));
   remove.onclick=()=>{contacts.delete(number);selected.delete(number);render();changed();};
   actions.append(open,remove);row.append(label,actions);list.append(row);
  }
  update();
 }
 function add(n,p){
  if(!p)return false;
  if(contacts.has(p)){return false;}
  if(contacts.size>=MAX_CONTACTS)return false;
  contacts.set(p,cleanName(n));return true;
 }
 manual.onsubmit=e=>{
  e.preventDefault();if(closed||parent.hidden)return;
  const p=normalizePhone(phone.value);
  if(!p){status.textContent='Enter a valid Indian mobile or international number with country code.';return;}
  if(!add(name.value,p)){status.textContent='Number already added or the local list is full.';return;}
  manual.reset();status.textContent='Contact added. Select only people who agreed to be contacted.';render();
 };
 file.onchange=async()=>{
  const chosen=file.files[0];file.value='';if(!chosen||closed||parent.hidden)return;
  if(chosen.size>MAX_FILE_BYTES){status.textContent='Choose a vCard file under 256 KB.';return;}
  const token=++generation;
  try{
   const data=parseVCF(await chosen.text());
   if(closed||token!==generation||parent.hidden)return;
   let added=0;
   for(const entry of data.entries)if(add(entry.name,entry.phone))added++;
   status.textContent=added+' numbers added locally. '+(data.skipped+data.entries.length-added)+' duplicate/invalid or excess numbers skipped.'+(data.truncated?' List capped at 80.':'')+' Select up to eight consenting contacts.';
   render();
  }catch(error){if(!closed&&token===generation)status.textContent=error.message||'Could not read vCard file.';}
 };
 message.oninput=link.oninput=update;consent.onchange=update;
 function reset(){
  generation++;contacts.clear();selected.clear();manual.reset();file.value=message.value=link.value='';consent.checked=false;status.textContent='';render();
 }
 clear.onclick=reset;
 reset();
 return {close(){closed=true;reset();manual.onsubmit=file.onchange=message.oninput=link.oninput=consent.onchange=clear.onclick=null;}};
}
