// Veloce service worker: makes the app open and work with no internet.
// All paths are relative to this file, so it works at / (Docker) and under /<repo>/ (GitHub Pages).
//
// Strategy:
//   pages, index.html, .js, .css, .json -> network first (always the newest code when online),
//                                          cache only when offline, so new HTML never runs with old JS
//   images, font files, Google Fonts    -> cache first (they rarely change)
//   /api/*, /r/* (receipts), /admin     -> never cached, always live
// Bump VERSION whenever app files change so phones drop the old cache.

const VERSION = 'v53';
const CACHE = `veloce-${VERSION}`;
const FONT_CACHE = 'veloce-fonts';

const APP_SHELL = [
  './',
  './index.html',
  './css/veloce.css',
  './css/veloce2.css',
  './js/app.js',
  './js/income.js',
  './js/chaipoint.js',
  './js/past.js',
  './js/demo.js',
  './js/nearby.js',
  './js/ridemode.js',
  './js/parser.js',
  './js/storage.js',
  './js/sync.js',
  './js/voice.js',
  './js/elevenlabs.js',
  './js/ask.js',
  './js/headset.js',
  './js/profit.js',
  './js/deliveries.js',
  './manifest.json',
  './img/v2-mark.svg',
  './img/v2-helmet.webp',
  './img/v2-home-rider.webp',
  './img/v2-rider.webp',
  './img/v2-street.webp',
  './fonts/cabin-sketch-latin-700-normal.woff2',
  './img/intro-bg.jpg',
  './img/icon-192.png',
  './img/icon-512.png',
  // Anek fonts (all scripts), so text looks the same offline
  './fonts/anek-bangla-bengali-standard-normal.woff2',
  './fonts/anek-devanagari-devanagari-standard-normal.woff2',
  './fonts/anek-gujarati-gujarati-standard-normal.woff2',
  './fonts/anek-gurmukhi-gurmukhi-standard-normal.woff2',
  './fonts/anek-kannada-kannada-standard-normal.woff2',
  './fonts/anek-latin-latin-standard-normal.woff2',
  './fonts/anek-malayalam-malayalam-standard-normal.woff2',
  './fonts/anek-tamil-tamil-standard-normal.woff2',
  './fonts/anek-telugu-telugu-standard-normal.woff2',
];

const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);
const IMAGE_EXT = /\.(png|jpe?g|gif|svg|webp|avif|ico|woff2?|ttf|otf)$/i; // images and font files: cache first
const LIVE_ONLY = /\/(api|r)\/|\/admin(\/|$)/; // server data: never cached
const scopeUrl = (path) => new URL(path, self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // cache: 'reload' skips the browser HTTP cache so the new version really is fetched
      .then((cache) => cache.addAll(APP_SHELL.map((p) => new Request(p, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('veloce-') && k !== CACHE && k !== FONT_CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

// Newest copy from the network; the cached copy only when the network fails (offline).
async function networkFirst(request, isPage) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request, { cache: 'no-cache' }); // revalidate with the server every time
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch {
    const cached = await cache.match(request, { ignoreSearch: true });
    if (cached) return cached;
    if (isPage) {
      return (await cache.match(scopeUrl('./'))) || (await cache.match(scopeUrl('./index.html'))) || Response.error();
    }
    return Response.error();
  }
}

// Cached copy if we have one; otherwise fetch it and keep it.
async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreSearch: cacheName === CACHE });
  if (cached) return cached;
  try {
    const res = await fetch(request);
    if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());
    return res;
  } catch {
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (LIVE_ONLY.test(url.pathname)) return; // voice, OTP, sync, receipts, admin: always live
    if (IMAGE_EXT.test(url.pathname)) {
      event.respondWith(cacheFirst(request, CACHE));
    } else {
      event.respondWith(networkFirst(request, request.mode === 'navigate'));
    }
    return;
  }

  if (FONT_HOSTS.has(url.hostname)) {
    event.respondWith(cacheFirst(request, FONT_CACHE));
  }
  // Anything else (Google Maps links etc.) passes through untouched.
});
