const prefix = `vineyard:${self.registration.scope}:`;
const version = `${prefix}v52`;
const shell = [
  "./demo.mp4", "./index.html", "./styles.css", "./app.mjs", "./measurements.mjs", "./tracking.mjs", "./vision.mjs",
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
  const assets = new URL(self.location.href).searchParams.has("accounts") ? [...shell, "./account.mjs", "./pages.mjs", "./dashboard.mjs", "./login", "./register", "./profile", "./field"] : shell;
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
  if (new URL(request.url).pathname === new URL("./demo.mp4", self.registration.scope).pathname && request.headers.has("range")) {
    event.respondWith(videoRange(request));
    return;
  }
  if (request.url === new URL("./styles.css", self.registration.scope).href) {
    event.respondWith(latestStyles(request));
    return;
  }
  if (request.mode === "navigate") {
    const url = new URL(request.url);
    const page = url.pathname === new URL(self.registration.scope).pathname ? "./index.html" : url.pathname;
    event.respondWith(caches.open(version).then((cache) => cache.match(page)).then((html) => html || fetch(request)));
    return;
  }
  event.respondWith(caches.open(version).then((cache) => cache.match(request)).then((asset) => asset || fetch(request)));
});

// Refresh the stylesheet independently of the much larger offline model.
async function latestStyles(request) {
  const cache = await caches.open(version);
  try {
    const response = await fetch(request, { cache: "no-cache", signal: AbortSignal.timeout(3000) });
    if (response.ok && response.headers.get("content-type")?.startsWith("text/css")) {
      await cache.put(request, response.clone()).catch(() => {});
      return response;
    }
    return await cache.match(request) || response;
  } catch (error) {
    const saved = await cache.match(request);
    if (saved) return saved;
    throw error;
  }
}

async function videoRange(request) {
  const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get("range"));
  const cached = await (await caches.open(version)).match("./demo.mp4");
  if (!range || !cached) return fetch(request);
  const video = await cached.blob();
  const start = Number(range[1]);
  const end = Math.min(Number(range[2] || video.size - 1), video.size - 1);
  if (start > end) return new Response(null, {
    status: 416, headers: { "Content-Range": "bytes */" + video.size },
  });
  return new Response(video.slice(start, end + 1, "video/mp4"), {
    status: 206,
    headers: {
      "Content-Type": "video/mp4", "Accept-Ranges": "bytes",
      "Content-Length": String(end - start + 1),
      "Content-Range": "bytes " + start + "-" + end + "/" + video.size,
    },
  });
}
