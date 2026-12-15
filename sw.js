/* JNS Budget — offline service worker
 * Saves every app file on the device on first visit, so the app opens with no internet.
 * When you change any app file, bump CACHE_VERSION so phones pick up the new files.
 */
const CACHE_VERSION = 'jns-budget-v1';

const APP_FILES = [
  './',
  './index.html',
  './manifest.json',
  './assets/css/app.css',
  './assets/css/bootstrap-icons.min.css',
  './assets/css/fonts/bootstrap-icons.woff2',
  './assets/css/fonts/bootstrap-icons.woff',
  './assets/js/app.js',
  './assets/js/chart.min.js',
  './assets/fonts/dm-sans/dm-sans-latin-300-normal.woff2',
  './assets/fonts/dm-sans/dm-sans-latin-400-normal.woff2',
  './assets/fonts/dm-sans/dm-sans-latin-400-italic.woff2',
  './assets/fonts/dm-sans/dm-sans-latin-500-normal.woff2',
  './assets/fonts/dm-sans/dm-sans-latin-600-normal.woff2',
  './assets/fonts/dm-sans/dm-sans-latin-700-normal.woff2',
  './assets/icons/apple-touch-icon.png',
  './assets/icons/favicon-32.png',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then(cache => cache.addAll(APP_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Google sign-in / Drive sync -> network

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE_VERSION).then(c => c.put('./index.html', copy)); }
          return res;
        })
        .catch(() => caches.match('./index.html', { ignoreSearch: true }))
    );
    return;
  }

  // stale-while-revalidate; ignoreSearch handles bootstrap-icons font ?hash URLs
  event.respondWith(
    caches.open(CACHE_VERSION).then(cache =>
      cache.match(req, { ignoreSearch: true }).then(cached => {
        const network = fetch(req)
          .then(res => { if (res.ok) cache.put(req, res.clone()); return res; })
          .catch(() => cached);
        return cached || network;
      })
    )
  );
});
