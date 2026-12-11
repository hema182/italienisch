// Vokabeltrainer – Service Worker: App offline verfügbar machen
const VERSION = 'vt-2026-12-11b';
const CORE = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== 'vt-media' && k !== 'vt-state').map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Medien-Cache begrenzen (älteste Einträge zuerst löschen)
async function trim(c, max) { const ks = await c.keys(); for (let i = 0; i < ks.length - max; i++) await c.delete(ks[i]); }

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // App-Seite: zuerst Netz (für Updates), sonst Offline-Kopie
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(r => { const c = r.clone(); caches.open(VERSION).then(x => x.put('./index.html', c)); return r; })
      .catch(() => caches.match('./index.html')));
    return;
  }
  // eigene Dateien: Cache zuerst
  if (url.origin === location.origin) {
    e.respondWith(caches.match(req).then(r => r || fetch(req)));
    return;
  }
  // Schriften und Wikipedia-Fotos: für offline merken
  if (/fonts\.(googleapis|gstatic)\.com$/.test(url.hostname) || url.hostname === 'upload.wikimedia.org') {
    e.respondWith(caches.open('vt-media').then(async c => {
      const hit = await c.match(req);
      const net = fetch(req).then(r => { if (r && (r.ok || r.type === 'opaque')) c.put(req, r.clone()).then(() => trim(c, 150)); return r; }).catch(() => hit);
      return hit || net;
    }));
  }
  // alles andere (Google-Sheets- und Wikipedia-Abfragen) geht direkt ins Netz
});

// Tägliche Erinnerung (Periodic Background Sync – Chrome/Edge bei installierter App)
self.addEventListener('periodicsync', e => {
  if (e.tag !== 'vt-reminder') return;
  e.waitUntil((async () => {
    const c = await caches.open('vt-state');
    const r = await c.match('/__vt_state'); if (!r) return;
    const st = await r.json(); if (!st.on) return;
    const now = new Date(), today = now.toLocaleDateString('sv');
    const [h, m] = (st.time || '19:00').split(':').map(Number);
    if (st.last === today || st.notified === today) return;
    if (now.getHours() * 60 + now.getMinutes() < h * 60 + m) return;
    st.notified = today;
    await c.put('/__vt_state', new Response(JSON.stringify(st), { headers: { 'content-type': 'application/json' } }));
    await self.registration.showNotification('Ciao! Zeit für Italienisch', {
      body: 'Ein paar Minuten reichen – dein Tagesziel wartet.', icon: 'icon-192.png', badge: 'icon-192.png', tag: 'vt-reminder'
    });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then(ws => ws.length ? ws[0].focus() : clients.openWindow('./')));
});
