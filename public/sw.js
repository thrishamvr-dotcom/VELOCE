// Veloce service worker: makes the app open and work with no internet.
// All paths are relative to this file, so it works at / (Docker) and under /<repo>/ (GitHub Pages).
// Bump VERSION whenever app files change so phones pick up the new copy.

const VERSION = 'v3';
const CACHE = `veloce-${VERSION}`;
const FONT_CACHE = 'veloce-fonts';

const APP_SHELL = [
  './',
  './index.html',
  './css/veloce.css',
  './js/app.js',
  './js/parser.js',
  './js/storage.js',
  './js/voice.js',
  './manifest.json',
  './img/mark.svg',
  './img/intro-bg.jpg',
  './img/icon-192.png',
  './img/icon-512.png',
];

const FONT_HOSTS = new Set(['fonts.googleapis.com', 'fonts.gstatic.com']);
const scopeUrl = (path) => new URL(path, self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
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

// Serve from cache straight away and refresh the cache from the network in the background.
async function staleWhileRevalidate(event, cacheName) {
  const { request } = event;
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request, { ignoreSearch: cacheName === CACHE });
  const network = fetch(request)
    .then((res) => {
      if (res && (res.ok || res.type === 'opaque')) return cache.put(request, res.clone()).then(() => res);
      return res;
    })
    .catch(() => null);
  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  return (await network) || Response.error();
}

// Pages: network first so updates show up; the cached app when offline.
async function networkFirstPage(request) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(request, res.clone());
    return res;
  } catch {
    return (await cache.match(request, { ignoreSearch: true }))
      || (await cache.match(scopeUrl('./')))
      || (await cache.match(scopeUrl('./index.html')))
      || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;

  // Voice and config always go to the network, and fail honestly when offline.
  if (sameOrigin && url.pathname.includes('/api/')) return;

  // index.html is network-first (as a page or a direct fetch) so a new UI shows up on the next visit.
  if (sameOrigin && (request.mode === 'navigate' || url.pathname.endsWith('/index.html'))) {
    event.respondWith(networkFirstPage(request));
  } else if (sameOrigin) {
    event.respondWith(staleWhileRevalidate(event, CACHE));
  } else if (FONT_HOSTS.has(url.hostname)) {
    event.respondWith(staleWhileRevalidate(event, FONT_CACHE));
  }
  // Anything else (Google Maps links etc.) passes through untouched.
});
