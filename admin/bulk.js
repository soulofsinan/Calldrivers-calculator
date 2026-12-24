// Local, deliberate WhatsApp drafts only. No network or persistent storage.
export const MAX_CONTACTS=80,MAX_FILE_BYTES=256*1024;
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
   if(!phone){skipped++;continue;}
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
 if(!verified||!text)throw Error('Add a valid number and write a message.');
 return 'https://wa.me/'+verified.slice(1)+'?text='+encodeURIComponent(text);
}
export function mountBulk(parent,{openDraft=url=>window.open(url,'_blank','noopener,noreferrer')}={}){
 const d=parent.ownerDocument,find=s=>parent.querySelector(s);
 const file=find('#bulkFile'),manual=find('#bulkManual'),phone=find('#bulkPhone'),name=find('#bulkName');
 const list=find('#bulkContacts'),message=find('#bulkMessage'),link=find('#bulkLink'),consent=find('#bulkConsent'),preview=find('#bulkPreview'),count=find('#bulkCount'),status=find('#bulkStatus'),clear=find('#bulkClear');
 const contacts=new Map();
 const posterInput=find('#bulkPoster'),posterPreview=find('#bulkPosterPreview'),posterBox=find('#bulkPosterBox'),posterName=find('#bulkPosterName');
 const posterSave=find('#bulkPosterSave'),posterShare=find('#bulkPosterShare'),posterRemove=find('#bulkPosterRemove');
 let closed=false,generation=0,posterGeneration=0,poster=null,posterURL='';
 const w=d.defaultView;
 function releasePoster(){
  posterGeneration++;
  poster=null;if(posterURL)w.URL.revokeObjectURL(posterURL);
  posterURL='';posterInput.value='';posterPreview.removeAttribute('src');posterBox.hidden=true;posterName.textContent='';
 }
 function sharePayload(){
  if(!poster)return null;
  const {text,error}=draft();if(error)return null;
  return {files:[poster],...(text?{text}:{})};
 }
 function canShare(payload){
  try{return !!payload&&typeof w.navigator.share==='function'&&w.navigator.canShare?.(payload)===true;}catch{return false;}
 }
 function el(tag,txt){const node=d.createElement(tag);if(txt)node.textContent=txt;return node;}
 function draft(){
  try{return {text:draftText(message.value,link.value),error:''};}
  catch(error){return {text:'',error:error.message};}
 }
 function update(){
  const {text,error}=draft();
  count.textContent=contacts.size+' contact'+(contacts.size===1?'':'s');
  preview.textContent=error||text||'Your draft appears here.';
  consent.disabled=contacts.size===0;
  for(const row of list.children){
   const button=row.querySelector('[data-open-draft]');
   button.disabled=closed||!consent.checked||!text||!!error;
  }
  posterShare.hidden=!canShare(sharePayload());
  posterShare.disabled=closed||!consent.checked;
 }
 function changed(){consent.checked=false;update();}
 function render(){
  list.replaceChildren();
  for(const [number,n] of contacts){
   const row=el('li');row.dataset.phone=number;
   const label=el('span',n?n+' · '+number:number);label.className='bulk-contact-number';
   const actions=el('div');actions.className='bulk-actions';
   const open=el('button','Send');open.type='button';open.dataset.openDraft='true';
   open.setAttribute('aria-label','Send via WhatsApp for '+(n||number));
   open.onclick=()=>{
    if(closed||parent.hidden||!contacts.has(number)||!consent.checked)return;
    try{openDraft(draftURL(number,message.value,link.value));status.textContent=poster?'Draft opens in WhatsApp. Attach the saved poster and tap Send there.':'Draft opens in WhatsApp; tap Send there.';}catch(e){status.textContent=e.message;}
   };
   const remove=el('button','×');remove.type='button';remove.setAttribute('aria-label','Remove '+(n||number));
   remove.onclick=()=>{contacts.delete(number);render();changed();};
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
  if(!add(name.value,p)){status.textContent='Number already added or the 80-number local limit was reached.';return;}
  manual.reset();status.textContent='Contact added.';render();changed();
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
   status.textContent=added+' numbers added locally. '+(data.skipped+data.entries.length-added)+' duplicate/invalid or excess numbers skipped.'+(data.truncated||contacts.size>=MAX_CONTACTS&&added<data.entries.length?' List capped at 80.':'');
   render();if(added)changed();
  }catch(error){if(!closed&&token===generation)status.textContent=error.message||'Could not read vCard file.';}
 };
 posterInput.onchange=async()=>{
  const chosen=posterInput.files[0];posterInput.value='';if(!chosen||closed||parent.hidden)return;
  if(chosen.size>8*1024*1024){status.textContent='Choose a poster under 8 MB.';return;}
  const token=++posterGeneration;
  let url='';
  try{
   const b=new Uint8Array(await chosen.slice(0,12).arrayBuffer());
   const png=[137,80,78,71,13,10,26,10].every((n,i)=>b[i]===n);
   const jpeg=b[0]===255&&b[1]===216&&b[2]===255;
   const webp=String.fromCharCode(...b.slice(0,4))==='RIFF'&&String.fromCharCode(...b.slice(8,12))==='WEBP';
   const mime=png?'image/png':jpeg?'image/jpeg':webp?'image/webp':'';
   if(!mime||(chosen.type&&chosen.type!==mime))throw Error('Choose a JPG, PNG or WebP image.');
   const ext=png?'png':jpeg?'jpg':'webp';
   const safe=new File([chosen],'poster.'+ext,{type:mime});
   url=w.URL.createObjectURL(safe);
   const img=new w.Image();img.src=url;await img.decode();
   if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth>8000||img.naturalHeight>8000)throw Error('Choose a poster up to 8,000 pixels per side.');
   if(closed||token!==posterGeneration||parent.hidden)return;
   if(posterURL)w.URL.revokeObjectURL(posterURL);
   poster=safe;posterURL=url;url='';posterPreview.src=posterURL;posterBox.hidden=false;posterName.textContent=chosen.name.slice(0,100);
   status.textContent='Poster ready. Save it and attach it manually in WhatsApp.';changed();
  }catch(error){if(!closed&&token===posterGeneration)status.textContent=error.message||'Could not open this poster.';}
  finally{if(url)w.URL.revokeObjectURL(url);}
 };
 posterRemove.onclick=()=>{releasePoster();status.textContent='Poster removed.';changed();};
 posterSave.onclick=()=>{
  if(closed||parent.hidden||!posterURL||!poster)return;
  const a=el('a');a.href=posterURL;a.download=poster.name;a.click();
  status.textContent='Poster download requested. Save it to attach in WhatsApp.';
 };
 posterShare.onclick=async()=>{
  const payload=sharePayload();
  if(closed||parent.hidden||!consent.checked||!canShare(payload))return;
  try{await w.navigator.share(payload);if(!closed)status.textContent='Share sheet closed. No recipient or delivery was verified.';}
  catch(error){if(!closed&&error.name!=='AbortError')status.textContent='Sharing unavailable. Save and attach the poster manually.';}
 };
 message.oninput=link.oninput=update;consent.onchange=update;
 function reset(){
  generation++;contacts.clear();releasePoster();manual.reset();file.value=message.value=link.value='';consent.checked=false;status.textContent='';render();
 }
 clear.onclick=reset;
 reset();
 return {close(){closed=true;reset();manual.onsubmit=file.onchange=message.oninput=link.oninput=consent.onchange=clear.onclick=posterInput.onchange=posterRemove.onclick=posterSave.onclick=posterShare.onclick=null;}};
}
