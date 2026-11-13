const CACHE = 'gusto-v5-2026';
const SHELL = ['/manifest.json', '/icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const OFFLINE_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>Offline · Gusto Ops</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font-family:system-ui,sans-serif;padding:3rem 1.5rem;text-align:center;background:#f8fafc;color:#0f172a}
h1{font-size:1.25rem;margin-bottom:.5rem}p{color:#64748b;margin-bottom:1.5rem}
button{background:#0d9488;color:#fff;border:0;padding:.6rem 1.25rem;border-radius:.5rem;font-weight:500;cursor:pointer}</style>
</head><body>
<h1>You're offline</h1>
<p>Reconnect to continue. Queued log entries will sync automatically.</p>
<button onclick="location.reload()">Retry</button>
</body></html>`;

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/_next/')) return;

  // Navigation: network-only, offline page on failure. Never cache HTML.
  if (e.request.mode === 'navigate') {
    e.respondWith(
      fetch(e.request).catch(() =>
        new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
      )
    );
    return;
  }

  // Static assets: network-first, cache as fallback
  e.respondWith(
    fetch(e.request)
      .then(r => {
        if (r.ok) {
          const copy = r.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return r;
      })
      .catch(() => caches.match(e.request).then(m => m || new Response('', { status: 503 })))
  );
});
