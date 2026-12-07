/* على يمين — Service Worker
   - يخزّن ملفات التطبيق ليفتح بسرعة وحتى لو انقطع الإنترنت (واجهة فقط، الطلبات تحتاج اتصال).
   - الشبكة أولاً: دايماً بيجيب آخر نسخة إذا في إنترنت.
   - لا يتدخل بطلبات Firebase والخرائط والخدمات الخارجية.
   غيّر رقم VERSION عند كل تحديث كبير لتنمسح النسخة القديمة. */
const VERSION = 'v2.1.0';
const CACHE = 'ala-yamin-' + VERSION;
const SHELL = [
  './', 'index.html', 'style.css', 'legal.css', 'app.js', 'config.js',
  'logo.webp', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'manifest.webmanifest',
  'privacy.html', 'terms.html'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('ala-yamin-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;           // الخدمات الخارجية: مباشرة من الشبكة

  e.respondWith(
    fetch(req)
      .then(res => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req).then(hit => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const c of list) { if ('focus' in c) return c.focus(); }
      return self.clients.openWindow('./');
    })
  );
});
