// Offline support. Change CACHE whenever any app file changes so phones pick up the update.
const CACHE = 'my-spend-1-1-0';
const FILES = ['./', './index.html', './manifest.webmanifest', './icon-180.png', './icon-192.png', './icon-512.png'];

// Fetch fresh copies straight from GitHub (cache: 'reload'), so a new version never gets filled with an old copy.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== 'my-spend-cfg').map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // never touch other sites (e.g. sync)
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res.ok && req.mode === 'navigate') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy));
        }
        return res;
      }).catch(() => caches.match('./index.html'));
    })
  );
});

// Version 1.1: the number on Dad's icon. The Google script sends an empty push when Anya adds a Dad pays item.
// Ask the script for the count, set the icon number, and show a notification (Apple requires one for every push).
async function readCfg() {
  try { const r = await (await caches.open('my-spend-cfg')).match('./cfg'); return r ? await r.json() : null; } catch (e) { return null; }
}
async function pushInfo(cfg) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(cfg.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'pushInfo', key: cfg.key }), redirect: 'follow', credentials: 'omit', signal: ctl.signal });
    const j = await r.json(); return j && j.ok ? j : null;
  } catch (e) { return null; } finally { clearTimeout(t); }
}
const dollars = (c) => '$' + (Math.round(c) / 100).toFixed(2);
async function onPush(event) {
  let info = null;
  try { info = event.data ? event.data.json() : null; } catch (e) {}
  const cfg = await readCfg();
  if (!info && cfg) info = await pushInfo(cfg);
  let body = 'Anya added something for you to pay back.';
  if (info && typeof info.count === 'number') {
    try { if (self.navigator.setAppBadge) await (info.count ? self.navigator.setAppBadge(info.count) : self.navigator.clearAppBadge()); } catch (e) {}
    const last = info.last ? 'Anya: ' + dollars(info.last.amt) + ' ' + info.last.cat + (info.last.note ? ' (' + info.last.note + ')' : '') + '. ' : '';
    body = info.count ? last + info.count + ' to pay, ' + dollars(info.total) + ' in all.' : 'All paid up.';
  }
  await self.registration.showNotification('My Spend', { body, icon: 'icon-192.png', tag: 'my-spend', renotify: true, data: { url: './' } });
}
self.addEventListener('push', (event) => { event.waitUntil(onPush(event)); });
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
