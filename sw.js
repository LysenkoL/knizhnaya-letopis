// Офлайн-режим: приложение открывается и без интернета.
// При изменении файлов приложения увеличьте номер версии.
const VERSION = 'letopis-v12';
const SHELL = [
  './',
  'index.html',
  'update.html',
  'styles.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/backup.js',
  'js/cover-editor.js',
  'js/reading-stats.js',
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

async function stageRelease() {
  const scope = self.registration.scope;
  const cache = await caches.open(VERSION);
  const local = file => new URL(file, scope);
  try {
    await cache.addAll(SHELL.map(file => new Request(local(file), { cache: 'reload' })));
    const n = VERSION.match(/^letopis-v(\d+)$/)?.[1];
    const read = async file => (await cache.match(local(file)))?.text();
    const [root, index, script] = await Promise.all(['./', 'index.html', 'js/app.js'].map(read));
    const validPage = html => html?.includes(`href="styles.css?v=${n}"`) && html?.includes(`src="js/app.js?v=${n}"`);
    if (!n || !validPage(root) || !validPage(index) || !script?.includes(`const APP_VERSION = 'v${n}';`)) {
      throw new Error('Несогласованная версия приложения');
    }
  } catch (error) {
    await caches.delete(VERSION);
    throw error;
  }
}
self.addEventListener('install', e => {
  e.waitUntil(stageRelease().then(() => self.skipWaiting()));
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
    // The updater must learn about the deployed release instead of being served an old page.
    if (url.pathname === new URL('update.html', scope).pathname) {
      try {
        const response = await fetch(req, { cache: 'no-store' });
        if (response.ok || !cached) return response;
      } catch (e) {
        if (!cached) throw e;
      }
    }
    if (cached) return cached;
    return fetch(req);
  }));
});

self.addEventListener('message', e => {
  if (e.data === 'letopis-version') e.ports[0]?.postMessage(VERSION);
});
