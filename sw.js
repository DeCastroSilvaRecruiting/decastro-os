// De Castro OS service worker: network first, so you always get the latest version when online,
// with the last good copy as a fallback when the phone is offline. Only this site's own files are cached;
// GitHub API calls and anything else off-site always go straight to the network.
//
// Code and styles are requested as file?v=<release>, where <release> comes from version.json (read fresh on every
// visit). Right after a deploy GitHub's CDN updates files at different moments; asking for the release by name means
// old and new modules are never mixed, while the CDN still caches each release.
const CACHE = 'dcos-v4';
let release = '', ready = null;
const readRelease = () => (ready = fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {})).then((j) => { release = String(j.v || ''); }).catch(() => {}));
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html'])).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.endsWith('/version.json')) return;
  if (req.mode === 'navigate') {
    readRelease();
    e.respondWith(fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); } return res; })
      .catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html'))));
    return;
  }
  const code = /\.(js|mjs|css)$/.test(url.pathname);   // data (models, manifests) keeps plain revalidation
  e.respondWith((async () => {
    if (code && !ready) readRelease();
    if (code) await ready;
    const target = code && release ? `${url.pathname}${url.search ? `${url.search}&` : '?'}v=${release}` : req.url;
    try {
      let res = await fetch(target, { cache: 'no-cache', credentials: 'same-origin' });
      if (!res.ok && target !== req.url) res = await fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' });
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); return res; }
      return (await caches.match(req)) || res;
    } catch {
      return (await caches.match(req)) || caches.match('./index.html');
    }
  })());
});
