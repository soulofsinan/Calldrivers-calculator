import './push-config.js';
const version = '13.5.1';
const cacheName = 'cd-private-push-binding-v1';
export const pushEnabled = () => /^[A-Za-z0-9_-]{80,100}$/.test(globalThis.CD_PUSH_CONFIG?.vapidKey || '');
const loadMessaging = () => import(`https://www.gstatic.com/firebasejs/${version}/firebase-messaging.js`);
const prefKey=(uid,role)=>'cd-remote-alerts:'+role+':'+uid;

export function createPushRegistration({ app, db, sdk, role, currentUid,
  vapidKey=globalThis.CD_PUSH_CONFIG?.vapidKey, browser=globalThis, messagingLoader=loadMessaging }) {
  if (!['admin','driver'].includes(role)) throw new TypeError('Invalid push role');
  const {doc, setDoc, deleteDoc, serverTimestamp}=sdk;
  const base=new URL('./',import.meta.url);
  const scope=new URL('push-cd/',base);
  const bindingPath=new URL('binding-'+role,scope).href;
  let active, inFlight, epoch=0;
  const pref=(uid)=>{try{return JSON.parse(browser.localStorage.getItem(prefKey(uid,role)));}catch{return null;}};
  const save=(uid,data)=>{try{
    if (data) browser.localStorage.setItem(prefKey(uid,role),JSON.stringify(data));
    else browser.localStorage.removeItem(prefKey(uid,role));
  }catch{}};
  const configured=()=>/^[A-Za-z0-9_-]{80,100}$/.test(vapidKey || '');
  function assertCurrent(uid,attempt) {
    if (currentUid()!==uid || epoch!==attempt) throw Error('Account changed.');
  }
  const tokenDoc=(uid,id)=>doc(db,'pushDevices',uid,'tokens',id);
  async function clearLocalBinding(){
    if (!browser.caches) return;
    const cache=await browser.caches.open(cacheName);
    await cache.delete(bindingPath);
  }
  async function disable(uid=currentUid()){
    ++epoch;
    const previous=active?.uid===uid?active:pref(uid);
    active=null;
    save(uid,null);
    // Fail locally first, so a later push cannot show on a shared signed-out device.
    let localClear=true;
    try { await clearLocalBinding(); } catch { localClear=false; }
    // The same Firebase Web app ID shares a token between Driver and Admin
    // scopes. Do not delete that Firebase token: remove only this role binding.
    if (previous?.tokenId) {
      const drop=deleteDoc(tokenDoc(uid,previous.tokenId)).catch(()=>{});
      let timer;
      try { await Promise.race([drop,new Promise(resolve=>{timer=setTimeout(resolve,1200);})]); }
      finally { clearTimeout(timer); }
    }
    return {status:localClear?'disabled':'cleanup-unconfirmed'};
  }
  async function enroll(uid,ask){
    if (!configured()) return {status:'unconfigured'};
    const env=browser.navigator?.serviceWorker;
    const notify=browser.Notification;
    if (!uid || !env || !notify || !browser.caches || !browser.crypto?.subtle)
      return {status:'unsupported'};
    const attempt=epoch;
    let permission=notify.permission;
    // Call this directly from the user gesture; do not put any awaits before the prompt.
    if (ask && permission==='default') permission=await notify.requestPermission();
    if (permission!=='granted') return {status:permission==='denied'?'denied':'not-enabled'};
    assertCurrent(uid,attempt);
    const previous=pref(uid);
    if (!ask && !previous?.bindingId) {
      await clearLocalBinding();
      return {status:'not-enabled'};
    }
    const messagingSdk=await messagingLoader();
    if (!await messagingSdk.isSupported()) return {status:'unsupported'};
    assertCurrent(uid,attempt);
    const worker=await env.register(new URL('push-sw.js',base).href,{scope:scope.href,updateViaCache:'none'});
    const messaging=messagingSdk.getMessaging(app);
    const token=await messagingSdk.getToken(messaging,{vapidKey,serviceWorkerRegistration:worker});
    assertCurrent(uid,attempt);
    if (!token) return {status:'unavailable'};
    const hash=await browser.crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
    const tokenId=role+'-'+Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
    const bindingId=previous?.bindingId || browser.crypto.randomUUID();
    assertCurrent(uid,attempt);
    await setDoc(tokenDoc(uid,tokenId),{role,token,bindingId,updatedAt:serverTimestamp()});
    try{
      assertCurrent(uid,attempt);
      const cache=await browser.caches.open(cacheName);
      assertCurrent(uid,attempt);
      await cache.put(bindingPath,new Response(bindingId));
      assertCurrent(uid,attempt);
    }catch(e){
      await Promise.allSettled([deleteDoc(tokenDoc(uid,tokenId)),clearLocalBinding()]);
      throw e;
    }
    save(uid,{tokenId,bindingId});
    active={uid,tokenId};
    if (previous?.tokenId && previous.tokenId!==tokenId)
      void deleteDoc(tokenDoc(uid,previous.tokenId)).catch(()=>{});
    return {status:'enabled'};
  }
  function run(ask){
    const uid=currentUid();
    if (!uid) return Promise.resolve({status:'signed-out'});
    if (!inFlight) inFlight=enroll(uid,ask).catch(()=>({status:'unavailable'})).finally(()=>{inFlight=null;});
    return inFlight;
  }
  return { enable:()=>run(true), restore:()=>run(false), disable, configured };
}
