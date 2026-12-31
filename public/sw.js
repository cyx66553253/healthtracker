// Network-first service worker: always try the network so new deploys show up
// immediately, fall back to the cached copy when offline. API calls are never cached.
const CACHE = 'ht-shell-v11';
const SHELL = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/food.js',
  '/exercise.js',
  '/gap.js',
  '/trend.js',
  '/user.js',
  '/user-switch.js',
  '/settings.js',
  '/cards.js',
  '/loaders.js',
  '/toast.js',
  '/toast.css',
  '/manifest.webmanifest',
  '/art/gym-cat.webp',
  '/art/walk-cat.webp',
  '/icons/apple-touch-icon.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() =>
        caches
          .match(request)
          .then((cached) => cached || (request.mode === 'navigate' ? caches.match('/') : undefined))
          .then((res) => res || Response.error()),
      ),
  );
});

// ---------- push: the daily weight reminder (see /api/push-cron) ----------

self.addEventListener('push', (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { body: event.data ? event.data.text() : '' };
  }
  const title = message.title || '该记体重啦';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: message.body || '站上体重秤，记一下今天的体重吧～',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: message.tag || 'weight-reminder',
      data: { url: message.url || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => w.url.startsWith(self.location.origin));
      return open ? open.focus() : self.clients.openWindow(url);
    }),
  );
});
