const SHELL_CACHE = 'studyos-shell-v1';
const ASSETS_CACHE = 'studyos-assets-v1';
const SHELL_URLS = ['/', '/index.html'];
const MAX_ASSETS = 40; // several builds' worth; every build has new file names

const API_PREFIXES = [
  '/health',
  '/upload',
  '/chat',
  '/preferences',
  '/schedule',
  '/courses',
  '/settings',
  '/data',
  '/topics',
  '/cards',
  '/sessions',
  '/todos',
  '/grades',
  '/insights',
  '/calendar',
  '/api',
];

function isApiPath(pathname) {
  return API_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

// The oldest come first.
async function dropOldAssets(cache) {
  const requests = await cache.keys();
  await Promise.all(requests.slice(0, -MAX_ASSETS).map((request) => cache.delete(request)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const keep = new Set([SHELL_CACHE, ASSETS_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !keep.has(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (isApiPath(url.pathname)) return;
  if (url.pathname === '/sw.js' || url.pathname === '/manifest.webmanifest') return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Other pages, such as the licenses, must not take the app's place.
          if (response.ok && url.pathname === '/') {
            const copy = response.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/index.html', copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          return (await cache.match('/index.html')) || (await cache.match('/')) || Response.error();
        })
    );
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.open(ASSETS_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          event.waitUntil(cache.put(request, response.clone()).then(() => dropOldAssets(cache)));
        }
        return response;
      })
    );
  }
});
