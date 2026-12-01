import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { clientsClaim } from 'workbox-core';

self.skipWaiting();
clientsClaim();

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')));

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('push', (event) => {
  const conteudo = event.data?.text() ?? '';
  let payload = {};
  try { payload = conteudo ? JSON.parse(conteudo) : {}; }
  catch { payload = { body: conteudo }; }

  const destino = typeof payload.url === 'string' ? payload.url : '/admin/meus-pedidos';
  event.waitUntil(self.registration.showNotification(
    typeof payload.title === 'string' ? payload.title : 'Reverso',
    {
      body: typeof payload.body === 'string' ? payload.body : 'Há uma atualização no seu pedido.',
      icon: typeof payload.icon === 'string' ? payload.icon : '/pwa/azime/pwa-192x192.png',
      badge: '/pwa/azime/pwa-192x192.png',
      tag: typeof payload.tag === 'string' ? payload.tag : undefined,
      data: { url: destino },
    },
  ));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let destino;
  try { destino = new URL(event.notification.data?.url ?? '/admin/meus-pedidos', self.location.origin); }
  catch { return; }
  if (destino.origin !== self.location.origin) return;

  event.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const janela of janelas) {
      if (new URL(janela.url).origin === destino.origin) {
        await janela.navigate(destino.href);
        return janela.focus();
      }
    }
    return self.clients.openWindow(destino.href);
  })());
});
