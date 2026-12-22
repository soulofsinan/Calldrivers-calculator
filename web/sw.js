// Only anonymous, static CD Calculator files are cached. No driver/admin data.
const cacheName = 'cd-public-calculator-3.3.7-ios1';
const root = new URL(self.registration.scope);
const paths = ['./','./index.html','./style.css?v=3.3.7','./app.js?v=3.3.7','../admin/calculator.js?v=3.3.7','../model.js?v=3.3.7','../read-more.js?v=3.3.7','../read-more.css?v=3.3.7','./manifest.webmanifest?v=3.3.7','./calculator-brand-192.png?v=3.3.7','./calculator-brand-512.png?v=3.3.7'];
const urls = paths.map(path=>new URL(path,root).href);
self.addEventListener('install', event => event.waitUntil((async()=>{
  const cache=await caches.open(cacheName);
  await cache.addAll(urls.map(url=>new Request(url,{cache:'reload'})));
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async()=>{
  for (const key of await caches.keys()) if(key.startsWith('cd-public-calculator-') && key!==cacheName) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==root.origin)return;
  if(event.request.mode==='navigate'&&(url.pathname===root.pathname||url.pathname===root.pathname+'index.html')){
    // Keep the shell and cached versioned modules consistent, including while offline.
    event.respondWith(caches.open(cacheName).then(cache=>cache.match(root.href)).then(r=>r||fetch(event.request)));
  }else if(urls.includes(url.href)){
    event.respondWith(caches.open(cacheName).then(cache=>cache.match(event.request)).then(r=>r||fetch(event.request)));
  }
});
