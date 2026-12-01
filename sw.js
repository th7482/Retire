// Service worker：離線快取。
// 發布更動後請把 CACHE 的版本號加 1（bump CACHE when releasing changes）。
const CACHE = 'retire-v4';
const SHELL = ['./', './index.html', './style.css', './app.js', './model.js', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];

// 安裝時用 cache:'reload' 略過瀏覽器 HTTP 快取，確保抓到新版
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') { // 網路優先，離線時退回快取
    e.respondWith(fetch(req).catch(() => caches.match('./index.html')));
    return;
  }
  if (/\/(prices|history)\.json$/.test(new URL(req.url).pathname)) { // 收盤價與歷史：網路優先，離線才用快取
    e.respondWith(fetch(req, { cache: 'no-store' }).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req)));
    return;
  }
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
    return res;
  })));
});
