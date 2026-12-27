const prefix = `vineyard:${self.registration.scope}:`;
const version = `${prefix}v36`;
const shell = [
  "./index.html", "./styles.css", "./app.mjs", "./measurements.mjs", "./tracking.mjs", "./vision.mjs",
  "./yolo.mjs", "./image-input.mjs", "./field-route.mjs", "./manifest.webmanifest?v=2", "./vinea-192.png", "./vinea-512.png?v=2", "./vinea-parcels.webp",
  "./vineyard-trace.mjs", "./shared-report.mjs", "./vinea-parcels-mobile.webp", "./vinea-trunks.webp", "./vinea-lane.webp",
  "./route-workspace.mjs", "./qrcode.mjs",
  "./fonts/cormorant-italic-cyrillic.woff2", "./fonts/prata-cyrillic.woff2",
  "./fonts/cormorant-cyrillic.woff2", "./fonts/cormorant-latin.woff2", "./fonts/manrope-cyrillic.woff2", "./fonts/manrope-latin.woff2",
  "./inference/model.json", "./inference/vine-trunk-yolov2.onnx",
  "./inference/ort/ort.wasm.min.mjs", "./inference/ort/ort-wasm-simd-threaded.mjs",
  "./inference/ort/ort-wasm-simd-threaded.wasm",
];

self.addEventListener("install", (event) => {
  const assets = new URL(self.location.href).searchParams.has("accounts") ? [...shell, "./account.mjs", "./pages.mjs", "./login", "./register", "./profile", "./field"] : shell;
  const freshShell = assets.map((path) => new Request(path, { cache: "reload" }));
  event.waitUntil(caches.open(version).then((cache) => cache.addAll(freshShell)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((key) => key.startsWith(prefix) && key !== version).map((key) => caches.delete(key)),
  )).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;
  if (new URL(request.url).pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") {
    const url = new URL(request.url);
    const page = url.pathname === new URL(self.registration.scope).pathname ? "./index.html" : url.pathname;
    event.respondWith(caches.open(version).then((cache) => cache.match(page)).then((html) => html || fetch(request)));
    return;
  }
  event.respondWith(caches.open(version).then((cache) => cache.match(request)).then((asset) => asset || fetch(request)));
});
