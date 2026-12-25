// App-shell cache so the app opens instantly and works offline (local mode).
// Bump VERSION when shipping changes to force an update.
const VERSION = 'babylog-v45';
const SHELL = [
  './', 'index.html', 'privacy.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/pickers.js', 'js/store.js', 'js/space.js', 'js/cloud.js', 'js/config.js', 'js/growth.js', 'js/units.js', 'js/poop.js', 'js/cry.js', 'js/temp.js', 'js/sleep.js', 'js/install.js', 'js/home.js', 'js/news.js',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/icon-maskable-512.png',
  'fonts/plus-jakarta-sans-latin.woff2', 'fonts/plus-jakarta-sans-latin-ext.woff2',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network first for our own files (so updates show up), cache as fallback.
// 'no-cache' asks the server whether a file changed: GitHub Pages lets the browser keep files for
// 10 minutes, which hid new versions and could mix old and new files.
// Everything cross-origin (Supabase API, esm.sh) goes straight to the network.
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin) return;
  event.respondWith(
    fetch(url.href, { cache: 'no-cache', redirect: event.request.mode === 'navigate' ? 'manual' : 'follow' })
      .then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then(c => c.put(event.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
