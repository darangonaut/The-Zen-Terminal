const CACHE_NAME = 'zen-terminal-v3';
const ASSETS_TO_CACHE = [
    './',
    './index.html',
    './style.css',
    './manifest.json',
    './images/icon-192.png',
    './images/icon-512.png',
    './js/main.js',
    './js/terminal.js',
    './js/state.js',
    './js/auth.js',
    './js/theme.js',
    './js/focus.js',
    './js/break.js',
    './js/input-manager.js',
    './js/command-registry.js',
    './js/commands-logic.js',
    './js/commands.js',
    './js/audio.js',
    './js/notifications.js',
    './js/firebase-config.js',
    './js/choice.js',
    './js/merge.js',
    // External libraries (cache them so they work offline)
    'https://cdn.jsdelivr.net/npm/xterm@5.1.0/css/xterm.css',
    'https://cdn.jsdelivr.net/npm/xterm@5.1.0/lib/xterm.js',
    'https://cdn.jsdelivr.net/npm/xterm-addon-fit@0.7.0/lib/xterm-addon-fit.js'
];

// Firebase SDK modules imported by auth.js / firebase-config.js. Without them
// the module graph fails to load offline, but they are cached best-effort so a
// single failed fetch can't break the whole install (cache.addAll is atomic).
const OPTIONAL_ASSETS = [
    'https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js',
    'https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js',
    'https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js'
];

// Versioned, immutable CDN files are safe to serve cache-first.
const CDN_HOSTS = ['cdn.jsdelivr.net', 'www.gstatic.com'];

// 1. Install Service Worker & Cache Assets
self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) =>
            // App shell: atomic. Firebase modules: individually, failures ignored.
            cache.addAll(ASSETS_TO_CACHE).then(() =>
                Promise.allSettled(OPTIONAL_ASSETS.map((url) => cache.add(url)))
            )
        )
    );
});

// 2. Serve requests
// - App files: network first (so updates reach users), cache as offline fallback.
// - Pinned CDN files: cache first.
// - Everything else (Firebase/Firestore API calls, POSTs): untouched.
self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);

    if (url.origin === self.location.origin) {
        event.respondWith(
            fetch(request)
                .then((response) => {
                    if (response.ok) {
                        const copy = response.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
                    }
                    return response;
                })
                .catch(() => caches.match(request, { ignoreSearch: true }))
        );
        return;
    }

    if (CDN_HOSTS.includes(url.hostname)) {
        event.respondWith(
            caches.match(request).then((response) => response || fetch(request))
        );
    }
});

// 3. Update Service Worker (Cleanup old caches)
self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keyList) => {
            return Promise.all(
                keyList.map((key) => {
                    if (key !== CACHE_NAME) {
                        return caches.delete(key);
                    }
                })
            );
        })
    );
});
