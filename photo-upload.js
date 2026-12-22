// Presentation and in-memory previews only. Commit/validation stay with callers.
const photos='image/jpeg,image/png,image/webp,image/heic,image/heif';
export function mountPhotoUpload(input,{title,hint='',shape='document',preview,limit=20*1024*1024,onSelect=()=>{}}){
  const document=input.ownerDocument;
  const make=(tag,klass,text)=>{
    const el=document.createElement(tag);
    if(klass)el.className=klass;
    if(text)el.textContent=text;
    return el;
  };
  const card=make('div','cd-photo-card cd-photo-'+shape);
  const label=make('label','cd-photo-label');
  const thumb=make('span','cd-photo-thumb');
  const icon=make('span','cd-photo-icon','＋');
  icon.setAttribute('aria-hidden','true');
  const image=preview || make('img');
  image.classList.add('cd-photo-thumb-image');
  image.alt='';
  image.hidden=true;
  thumb.append(icon,image);
  const copy=make('span','cd-photo-copy');
  const name=make('strong','cd-photo-title',title);
  const detail=make('span','cd-photo-hint',hint);
  const summary=make('span','cd-photo-summary');
  summary.setAttribute('role','status');
  copy.append(name,detail,summary);
  const action=make('span','cd-photo-cta','Choose photo');
  action.setAttribute('aria-hidden','true');
  const discard=make('button','cd-photo-discard','Remove selection');
  discard.type='button';
  discard.hidden=true;
  discard.setAttribute('aria-label','Remove selected '+title.toLowerCase());
  input.classList.add('cd-photo-input');
  input.accept=photos;
  input.setAttribute('aria-label',title);
  input.before(card);
  label.append(input,thumb,copy,action);
  card.append(label,discard);
  let selected='', saved='', file=null, message='';
  function paint(){
    const url=selected || saved;
    image.hidden=!url;
    icon.hidden=!!url;
    if(url){
      if(image.getAttribute('src')!==url)image.src=url;
    }else image.removeAttribute('src');
    action.textContent=file || saved?'Replace':'Choose photo';
    discard.hidden=!file;
    discard.disabled=input.disabled;
    summary.textContent=message || (file?'Selected: '+file.name : saved?'Saved photo':'No photo selected');
    card.classList.toggle('has-selection',!!file);
  }
  function releaseSelection(){
    if(selected)URL.revokeObjectURL(selected);
    selected='';
    file=null;
  }
  function clearSelection(notify=false){
    releaseSelection();
    input.value='';
    message='';
    paint();
    if(notify)onSelect(null);
  }
  function clear(){
    if(saved)URL.revokeObjectURL(saved);
    saved='';
    clearSelection();
  }
  function showSaved(blob){
    if(saved)URL.revokeObjectURL(saved);
    saved=blob?URL.createObjectURL(blob):'';
    paint();
  }
  const changed=()=>{
    releaseSelection();
    message='';
    const next=input.files?.[0];
    if(next && (next.size>limit || !photos.split(',').includes(next.type.toLowerCase()))){
      message='Choose a JPG, PNG, WebP or iPhone photo under '+Math.round(limit/1024/1024)+' MB.';
      input.value='';
    }else if(next){
      file=next;
      selected=URL.createObjectURL(next);
    }
    paint();
    onSelect(file);
  };
  const decodeError=()=>{
    if(!image.getAttribute('src'))return;
    image.hidden=true;
    icon.hidden=false;
    if(file) summary.textContent='Preview unavailable. JPG or PNG works best.';
  };
  const discardSelection=()=>{
    if(input.disabled)return;
    clearSelection(true);
    input.focus();
  };
  input.addEventListener('change',changed);
  image.addEventListener('error',decodeError);
  discard.addEventListener('click',discardSelection);
  paint();
  return {card,clear,clearSelection,showSaved,refresh:paint,get file(){return file;},destroy(){
    clear();
    input.removeEventListener('change',changed);
    image.removeEventListener('error',decodeError);
    discard.removeEventListener('click',discardSelection);
    if(preview && card.parentNode)card.before(preview);
    card.replaceWith(input);
  }};
}
