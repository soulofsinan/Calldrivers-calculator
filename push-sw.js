/* Display only generic notifications addressed to this installed app binding.
 * Do not use a server key, accept arbitrary URLs or copy message bodies to the lock screen.
 */
const roles=new Set(['admin','driver']);
const base=new URL('./',self.location.href);
const urlFor=(role)=>new URL(role==='admin'?'./admin/':'./',base);
const kindNames=new Set(['chat','trip','trip-update']);
self.addEventListener('notificationclick',event=>{
  if (event.notification.data?.source !== 'cd-private-push') return;
  event.stopImmediatePropagation();
  const {kind,role}=event.notification.data;
  event.notification.close();
  if (!kindNames.has(kind) || !roles.has(role)) return;
  const appUrl=urlFor(role);
  event.waitUntil((async()=>{
    const route = new URL(appUrl);
    if(role==='admin') route.hash=kind==='chat'?'chat':'trips';
    else route.searchParams.set('open',kind==='chat'?'chat':'ride');
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const own=windows.find(w=>{
      const url=new URL(w.url);
      return url.origin===appUrl.origin &&
        (role==='admin'?url.pathname.startsWith(appUrl.pathname):
          url.pathname===appUrl.pathname || url.pathname===appUrl.pathname+'index.html');
    });
    if (own?.navigate) {
      const opened=await own.navigate(route.href);
      if (opened) return opened.focus();
    }
    return self.clients.openWindow(route.href);
  })());
});
importScripts('./push-config.js',
  'https://www.gstatic.com/firebasejs/13.5.1/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging-compat.js');
firebase.initializeApp(self.CD_PUSH_CONFIG.firebase);
firebase.messaging().onBackgroundMessage(async (payload)=>{
  const {kind,binding,app:role}=payload.data||{};
  if (!kindNames.has(kind) || !roles.has(role) ||
      typeof binding!=='string' || !/^[0-9a-f-]{36}$/.test(binding)) return;
  const cache=await caches.open('cd-private-push-binding-v1');
  const registered=await cache.match(new URL('binding-'+role,self.registration.scope).href);
  if (!registered || await registered.text()!==binding) return;
  const title=role==='admin'?'Call Drivers Admin':'Call Drivers';
  return self.registration.showNotification(title,{
    body:kind==='chat'?'You have a new message.':kind==='trip'?'You have a new trip offer.':'A trip status changed.',
    tag:'cd-private-'+role+'-'+kind,
    data:{source:'cd-private-push',kind,role},
  });
});
