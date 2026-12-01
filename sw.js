// De Castro OS service worker: network first, so you always get the latest version when online,
// with the last good copy as a fallback when the phone is offline. Only this site's own files are cached;
// GitHub API calls and anything else off-site always go straight to the network.
const CACHE = 'dcos-v3';
// One token per page load: code and data files are fetched as file?v=<token>, which skips GitHub's CDN copies.
// Right after a deploy the CDN updates files at different moments, and mixing old and new modules breaks the app.
let token = Date.now();
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html'])).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // Revalidate with the server every time (a cheap 304 when nothing changed). Without this the browser's HTTP cache
  // served copies up to 10 minutes old after an update, so new and old code and models could be mixed.
  if (req.mode === 'navigate') token = Date.now();
  const code = /\.(js|mjs|css|json|html)$/.test(url.pathname);
  const target = code ? `${url.pathname}${url.search ? `${url.search}&` : '?'}v=${token}` : req.url;
  const fresh = req.mode === 'navigate' ? fetch(req, { cache: 'no-cache' }) : fetch(target, { cache: 'no-cache', credentials: 'same-origin' });
  e.respondWith(fresh.then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })
    .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html'))));
});
