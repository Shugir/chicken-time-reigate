/**
 * The service worker, served from /sw.js by app/sw.js/route.ts (a route handler rather
 * than public/sw.js so it can carry no-cache headers without touching next.config.ts).
 *
 * Deliberately tiny. It caches exactly one thing, the self-contained /offline page, and
 * only answers a navigation with it when the network request itself fails. It never
 * intercepts sub-resources, /api/*, Supabase auth or Stripe checkout, and never caches a
 * real HTML page, so a stale menu, price or order status can never be served.
 */
export const OFFLINE_CACHE = 'ct-offline-v1'

export const SERVICE_WORKER_SOURCE = `/* New Chicken Time service worker: offline fallback + Web Push alerts. */
const OFFLINE_URL = '/offline'
const CACHE = '${OFFLINE_CACHE}'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.add(new Request(OFFLINE_URL, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  // Navigations only, same origin only. Everything else goes straight to the network.
  if (request.mode !== 'navigate' || request.method !== 'GET') return
  if (new URL(request.url).origin !== self.location.origin) return
  event.respondWith(
    fetch(request).catch(() =>
      caches.match(OFFLINE_URL).then((cached) => cached || Response.error()),
    ),
  )
})

// Order, dispatch and delivery alerts sent by lib/pwa/web-push.ts.
self.addEventListener('push', (event) => {
  let data = {}
  try { data = event.data ? event.data.json() : {} } catch (_) { data = { body: event.data ? event.data.text() : '' } }
  if (!data.title) return
  const options = {
    body: data.body || '',
    icon: data.icon || '/favicon.ico',
    badge: data.badge || data.icon || '/favicon.ico',
    data: { url: data.url || '/' },
  }
  // A tag replaces the previous alert for the same order instead of stacking them.
  if (data.tag) { options.tag = data.tag; options.renotify = true }
  event.waitUntil(self.registration.showNotification(data.title, options))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = (event.notification.data && event.notification.data.url) || '/'
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const win of wins) {
        if (new URL(win.url).pathname === new URL(url, self.location.origin).pathname && 'focus' in win) return win.focus()
      }
      return self.clients.openWindow ? self.clients.openWindow(url) : undefined
    }),
  )
})
`

/** The branded offline page: inline CSS and no external assets, since nothing else is cached. */
export function offlineHtml(storeName: string): string {
  const name = storeName.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#0f0d0d">
<title>Offline — ${name}</title>
<style>
  *{box-sizing:border-box}
  html,body{margin:0;min-height:100%;background:#0f0d0d;color:#fff;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
  main{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px}
  .card{width:100%;max-width:420px;background:#171515;border:1px solid rgba(255,255,255,.1);border-radius:20px;padding:32px 24px;text-align:center}
  .mark{width:56px;height:56px;margin:0 auto 20px;border-radius:16px;background:#E4002B;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:24px}
  h1{margin:0 0 8px;font-size:22px;font-weight:900}
  p{margin:0 0 24px;color:rgba(255,255,255,.6);line-height:1.5;font-size:15px}
  button{min-height:44px;padding:0 24px;border:0;border-radius:12px;background:#E4002B;color:#fff;font-weight:800;font-size:15px;cursor:pointer}
  button:focus-visible{outline:2px solid #FFC72C;outline-offset:3px}
  small{display:block;margin-top:20px;color:rgba(255,255,255,.35);font-size:12px}
</style>
</head>
<body>
<main>
  <div class="card">
    <div class="mark" aria-hidden="true">CT</div>
    <h1>You're offline</h1>
    <p>We can't reach ${name} right now. Check your connection and try again.</p>
    <button type="button" onclick="location.reload()">Try again</button>
    <small>${name}</small>
  </div>
</main>
</body>
</html>`
}
