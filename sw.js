// Offline cache. When any app file changes: bump CACHE_VERSION here and the ?v= numbers in index.html.
const CACHE_VERSION = "ndr-v38";
const FILES = ["./", "index.html", "app.js?v=38", "config.js?v=38", "vendor/exceljs.min.js?v=4.4.0",
  "media.js?v=38", "log.js?v=38", "markup.js?v=38", "gemba.js?v=38", "owner.js?v=38", "users.js?v=38", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/creator.jpg"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE_VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Network first (gets updates when online), cache fallback (works offline)
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  // Always ask the server for the latest file (skip the browser's 10-minute HTTP cache),
  // fall back to the offline copy when there is no network.
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return; // other sites (e.g. the Google Sheet ID check): never cached
  const req = fetch(e.request.url, { cache: "no-cache" });
  e.respondWith(req.then((r) => {
    const copy = r.clone(); caches.open(CACHE_VERSION).then((c) => c.put(e.request, copy)); return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
