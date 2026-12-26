/**
 * Inventory Lite Production Service Worker
 *
 * Caches ONLY immutable public static assets (icons, manifest, favicon).
 * NEVER caches Next.js HTML pages or build chunks so deployments never cause
 * stale ChunkLoadError / "Unable to load Sales Terminal" crashes in the PWA.
 */

const CACHE_NAME = 'inventory-lite-v3'
const STATIC_ASSETS = [
  '/manifest.json',
  '/icons/icon-192x192.png',
  '/icons/icon-512x512.png',
  '/icons/icon.svg',
  '/favicon.ico',
]

const OFFLINE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Offline — Inventory Lite</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px; max-width: 380px; text-align: center; box-shadow: 0 1px 3px rgba(15,23,42,0.06); }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 14px; color: #475569; margin: 0 0 20px; line-height: 1.5; }
    button { background: #4f46e5; color: #fff; border: 0; border-radius: 8px; padding: 10px 20px; font-size: 14px; font-weight: 600; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>You&apos;re offline</h1>
    <p>Check your internet connection and tap retry to open Inventory Lite.</p>
    <button onclick="window.location.reload()">Retry</button>
  </div>
</body>
</html>`

// Install Event: Cache only immutable public assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('Service worker precache warning:', err)
      })
    })
  )
  self.skipWaiting()
})

// Activate Event: Purge ALL old caches (including previously cached stale HTML)
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((cacheName) => cacheName !== CACHE_NAME)
          .map((cacheName) => caches.delete(cacheName))
      )
    })
  )
  self.clients.claim()
})

// Fetch Event
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)

  // 1. NEVER cache Appwrite API, Next.js API routes, or non-GET requests
  if (
    url.pathname.includes('/v1/databases') ||
    url.pathname.includes('/v1/account') ||
    url.pathname.includes('/v1/storage') ||
    url.pathname.startsWith('/api/') ||
    event.request.method !== 'GET'
  ) {
    event.respondWith(
      fetch(event.request).catch(() => {
        return new Response(
          JSON.stringify({
            error: 'Offline',
            message: 'You are currently offline. Please check your network connection.',
          }),
          {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          }
        )
      })
    )
    return
  }

  // 2. NEVER cache Next.js JS/CSS chunks or RSC payloads (prevents ChunkLoadError after deploy)
  if (
    url.pathname.startsWith('/_next/') ||
    url.searchParams.has('_rsc')
  ) {
    return
  }

  // 3. Network-Only for HTML Navigation (never serve stale HTML referencing deleted chunks)
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(() => {
        return new Response(OFFLINE_HTML, {
          status: 503,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        })
      })
    )
    return
  }

  // 4. Only cache-first for same-origin static icons/images/manifest
  const isStaticAsset =
    url.origin === self.location.origin &&
    /\.(png|jpg|jpeg|webp|svg|ico|json)$/i.test(url.pathname)

  if (!isStaticAsset) {
    return
  }

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse
      }

      return fetch(event.request).then((networkResponse) => {
        if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic') {
          return networkResponse
        }

        const responseToCache = networkResponse.clone()
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, responseToCache)
        })

        return networkResponse
      })
    })
  )
})

// Listen for update skip waiting message
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting()
  }
})
