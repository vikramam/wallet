const CACHE_VERSION = "docvault-v2";
const STATIC_ASSETS = [
  "/",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
  "/wasm/zxing_reader.wasm",
  "/wasm/ort-wasm-simd-threaded.wasm",
  "/wasm/ort-wasm-simd-threaded.mjs",
  "/wasm/pdf.worker.min.mjs",
  "/models/det.onnx",
  "/models/rec.onnx",
  "/models/dict.txt",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => {
      return Promise.allSettled(STATIC_ASSETS.map((url) => cache.add(url)));
    })
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_VERSION)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Never cache Auth.js or Google Drive API routes
  if (url.pathname.startsWith("/api/")) return;

  // Cache-first for large static WASM, ONNX models, icons, and Next static bundles
  if (
    url.pathname.startsWith("/wasm/") ||
    url.pathname.startsWith("/models/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/_next/static/")
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(CACHE_VERSION).then((c) => c.put(request, copy));
            }
            return response;
          })
      )
    );
    return;
  }

  // Network-first for HTML pages with offline fallback
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((c) => c.put(request, copy));
          }
          return response;
        })
        .catch(() => caches.match(request).then((m) => m || caches.match("/")))
    );
  }
});
