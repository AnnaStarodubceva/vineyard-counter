const appOrigin = "https://annastarodubceva.github.io/vineyard-counter/";
const staticAssets = new Set([
  "demo.mp4", "index.html", "styles.css", "app.mjs", "measurements.mjs", "tracking.mjs", "vision.mjs",
  "yolo.mjs", "image-input.mjs", "field-route.mjs", "manifest.webmanifest", "sw.js",
  "vinea-192.png", "vinea-512.png", "vinea-parcels.webp", "vineyard-trace.mjs",
  "vinea-parcels-mobile.webp", "vinea-trunks.webp", "vinea-lane.webp", "shared-report.mjs",
  "route-workspace.mjs", "qrcode.mjs",
  "fonts/cormorant-italic-cyrillic.woff2", "fonts/prata-cyrillic.woff2",
  "fonts/cormorant-cyrillic.woff2", "fonts/cormorant-latin.woff2",
  "fonts/manrope-cyrillic.woff2", "fonts/manrope-latin.woff2",
  "inference/model.json", "inference/vine-trunk-yolov2.onnx",
  "inference/ort/ort.wasm.min.mjs", "inference/ort/ort-wasm-simd-threaded.mjs",
  "inference/ort/ort-wasm-simd-threaded.wasm",
]);

const upsert = `
  INSERT INTO route_measurements (owner_id, route_code, row_number, count, side, saved_at, saved_ms, method, status, details)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (owner_id, route_code, row_number) DO UPDATE SET
    count = excluded.count, side = excluded.side, saved_at = excluded.saved_at,
    saved_ms = excluded.saved_ms, method = excluded.method, status = excluded.status, details = excluded.details
  WHERE (
    excluded.status = 'complete', excluded.saved_ms, excluded.count, excluded.side, excluded.method
  ) > (
    route_measurements.status = 'complete', route_measurements.saved_ms, route_measurements.count,
    route_measurements.side, route_measurements.method
  )
`;
const select = `
  SELECT row_number AS row, count, side, saved_at AS savedAt, method, status, details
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

const validDevice = (device) => typeof device === "string" && /^[a-f0-9-]{36}$/.test(device);
const validTeamCode = (code) => typeof code === "string" && /^R-[A-F0-9]{24}$/.test(code);
const sides = ["left", "right"];
const reviews = ["interrupted", "visibility", "no-crossings", "conflict"];
const sideName = (side) => side === "left" ? "Левая камера" : "Правая камера";

function detailsOf(entry, name) {
  const details = { author: name || sideName(entry.side) };
  if (reviews.includes(entry.review)) details.review = entry.review;
  if (Array.isArray(entry.history)) {
    details.history = entry.history.slice(0, 10).filter((version) => version && validMeasurement({
      ...version, row: entry.row, side: entry.side,
    })).map(({ count, savedAt, method, status, author }) => ({
      count, savedAt, method, status,
      ...(typeof author === "string" && author ? { author: author.slice(0, 80) } : {}),
    }));
    if (!details.history.length) delete details.history;
  }
  return JSON.stringify(details);
}

function displayName(request) {
  const value = request.headers.get("oai-authenticated-user-full-name") ?? "";
  try {
    const encoded = request.headers.get("oai-authenticated-user-full-name-encoding") === "percent-encoded-utf-8";
    return (encoded ? decodeURIComponent(value) : value).trim().slice(0, 80);
  } catch {
    return "";
  }
}

function findDevice(db, user, device, code) {
  return validDevice(device) ? db.prepare(
    "SELECT owner_id AS owner, side, role FROM field_devices WHERE user_id = ? AND device_id = ? AND route_code = ?",
  ).bind(user, device, code).first() : null;
}

async function teamState(db, owner, code, device) {
  const route = await db.prepare("SELECT name FROM field_routes WHERE owner_id = ? AND route_code = ?").bind(owner, code).first();
  if (!route) return null;
  const { results } = await db.prepare("SELECT side FROM field_devices WHERE owner_id = ? AND route_code = ?").bind(owner, code).all();
  return { name: route.name, role: device?.role ?? "owner", side: device?.side, sides: results.map(({ side }) => side) };
}

async function syncRoute(request, db, user, report) {
  if (!report || typeof report.code !== "string" || !/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(report.code)
    || !Array.isArray(report.measurements) || report.measurements.length > 40
    || !report.measurements.every(validMeasurement)
    || new Set(report.measurements.map((entry) => entry.row)).size !== report.measurements.length) {
    return json({ error: "Проверьте маршрут и замеры." }, 400);
  }

  const { code, measurements } = report;
  const device = validTeamCode(code) ? await findDevice(db, user, report.device, code) : null;
  if (report.member && !device) return json({ error: "Телефон больше не подключён к маршруту." }, 403);
  const owner = device?.owner ?? user;
  const assignedSide = entry => {
    const lowerOnLeft = Math.ceil(entry.row / 2) % 2 === 1;
    return (entry.row % 2 === 1) === lowerOnLeft ? "left" : "right";
  };
  if (device?.role === "operator" && measurements.some((entry) => entry.side !== device.side || assignedSide(entry) !== device.side)) {
    return json({ error: "Этот телефон может сохранять замеры только своей стороны." }, 403);
  }
  const reads = db.prepare(select).bind(owner, code);
  const name = displayName(request);
  const result = measurements.length
    ? (await db.batch([
      ...measurements.map((entry) => {
        const { row, count, side, savedAt, method, status } = entry;
        return db.prepare(upsert).bind(owner, code, row, count, side, savedAt, Date.parse(savedAt),
          method, status, detailsOf(entry, name));
      }),
      reads,
    ])).at(-1)
    : await reads.all();
  const team = validTeamCode(code) ? await teamState(db, owner, code, device) : null;
  return json({ version: 2, code, ...(team ? { team } : {}),
    measurements: result.results.map(({ details, ...entry }) => ({ ...entry, ...JSON.parse(details) })) });
}

async function invite(db, user, { device, code, name, side }) {
  const cleanName = typeof name === "string" ? name.trim() : "";
  if (!validTeamCode(code) || !cleanName || cleanName.length > 64 || !sides.includes(side)) {
    return json({ error: "Укажите название участка и сторону телефона." }, 400);
  }
  const existing = await findDevice(db, user, device, code);
  if (existing && (existing.role !== "owner" || existing.side !== side)) {
    return json({ error: "Приглашение создаёт владелец со своей камеры." }, 403);
  }
  const token = crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
  const now = Date.now();
  await db.batch([
    db.prepare("INSERT INTO field_routes VALUES (?, ?, ?) ON CONFLICT(owner_id, route_code) DO NOTHING").bind(user, code, cleanName),
    db.prepare(`INSERT INTO field_devices VALUES (?, ?, ?, ?, ?, 'owner')
      ON CONFLICT(owner_id, route_code, side) DO UPDATE SET user_id=excluded.user_id, device_id=excluded.device_id, role='owner'
      WHERE field_devices.role = 'owner'`).bind(user, code, side, user, device),
    db.prepare("DELETE FROM field_invites WHERE owner_id = ? AND (expires_at < ? OR route_code = ?)")
      .bind(user, now, code),
    db.prepare("INSERT INTO field_invites (token, owner_id, route_code, side, expires_at) VALUES (?, ?, ?, ?, ?)")
      .bind(token, user, code, side === "left" ? "right" : "left", now + 3_600_000),
  ]);
  return json({ token, team: await teamState(db, user, code, { role: "owner", side }) });
}

async function join(db, user, { token, device }) {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token)) {
    return json({ error: "Ссылка-приглашение недействительна." }, 400);
  }
  const invitation = await db.prepare(`SELECT owner_id AS owner, route_code AS code, side FROM field_invites
    WHERE token = ? AND expires_at >= ? AND (claimed_by IS NULL OR (claimed_by = ? AND claimed_device = ?))`)
    .bind(token, Date.now(), user, device).first();
  if (!invitation) return json({ error: "Приглашение истекло или уже использовано." }, 404);
  const previous = await findDevice(db, user, device, invitation.code);
  if (previous && (previous.role === "owner" || previous.owner !== invitation.owner || previous.side !== invitation.side)) {
    return json({ error: "Откройте приглашение на другом телефоне." }, 409);
  }
  const now = Date.now();
  await db.batch([
    db.prepare(`UPDATE field_invites SET claimed_by = ?, claimed_device = ?
      WHERE token = ? AND expires_at >= ? AND claimed_by IS NULL`).bind(user, device, token, now),
    db.prepare(`INSERT INTO field_devices (owner_id, route_code, side, user_id, device_id, role)
      SELECT owner_id, route_code, side, ?, ?, 'operator' FROM field_invites
      WHERE token = ? AND expires_at >= ? AND claimed_by = ? AND claimed_device = ?
      ON CONFLICT(owner_id, route_code, side) DO UPDATE SET user_id=excluded.user_id, device_id=excluded.device_id
      WHERE field_devices.role = 'operator'`).bind(user, device, token, now, user, device),
  ]);
  const access = await findDevice(db, user, device, invitation.code);
  if (!access || access.owner !== invitation.owner) return json({ error: "Приглашение уже использовано." }, 409);
  return json({ code: invitation.code, team: await teamState(db, access.owner, invitation.code, access) });
}

async function handleApi(request, url, db) {
  if (request.method !== "POST") return json({ error: "Используйте VineaVision." }, 405);
  const user = request.headers.get("oai-authenticated-user-id");
  if (!user) return json({ error: "Войдите в ChatGPT для доступа к общему отчёту." }, 401);
  const origin = request.headers.get("Origin");
  if (origin && origin !== url.origin) return json({ error: "Откройте общий отчёт в VineaVision." }, 403);
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("Content-Type") ?? "")) {
    return json({ error: "Нужны данные в формате JSON." }, 415);
  }
  let data;
  try {
    const body = await request.text();
    if (body.length > 131_072) return json({ error: "Слишком много данных за один запрос." }, 413);
    data = JSON.parse(body);
  } catch {
    return json({ error: "Не удалось прочитать запрос." }, 400);
  }
  try {
    if (url.pathname === "/api/route-sync") return await syncRoute(request, db, user, data);
    if (!validDevice(data?.device)) return json({ error: "Не удалось распознать телефон." }, 400);
    if (data.action === "invite") return await invite(db, user, data);
    if (data.action === "join") return await join(db, user, data);
    return json({ error: "Операция недоступна." }, 400);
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
    if (url.pathname === "/api/route-sync" || url.pathname === "/api/team") return handleApi(request, url, env.DB);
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
