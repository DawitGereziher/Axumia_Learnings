/* Axumia offline worker (phase D, docs/REACH.md).
 * Keeps only what saved practice needs: the practice and skills pages, and the app's own
 * versioned scripts and styles. API responses are never cached here, so no learner data is
 * stored by this worker; saved practice lives in the page's own storage and syncs when online. */
const VERSION = 'axumia-offline-v1';
const PAGES = ['/practice', '/my-skills'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) => c.addAll(PAGES).catch(() => undefined)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))),
  );
  self.clients.claim();
});

function isOfflinePage(url) {
  const path = url.pathname.replace(/^\/(am|en|om|ti|fr)(?=\/|$)/, '') || '/';
  return path === '/practice' || path.startsWith('/practice/') || path === '/my-skills';
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Versioned build files never change: cache first.
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Practice pages: network first, saved copy when offline.
  if (req.mode === 'navigate' && isOfflinePage(url)) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match('/practice'))),
    );
  }
});
