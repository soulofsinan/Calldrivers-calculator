// CD Drivers v3.3.14. Never intercept the nested admin and calculator applications or Firebase.
const root = new URL(self.registration.scope);
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      await caches.delete('calculator-v2-auth');
      await self.clients.claim();
    })(),
  ),
);
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== 'GET' ||
    url.origin !== root.origin ||
    !url.pathname.startsWith(root.pathname) ||
    url.pathname.startsWith(root.pathname + 'admin/') ||
    url.pathname.startsWith(root.pathname + 'web/')
  )
    return;
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request, { cache: 'no-store' }).catch(
        () =>
          new Response('CD Drivers needs a connection. Reconnect and reload.', {
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          }),
      ),
    );
  } else if (['script', 'style', 'manifest'].includes(event.request.destination)) {
    event.respondWith(fetch(event.request, { cache: 'no-cache' }));
  }
});
