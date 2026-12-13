const cacheName = 'myna-offline-__PWA_BUILD_ID__';
const offlineUrl = new URL('offline.html', self.registration.scope).href;
const readerUrl = new URL('password-backup.html', self.registration.scope).href;
const readerAssets = __READER_ASSETS__.map(path => new URL(path, self.registration.scope).href);
const offlineAssets = __OFFLINE_ASSETS__.map(path => new URL(path, self.registration.scope).href);
const staticAssets = new Set([...readerAssets, ...offlineAssets]);

self.addEventListener('install', event => {
    event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
        [offlineUrl, readerUrl, ...staticAssets].map(url => new Request(url, { cache: 'reload' }))
    )));
});

self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names.filter(name => name.startsWith('myna-offline-') && name !== cacheName).map(name => caches.delete(name)));
        await self.clients.claim();
    })());
});

self.addEventListener('message', event => {
    if (event.data === 'ACTIVATE_UPDATE') self.skipWaiting();
});

self.addEventListener('fetch', event => {
    const request = event.request;
    const url = new URL(request.url);
    const scope = new URL(self.registration.scope);
    if (request.method !== 'GET' || url.origin !== scope.origin) return;
    if (staticAssets.has(url.href)) {
        event.respondWith(caches.match(url.href, { cacheName, ignoreVary: true }).then(cached => cached || fetch(request)));
        return;
    }
    if (request.mode !== 'navigate') return;
    const isOffline = url.pathname === new URL(offlineUrl).pathname;
    if (isOffline) {
        event.respondWith(caches.match(offlineUrl, { cacheName }).then(cached => cached || fetch(request)));
        return;
    }
    const isPortal = url.pathname === scope.pathname || url.pathname === `${scope.pathname}index.html`;
    const isReader = url.pathname === new URL(readerUrl).pathname;
    if (!isPortal && !isReader) return;
    event.respondWith((async () => {
        try {
            return await fetch(request);
        } catch (error) {
            const cached = await caches.match(isReader ? readerUrl : offlineUrl, { cacheName });
            if (cached) return cached;
            throw error;
        }
    })());
});
