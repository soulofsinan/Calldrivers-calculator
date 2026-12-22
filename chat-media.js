export const ATTACHMENT = Object.freeze({
  photo: { limit:250*1024, name:'Photo', types:['image/jpeg'] },
  voice: { limit:350*1024, name:'Voice note', types:['audio/webm','audio/ogg','audio/mp4'] },
});
export const RECORD_LIMIT_MS = 30_000;
const MIME_CHOICES=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4','audio/webm','audio/ogg'];
export const baseMime=(value)=>String(value||'').split(';')[0].trim().toLowerCase();
export function validMedia(kind,mime,size){
  const spec=Object.hasOwn(ATTACHMENT,kind) ? ATTACHMENT[kind] : null;
  return !!spec?.types.includes(mime) && Number.isInteger(size) && size>0 && size<=spec.limit;
}
export async function compressChatPhoto(file,document,network){
  if(!file || file.size>12*1024*1024 || !/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type))
    throw Error('Choose a JPG, PNG, WebP or iPhone photo under 12 MB.');
  const image=new network.Image(), url=network.URL.createObjectURL(file);
  const canvas=document.createElement('canvas');
  try{
    image.src=url;
    try{await image.decode();}catch{throw Error('This photo could not be opened. Try a JPG or PNG.');}
    const width=image.naturalWidth,height=image.naturalHeight;
    if(!width||!height)throw Error('Invalid photo.');
    for(const max of [1280,1024,800,640]){
      const factor=Math.min(1,max/Math.max(width,height));
      canvas.width=Math.max(1,Math.round(width*factor));
      canvas.height=Math.max(1,Math.round(height*factor));
      const ctx=canvas.getContext('2d',{alpha:false});
      ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      for(const quality of [.84,.68,.52]){
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
        if(blob && validMedia('photo',blob.type,blob.size))return blob;
      }
    }
    throw Error('Could not fit the photo within 250 KB. Try a different photo.');
  }finally{
    network.URL.revokeObjectURL(url);
    canvas.width=canvas.height=0;
  }
}
export async function startChatRecording(network,{stillActive,onReady,onError}){
  const Recorder=network.MediaRecorder;
  if(!Recorder || !network.navigator?.mediaDevices?.getUserMedia)throw Error('Voice recording is not available in this browser.');
  const stream=await network.navigator.mediaDevices.getUserMedia({audio:true});
  let recorder,timer,cancelled=false,finished=false, size=0;
  const chunks=[];
  const closeTracks=()=>stream.getTracks().forEach(track=>track.stop());
  const stop=()=>{
    if(finished)return;
    finished=true;
    clearTimeout(timer);
    try{if(recorder?.state!=='inactive')recorder?.stop();}finally{closeTracks();}
  };
  const cancel=()=>{cancelled=true;stop();};
  if(!stillActive()){cancel();return null;}
  try{
    const mime=MIME_CHOICES.find(m=>Recorder.isTypeSupported?.(m));
    recorder=new Recorder(stream,{...(mime?{mimeType:mime}:{}),audioBitsPerSecond:48_000});
    recorder.addEventListener('dataavailable',event=>{
      if(cancelled || !event.data?.size)return;
      size+=event.data.size;
      if(size>ATTACHMENT.voice.limit){
        cancel();
        if(stillActive())onError('Voice note is too large. Try a shorter recording.');
      }else chunks.push(event.data);
    });
    recorder.addEventListener('error',()=>{
      cancel();
      if(stillActive())onError('Voice recording failed. Check microphone access and try again.');
    });
    recorder.addEventListener('stop',()=>{
      closeTracks();
      clearTimeout(timer);
      if(cancelled || !stillActive())return;
      const mime=baseMime(recorder.mimeType||chunks[0]?.type);
      if(!validMedia('voice',mime,size)){
        onError('No playable recording was saved. Try again.');
        return;
      }
      onReady(new Blob(chunks,{type:mime}));
    });
    recorder.start(500);
    timer=setTimeout(stop,RECORD_LIMIT_MS);
    return {stop,cancel};
  }catch(error){cancel(); throw error;}
}
