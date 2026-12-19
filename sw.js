/* GLASSES AI service worker: cache the app shell, work offline. API calls are never cached. */
const VERSION = 'glasses-v2.5.0';
const SHELL = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css', 'css/features.css', 'css/code.css', 'js/config.js', 'js/core.js', 'js/f-util.js', 'js/f-projects.js', 'js/f-viewer.js', 'js/f-image.js', 'js/f-video.js', 'js/f-vision.js', 'js/f-tools.js', 'js/f-memory.js', 'js/f-code-engine.js', 'js/f-code-ui.js', 'js/f-agent-runtime.js', 'js/main.js', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); } return res; }).catch(() => caches.match(req).then(r => r || caches.match('index.html'))));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const data = e.notification.data || {};
  const target = new URL(data.url || './?agentChat=' + encodeURIComponent(data.chatId || '') + '#chat', self.registration.scope).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      try {
        if (new URL(c.url).origin !== location.origin) continue;
        if (data.chatId) c.postMessage({ type: 'glasses:agent-notification', chatId: String(data.chatId) });
        await c.focus();
        return;
      } catch (err) {}
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
