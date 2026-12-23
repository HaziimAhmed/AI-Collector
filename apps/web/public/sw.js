// AI-Collector service worker: caches the APP SHELL ONLY (HTML, JS, CSS, icons).
// Project data lives in this browser's localStorage and is never put in a cache.
// Nothing here talks to any outside server.
const CACHE = 'aic-shell-v1';
const SHELL = ['/', '/index.html', '/favicon.svg', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return; // never touch other origins
  const isShell = e.request.mode === 'navigate' || url.pathname.startsWith('/assets/') || SHELL.includes(url.pathname);
  if (!isShell) return;
  if (e.request.mode === 'navigate') {
    // Network first for pages, so updates arrive; fall back to the cached shell offline.
    e.respondWith(fetch(e.request).catch(() => caches.match('/index.html')));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return res;
  })));
});
