// Офлайн-режим: приложение открывается и без интернета.
// При изменении файлов приложения увеличьте номер версии.
const VERSION = 'letopis-v11';
const SHELL = [
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/db.js',
  'js/lookup.js',
  'js/scanner.js',
  'js/sync.js',
  'vendor/zxing-browser.min.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/favicon.png',
  'icons/apple-touch-icon.png',
  'fonts/nunito-cyrillic-400-normal.woff2',
  'fonts/nunito-cyrillic-700-normal.woff2',
  'fonts/nunito-cyrillic-800-normal.woff2',
  'fonts/nunito-latin-400-normal.woff2',
  'fonts/nunito-latin-700-normal.woff2',
  'fonts/nunito-latin-800-normal.woff2',
  'fonts/nunito-latin-ext-400-normal.woff2',
  'fonts/nunito-latin-ext-700-normal.woff2',
  'fonts/nunito-latin-ext-800-normal.woff2',
  'fonts/caveat-cyrillic-700-normal.woff2',
  'fonts/caveat-latin-700-normal.woff2',
  'fonts/caveat-latin-ext-700-normal.woff2',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(file => new Request(new URL(file, self.registration.scope), { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => /^letopis-v\d+$/.test(k) && k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Версионированный набор не смешивает JS и CSS разных релизов. Запросы
// к другим приложениям на том же GitHub Pages не перехватываются.
const scope = new URL(self.registration.scope);
const shellPaths = new Set(SHELL.map(file => new URL(file, scope).pathname));
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== scope.origin || !shellPaths.has(url.pathname)) return;
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    return fetch(req);
  }));
});

self.addEventListener('message', e => {
  if (e.data === 'letopis-version') e.ports[0]?.postMessage(VERSION);
});
