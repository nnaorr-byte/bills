// Offline support. Bump VERSION on every release so that phones pick up the new files.
const VERSION = '2.13.0';
const CACHE = `fixed-bills-${VERSION}`;
const ASSETS = [
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/arrange.js',
  'js/cards.js',
  'js/glass.js',
  'js/icons.js',
  'js/ics.js',
  'js/income.js',
  'js/lock.js',
  'js/model.js',
  'js/motion.js',
  'js/sheet.js',
  'js/store.js',
  'js/tabs.js',
  'js/theme.js',
  'js/vault.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // The version in the address skips copies of older files that the host may still hold.
      .then((cache) => Promise.all(ASSETS.map(async (url) => {
        const response = await fetch(`${url}?v=${VERSION}`, { cache: 'reload' });
        if (!response.ok) throw new Error(`${response.status} ${url}`);
        await cache.put(url, response);
      })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('fixed-bills-') && k !== CACHE).map((k) => caches.delete(k)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== location.origin) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) =>
      (await cache.match(request, { ignoreSearch: true })) ??
      (request.mode === 'navigate' ? await cache.match('./') : null) ??
      fetch(request)),
  );
});
