import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const assets = new Map([
  ["index.html", "text/html; charset=utf-8"],
  ["styles.css", "text/css; charset=utf-8"],
  ["app.mjs", "text/javascript; charset=utf-8"],
  ["measurements.mjs", "text/javascript; charset=utf-8"],
  ["tracking.mjs", "text/javascript; charset=utf-8"],
  ["vision.mjs", "text/javascript; charset=utf-8"],
  ["image-input.mjs", "text/javascript; charset=utf-8"],
  ["field-route.mjs", "text/javascript; charset=utf-8"],
  ["vineyard-trace.mjs", "text/javascript; charset=utf-8"],
  ["shared-report.mjs", "text/javascript; charset=utf-8"],
  ["route-workspace.mjs", "text/javascript; charset=utf-8"],
  ["qrcode.mjs", "text/javascript; charset=utf-8"],
  ["yolo.mjs", "text/javascript; charset=utf-8"],
  ["sw.js", "text/javascript; charset=utf-8"],
  ["manifest.webmanifest", "application/manifest+json; charset=utf-8"],
  ["icon-192.png", "image/png"],
  ["icon-512.png", "image/png"],
  ["vinea-192.png", "image/png"],
  ["vinea-512.png", "image/png"],
  ["vineyard-hero.webp", "image/webp"],
  ["vinea-parcels.webp", "image/webp"],
  ["vinea-parcels-mobile.webp", "image/webp"],
  ["vinea-trunks.webp", "image/webp"],
  ["vinea-lane.webp", "image/webp"],
  ["fonts/cormorant-cyrillic.woff2", "font/woff2"],
  ["fonts/cormorant-latin.woff2", "font/woff2"],
  ["fonts/cormorant-italic-cyrillic.woff2", "font/woff2"],
  ["fonts/prata-cyrillic.woff2", "font/woff2"],
  ["fonts/manrope-cyrillic.woff2", "font/woff2"],
  ["fonts/manrope-latin.woff2", "font/woff2"],
  ["inference/model.json", "application/json; charset=utf-8"],
  ["inference/vine-trunk-yolov2.onnx", "application/octet-stream"],
  ["inference/ort/ort.wasm.min.mjs", "text/javascript; charset=utf-8"],
  ["inference/ort/ort-wasm-simd-threaded.mjs", "text/javascript; charset=utf-8"],
  ["inference/ort/ort-wasm-simd-threaded.wasm", "application/wasm"],
  ["inference/ort/LICENSE.txt", "text/plain; charset=utf-8"],
  ["inference/ort/ThirdPartyNotices.txt", "text/plain; charset=utf-8"],
]);

const port = Number(process.argv[2] ?? 8080);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Port must be between 1 and 65535.");

createServer(async (request, response) => {
  const path = new URL(request.url, "http://localhost").pathname;
  const filename = path === "/" ? "index.html" : path.slice(1);
  if (!assets.has(filename)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const content = await readFile(new URL(`./docs/${filename}`, import.meta.url));
    response.writeHead(200, { "Content-Type": assets.get(filename), "Cache-Control": "no-cache" });
    response.end(content);
  } catch {
    response.writeHead(500).end();
  }
}).listen(port, "127.0.0.1", () => console.log(`http://localhost:${port}`));
