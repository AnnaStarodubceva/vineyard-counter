const appOrigin = "https://annastarodubceva.github.io/vineyard-counter/";
const staticAssets = new Set([
  "index.html", "styles.css", "app.mjs", "measurements.mjs", "tracking.mjs", "vision.mjs",
  "yolo.mjs", "image-input.mjs", "field-route.mjs", "manifest.webmanifest", "sw.js",
  "vinea-192.png", "vinea-512.png", "vinea-parcels.webp", "vineyard-trace.mjs",
  "vinea-parcels-mobile.webp", "vinea-trunks.webp", "vinea-lane.webp", "shared-report.mjs",
  "fonts/cormorant-italic-cyrillic.woff2", "fonts/prata-cyrillic.woff2",
  "fonts/cormorant-cyrillic.woff2", "fonts/cormorant-latin.woff2",
  "fonts/manrope-cyrillic.woff2", "fonts/manrope-latin.woff2",
  "inference/model.json", "inference/vine-trunk-yolov2.onnx",
  "inference/ort/ort.wasm.min.mjs", "inference/ort/ort-wasm-simd-threaded.mjs",
  "inference/ort/ort-wasm-simd-threaded.wasm",
]);

const upsert = `
  INSERT INTO route_measurements (owner_id, route_code, row_number, count, side, saved_at, saved_ms, method, status)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (owner_id, route_code, row_number) DO UPDATE SET
    count = excluded.count, side = excluded.side, saved_at = excluded.saved_at,
    saved_ms = excluded.saved_ms, method = excluded.method, status = excluded.status
  WHERE (
    excluded.status = 'complete', excluded.saved_ms, excluded.count, excluded.side, excluded.method
  ) > (
    route_measurements.status = 'complete', route_measurements.saved_ms, route_measurements.count,
    route_measurements.side, route_measurements.method
  )
`;
const select = `
  SELECT row_number AS row, count, side, saved_at AS savedAt, method, status
  FROM route_measurements WHERE owner_id = ? AND route_code = ? ORDER BY row_number
`;

function json(body, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function validMeasurement(entry) {
  return entry && Number.isSafeInteger(entry.row) && entry.row > 0
    && Number.isSafeInteger(entry.count) && entry.count >= 0 && entry.count <= 1_000_000
    && ["left", "right"].includes(entry.side)
    && ["manual", "auto", "mixed"].includes(entry.method)
    && ["partial", "complete"].includes(entry.status)
    && typeof entry.savedAt === "string" && Number.isFinite(Date.parse(entry.savedAt));
}

async function syncRoute(request, url, db) {
  if (request.method !== "POST") return json({ error: "Отправьте замеры через приложение." }, 405);
  const owner = request.headers.get("oai-authenticated-user-id");
  if (!owner) return json({ error: "Войдите в ChatGPT для доступа к общему отчёту." }, 401);
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) return json({ error: "Откройте общий отчёт в VineaVision." }, 403);
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") ?? "")) {
    return json({ error: "Нужны замеры в формате JSON." }, 415);
  }
  let report;
  try {
    const body = await request.text();
    if (body.length > 32_768) return json({ error: "Слишком много замеров за один запрос." }, 413);
    report = JSON.parse(body);
  } catch {
    return json({ error: "Не удалось прочитать замеры." }, 400);
  }
  if (!report || typeof report.code !== "string" || !/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(report.code)
    || !Array.isArray(report.measurements) || report.measurements.length > 40
    || !report.measurements.every(validMeasurement)
    || new Set(report.measurements.map((entry) => entry.row)).size !== report.measurements.length) {
    return json({ error: "Проверьте маршрут и замеры." }, 400);
  }

  const { code, measurements } = report;
  const reads = db.prepare(select).bind(owner, code);
  try {
    const result = measurements.length
      ? (await db.batch([
        ...measurements.map(({ row, count, side, savedAt, method, status }) => (
          db.prepare(upsert).bind(owner, code, row, count, side, savedAt, Date.parse(savedAt), method, status)
        )),
        reads,
      ])).at(-1)
      : await reads.all();
    return json({ version: 2, code, measurements: result.results });
  } catch {
    return json({ error: "Общий отчёт временно недоступен." }, 503);
  }
}

async function serveApp(request, url) {
  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
  const filename = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  if (!staticAssets.has(filename)) return new Response(null, { status: 404 });
  const upstream = await fetch(new URL(filename, appOrigin), { method: request.method });
  if (!upstream.ok) return new Response(null, { status: upstream.status });
  const headers = new Headers({ "Cache-Control": "private, no-cache" });
  const type = upstream.headers.get("Content-Type");
  if (type) headers.set("Content-Type", type);
  return new Response(upstream.body, { status: 200, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/route-sync") return syncRoute(request, url, env.DB);
    if (url.pathname === "/api/sync-health" && request.method === "GET") {
      try {
        await env.DB.prepare("SELECT row_number FROM route_measurements LIMIT 1").all();
        return json({ ready: true });
      } catch {
        return json({ ready: false }, 503);
      }
    }
    try {
      return await serveApp(request, url);
    } catch {
      return new Response("VineaVision временно недоступна.", {
        status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
  },
};
