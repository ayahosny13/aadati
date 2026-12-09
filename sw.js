/* عاداتي — service worker
   Caches the app shell (the single HTML file) and the Google Fonts it uses,
   so the app opens offline and after the first visit.
   Bump VERSION when you change any cached file. */
const VERSION = 'aadati-v2';
const SHELL_CACHE = VERSION + '-shell';
const FONT_CACHE = VERSION + '-fonts';

const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-192-maskable.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon-180.png',
  './icons/favicon-32.png'
];

const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // cache each file on its own: one missing file must not break the install
    await Promise.all(SHELL.map(async (url) => {
      try {
        const res = await fetch(url, { cache: 'reload' });
        if (res && (res.ok || res.type === 'opaque')) await cache.put(url, res);
      } catch (e) { /* ignore, app still works online */ }
    }));
    // warm the fonts while we are online
    try {
      const doc = await cache.match('./index.html') || await cache.match('./');
      if (doc) {
        const html = await doc.clone().text();
        const links = html.match(/https:\/\/fonts\.googleapis\.com\/[^"']+/g) || [];
        await Promise.all(links.map(async (u) => {
          try {
            const css = await fetch(u);
            if (css.ok) {
              const fc = await caches.open(FONT_CACHE);
              await fc.put(u, css.clone());
              const text = await css.text();
              const files = text.match(/https:\/\/fonts\.gstatic\.com\/[^)'"]+/g) || [];
              await Promise.all(files.map(async (f) => {
                try {
                  const r = await fetch(f);
                  if (r.ok) await fc.put(f, r);
                } catch (e) {}
              }));
            }
          } catch (e) {}
        }));
      }
    } catch (e) {}
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch (e) {
    const hit = await cache.match(request, { ignoreSearch: true }) ||
                await cache.match('./index.html') ||
                await cache.match('./');
    if (hit) return hit;
    throw e;
  }
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  const network = fetch(request).then((res) => {
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  }).catch(() => null);
  return hit || (await network) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Google Fonts: keep the CSS and the woff2 files for offline use
  if (FONT_HOSTS.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(req, FONT_CACHE));
    return;
  }

  if (url.origin !== self.location.origin) return;

  // page loads: fresh when online, cached app shell when offline
  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req, SHELL_CACHE));
    return;
  }

  event.respondWith(staleWhileRevalidate(req, SHELL_CACHE));
});
