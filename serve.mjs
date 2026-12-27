import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

import { connect } from "./server/database.mjs";
import { api } from "./server/api.mjs";

import { renderPage } from "./server/pages.mjs";

const assets = new Map([
  ["index.html", "text/html; charset=utf-8"],
  ["styles.css", "text/css; charset=utf-8"],
  ["demo.mp4", "video/mp4"],
  ["dashboard.mjs", "text/javascript; charset=utf-8"],
  ["pages.mjs", "text/javascript; charset=utf-8"],
  ["account.mjs", "text/javascript; charset=utf-8"],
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

const port = Number(process.argv[2] ?? process.env.PORT ?? 8080);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Port must be between 1 and 65535.");

const db = connect();
const origin = process.env.VINEA_ORIGIN || "http://localhost:" + port;
if (process.env.VINEA_ORIGIN && (!origin.startsWith("https://") || new URL(origin).origin !== origin)) {
  throw Error("Set VINEA_ORIGIN to the HTTPS origin without a trailing slash.");
}
createServer(async (request, response) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  const path = request.url.split("?")[0];
  if (path.startsWith("/api/")) {
    try {
      await api(db, request, response, origin, path);
    } catch (error) {
      console.error("API request failed", error.code ?? error.name);
      if (!response.headersSent) response.writeHead(500);
      response.end();
    }
    return;
  }
  const page = renderPage(path === "/index.html" ? "/" : path);
  if (page) {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" });
    response.end(page);
    return;
  }
  const filename = path === "/field" ? "index.html" : path.slice(1);
  if (!assets.has(filename)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const content = await readFile(new URL(`./docs/${filename}`, import.meta.url));
    if (filename === "demo.mp4") {
      response.setHeader("Accept-Ranges", "bytes");
      const range = /^bytes=(\d+)-(\d*)$/.exec(request.headers.range ?? "");
      if (range) {
        const start = Number(range[1]);
        const end = Math.min(Number(range[2] || content.length - 1), content.length - 1);
        if (start > end) {
          response.writeHead(416, { "Content-Range": "bytes */" + content.length }).end();
          return;
        }
        response.writeHead(206, {
          "Content-Type": "video/mp4", "Content-Length": end - start + 1,
          "Content-Range": "bytes " + start + "-" + end + "/" + content.length,
        });
        response.end(content.subarray(start, end + 1));
        return;
      }
    }
    response.writeHead(200, { "Content-Type": assets.get(filename), "Cache-Control": "no-cache" });
    response.end(filename === "index.html"
      ? content.toString().replace('<html lang="ru">', '<html lang="ru" data-accounts>')
        .replace('<body id="page-top">', '<body id="page-top" hidden>')
      : content);
  } catch {
    response.writeHead(500).end();
  }
}).listen(port, "127.0.0.1", () => console.log(origin));
