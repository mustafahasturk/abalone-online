const CacheName = 'abalone-v17';
const CoreAssets = [
  '/',
  '/index.html',
  '/manifest.json',
  '/Styles/Main.css',
  '/Scripts/Domain/AbaloneEngine.js',
  '/Scripts/Domain/AbaloneBot.js',
  '/Scripts/Infrastructure/StorageService.js',
  '/Scripts/Infrastructure/I18nService.js',
  '/Scripts/Infrastructure/SoundService.js',
  '/Scripts/Infrastructure/NotificationService.js',
  '/Scripts/Infrastructure/MediaService.js',
  '/Scripts/Infrastructure/OnlineGateway.js',
  '/Scripts/Application/SocialStore.js',
  '/Scripts/Application/RouterService.js',
  '/Scripts/Application/GameController.js',
  '/Scripts/Presentation/BoardRenderer.js',
  '/Scripts/Presentation/MessageHelper.js',
  '/Scripts/Presentation/SocialView.js',
  '/Scripts/Presentation/GameView.js',
  '/Scripts/AppBootstrap.js',
  '/icons/logo.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png'
];

self.addEventListener('install', (Event) => {
  self.skipWaiting();
  Event.waitUntil(
    caches.open(CacheName).then((Cache) => Cache.addAll(CoreAssets).catch(() => {}))
  );
});

self.addEventListener('activate', (Event) => {
  Event.waitUntil(
    caches.keys().then((Keys) =>
      Promise.all(Keys.filter((Key) => Key !== CacheName).map((Key) => caches.delete(Key)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (Event) => {
  const RequestObj = Event.request;
  if (RequestObj.method !== 'GET') return;

  const ParsedUrl = new URL(RequestObj.url);
  if (ParsedUrl.pathname.startsWith('/socket.io') || ParsedUrl.pathname === '/health') return;

  Event.respondWith(
    fetch(RequestObj)
      .then((ResponseObj) => {
        if (ResponseObj && ResponseObj.status === 200 && ParsedUrl.origin === self.location.origin) {
          const CloneObj = ResponseObj.clone();
          caches.open(CacheName).then((Cache) => Cache.put(RequestObj, CloneObj)).catch(() => {});
        }
        return ResponseObj;
      })
      .catch(() => caches.match(RequestObj).then((Cached) => Cached || caches.match('/index.html')))
  );
});

self.addEventListener('notificationclick', (Event) => {
  Event.notification.close();
  const TargetUrl = (Event.notification.data && Event.notification.data.Url) || '/';
  Event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((Clients) => {
      for (const Client of Clients) {
        if ('focus' in Client) {
          Client.focus();
          if (typeof Client.postMessage === 'function') {
            Client.postMessage({ Type: 'NotificationOpen', Url: TargetUrl });
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(TargetUrl);
      }
    })
  );
});
