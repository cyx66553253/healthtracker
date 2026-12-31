// Network-first service worker: always try the network so new deploys show up
// immediately, fall back to the cached copy when offline. API calls are never cached.
const CACHE = 'ht-shell-v10';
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
