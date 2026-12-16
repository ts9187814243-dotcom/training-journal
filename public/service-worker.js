const CACHE_NAME = 'training-journal-pwa-v63';
const STATIC_FILES = [
  '/', '/index.html', '/css/style.css', '/css/coach.css', '/js/app.js',
  '/js/install.js', '/js/journal.js', '/js/training.js', '/js/workout-tools.js', '/js/reorder.js', '/js/calendar.js', '/js/coach-renderer.js',
  '/js/muscle-3d.js', '/js/muscle-analytics.js', '/js/cloud-sync.js', '/manifest.webmanifest',
  '/icons/app-icon.jpg', '/images/mountain-bg-hq.jpg'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(STATIC_FILES);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('training-journal-pwa-') && key !== CACHE_NAME)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return;
  const page = request.mode === 'navigate';
  const illustration = url.pathname.startsWith('/images/exercises/') && !url.search;
  if (!page && !illustration && !STATIC_FILES.includes(url.pathname)) return;

  // Return the cached shell on a slow connection and finish refreshing it in the background.
  const key = page ? '/index.html' : url.pathname;
  const cached = caches.match(key, { cacheName: CACHE_NAME });
  const network = fetch(request).catch(() => null);
  event.waitUntil(network.then(async response => {
    if (!response?.ok || response.redirected) return;
    if (page && url.pathname !== '/' && url.pathname !== '/index.html') return;
    const copy = response.clone();
    const cache = await caches.open(CACHE_NAME);
    await cache.put(key, copy);
  }).catch(() => {}));
  event.respondWith((async () => {
    const fallback = await cached;
    if (illustration && fallback) return fallback;
    const response = fallback
      ? await Promise.race([network, new Promise(resolve => setTimeout(resolve, 2200, null))])
      : await network;
    if (response?.ok) return response;
    return fallback || response || Response.error();
  })());
});
