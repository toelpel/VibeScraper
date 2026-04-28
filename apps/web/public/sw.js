// VibeScraper service worker — minimal "app-shell" cache for installability
// and a tolerant offline fallback. We deliberately avoid pre-caching every
// asset (Pixi bundles, soundfont) because they're big and would bloat the
// install. Instead we cache-on-fetch with a network-first strategy for
// navigation, and stale-while-revalidate for everything else.
//
// Bump CACHE_VERSION when shipping a release that needs old caches purged.
const CACHE_VERSION = "vibescraper-v1";
const APP_SHELL = ["/", "/index.html", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL).catch(() => {})),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // Don't intercept the API — it's stateful and live-only.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/health")) return;
  // Cross-origin (Google Fonts, etc.): let the browser handle it.
  if (url.origin !== self.location.origin) return;

  // Navigation requests: network-first, fall back to cached index for offline.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(() => caches.match("/index.html").then((r) => r ?? Response.error())),
    );
    return;
  }

  // Static assets: stale-while-revalidate.
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === "basic") {
            const copy = res.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    }),
  );
});
