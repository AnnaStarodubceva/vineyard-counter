import { emailCodes } from "./mail.mjs";
import { argon2, createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import worker from "../sync/worker.mjs";
import { routeDatabase } from "./database.mjs";

const derive = promisify(argon2);
const digest = (value) => createHash("sha256").update(value).digest("hex");
const lifetime = 14 * 86400;
const attempts = new Map();
let hashing = 0;

function limited(key, max = 20) {
  const now = Date.now();
  const entry = attempts.get(key);
  if (entry?.until > now) return ++entry.count > max;
  if (attempts.size >= 10000) {
    for (const [id, value] of attempts) if (value.until <= now) attempts.delete(id);
    if (attempts.size >= 10000) return true;
  }
  attempts.set(key, { count: 1, until: now + 600000 });
  return false;
}

async function authenticate(db, data, address, send, issue, codes) {
  const email = typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
  const name = typeof data.name === "string" ? data.name.trim() : "";
  const requesting = data.action === "request-code";
  const purpose = requesting ? data.purpose : data.action;
  const register = purpose === "register";
  const reset = purpose === "reset";
  if (requesting && !register && !reset) return send(400, { error: "Неверный тип запроса." });
  if (email.length > 254 || !/^[^\s@,;<>:"()\\]+@[^\s@,;<>:"()\\]+\.[^\s@,;<>:"()\\]+$/.test(email)) {
    return send(400, { error: "Проверьте адрес электронной почты." });
  }
  if (register && (name.length > 60 || !/^\p{L}[\p{L}\p{M}’'\-]*(?: +\p{L}[\p{L}\p{M}’'\-]*)+$/u.test(name))) {
    return send(400, { error: "Укажите фамилию и имя. Отчество добавьте, если оно есть." });
  }
  if (!requesting && (typeof data.password !== "string" || [...data.password].length < 10 || data.password.length > 256)) {
    return send(400, { error: "Пароль должен содержать от 10 до 256 символов." });
  }
  if (hashing >= 4 || limited("ip:" + address) || limited("email:" + email)
    || (requesting && limited("mail:" + email, 5))) {
    return send(429, { error: "Слишком много попыток. Повторите позже." });
  }
  const existing = db.prepare("SELECT * FROM accounts WHERE email=?").get(email);
  if (register && existing) return send(409, { error: "Эта почта уже зарегистрирована. Войдите в аккаунт." });
  if (requesting) return codes.request(email, purpose, existing && !existing.blocked, send);
  if ((register || reset) && (!codes.consume(email, purpose, data.code) || (reset && !existing))) {
    return send(400, { error: "Код неверный или истёк. Проверьте письмо или запросите новый код." });
  }
  const [salt, expected] = existing && !reset ? existing.password_hash.split(":") : [randomBytes(16).toString("hex")];
  let hash;
  hashing++;
  try {
    hash = await derive("argon2id", {
      message: Buffer.from(data.password), nonce: Buffer.from(salt, "hex"),
      memory: 65536, passes: 3, parallelism: 1, tagLength: 32,
    });
  } finally {
    hashing--;
  }
  if (!register && !reset && (!existing || !timingSafeEqual(hash, Buffer.from(expected, "hex")) || existing.blocked)) {
    return send(401, { error: "Вход недоступен. Проверьте почту и пароль." });
  }
  const id = existing?.id ?? randomUUID();
  db.exec("BEGIN IMMEDIATE");
  try {
    if (reset) {
      const changed = db.prepare("UPDATE accounts SET password_hash=? WHERE id=? AND blocked=0 AND password_hash=?")
        .run(salt + ":" + hash.toString("hex"), id, existing.password_hash);
      if (!changed.changes) {
        db.exec("ROLLBACK");
        return send(400, { error: "Не удалось сменить пароль. Запросите новый код." });
      }
      db.prepare("DELETE FROM sessions WHERE user_id=?").run(id);
      db.exec("COMMIT");
      return send(200, { changed: true });
    }
    if (register) {
      const result = db.prepare(`INSERT INTO accounts(id,email,name,password_hash,created_at)
        VALUES(?,?,?,?,?) ON CONFLICT(email) DO NOTHING`).run(id, email, name, salt + ":" + hash.toString("hex"), Date.now());
      if (!result.changes) {
        db.exec("ROLLBACK");
        return send(409, { error: "Эта почта уже зарегистрирована. Войдите в аккаунт." });
      }
    }
    if (!db.prepare("SELECT 1 FROM accounts WHERE id=? AND blocked=0 AND password_hash=?").get(id, salt + ":" + hash.toString("hex"))) {
      db.exec("ROLLBACK");
      return send(403, { error: "Доступ закрыт." });
    }
    issue(id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  send(register ? 201 : 200, { id });
}

export async function api(db, request, response, origin, path, codes = emailCodes) {
  response.setHeader("Cache-Control", "no-store");
  const send = (status, data) => {
    response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
    response.end(JSON.stringify(data));
  };
  if (request.method !== "POST" || request.headers.origin !== origin ||
      request.headers["content-type"]?.split(";")[0] !== "application/json") {
    return send(403, { error: "Недопустимый запрос." });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 131072) return send(413, { error: "Слишком большой запрос." });
    chunks.push(chunk);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    return send(400, { error: "Некорректный JSON." });
  }
  if (!data || typeof data !== "object") return send(400, { error: "Нет данных." });
  const secure = origin.startsWith("https:");
  const cookie = secure ? "__Host-vinea" : "vinea";
  const token = request.headers.cookie?.split(/;\s*/).find((v) => v.startsWith(cookie + "="))?.slice(cookie.length + 1);
  const key = digest(token || "");
  function issue(id) {
    db.prepare("DELETE FROM sessions WHERE digest=? OR expires_at<=?").run(key, Date.now());
    const raw = id ? randomBytes(32).toString("base64url") : "";
    if (id) db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(digest(raw), id, Date.now() + lifetime * 1000);
    response.setHeader("Set-Cookie", cookie + "=" + raw + "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
      (id ? lifetime : 0) + (secure ? "; Secure" : ""));
  }
  const account = db.prepare(`SELECT id,email,name,admin FROM accounts JOIN sessions ON accounts.id=sessions.user_id
    WHERE digest=? AND expires_at>? AND blocked=0`).get(key, Date.now());
  if (path === "/api/account") {
    if (["register", "login", "request-code", "reset"].includes(data.action)) {
      return authenticate(db, data, request.socket.remoteAddress, send, issue, codes);
    }
    if (data.action === "session") return send(200, account ?? { guest: true });
    if (data.action === "logout") {
      issue(null);
      return send(200, { guest: true });
    }
    if (!account || account.id !== data.id) return send(401, { error: "Войдите заново." });
    if (data.action === "add-plot") {
      const name = typeof data.name === "string" ? data.name.trim() : "";
      if (!name || name.length > 64 || typeof data.code !== "string" || !/^R-[A-F0-9]{24}$/.test(data.code)) {
        return send(400, { error: "Проверьте название и код участка." });
      }
      db.prepare("INSERT OR IGNORE INTO field_routes(owner_id, route_code, name) VALUES (?, ?, ?)")
        .run(account.id, data.code, name);
      return send(200, { code: data.code });
    }
    if (data.action === "reports") {
      const plots = db.prepare("SELECT route_code AS code, name FROM field_routes WHERE owner_id=?").all(account.id);
      const routes = new Map(plots.map((plot) => [plot.code, { ...plot, measurements: [] }]));
      const entries = db.prepare(`SELECT route_code AS code, row_number AS row, count, side,
        saved_at AS savedAt, method, status, details FROM route_measurements
        WHERE owner_id=? ORDER BY saved_ms DESC`).all(account.id);
      for (const { code, details, ...value } of entries) {
        if (!routes.has(code)) routes.set(code, { code, measurements: [] });
        routes.get(code).measurements.push({ ...value, ...JSON.parse(details) });
      }
      return send(200, { routes: Array.from(routes.values()) });
    }
    if (data.action === "rename") {
      const name = typeof data.name === "string" ? data.name.trim() : "";
      if (!name || name.length > 60) return send(400, { error: "Введите имя до 60 символов." });
      db.prepare("UPDATE accounts SET name=? WHERE id=?").run(name, account.id);
      return send(200, { name });
    }
    if (!account.admin) return send(403, { error: "Требуются права администратора." });
    if (data.action === "access") {
      if (typeof data.blocked !== "boolean" || typeof data.target !== "string") return send(400, { error: "Проверьте данные." });
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = db.prepare("UPDATE accounts SET blocked=? WHERE id=? AND admin=0").run(Number(data.blocked), data.target);
        if (!result.changes) {
          db.exec("ROLLBACK");
          return send(403, { error: "Нельзя изменить доступ." });
        }
        if (data.blocked) db.prepare("DELETE FROM sessions WHERE user_id=?").run(data.target);
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
      return send(200, { blocked: data.blocked });
    }
    if (data.action === "users") {
      const offset = Number.isSafeInteger(data.offset) && data.offset >= 0 ? data.offset : 0;
      const users = db.prepare(`SELECT id,name,email,admin,blocked,created_at AS createdAt,
        (SELECT COUNT(DISTINCT route_code) FROM route_measurements WHERE owner_id=accounts.id) AS routes,
        (SELECT COUNT(*) FROM route_measurements WHERE owner_id=accounts.id) AS rows
        FROM accounts ORDER BY created_at DESC,id LIMIT 31 OFFSET ?`).all(offset);
      const totals = db.prepare("SELECT COUNT(*) AS total, SUM(blocked) AS blocked FROM accounts").get();
      return send(200, { users: users.slice(0, 30), more: users.length > 30, ...totals });
    }
    return send(400, { error: "Неизвестная операция." });
  }
  if (!account || request.headers["x-vinea-profile"] !== account.id) return send(401, { error: "Войдите заново." });
  if (!["/api/team", "/api/route-sync"].includes(path)) return send(404, {});
  // Only the authenticated session supplies identity to the shared route handler.
  const internal = new Request(origin + path, {
    method: "POST", body: JSON.stringify(data),
    headers: { Origin: origin, "Content-Type": "application/json", "oai-authenticated-user-id": account.id,
      "oai-authenticated-user-full-name": encodeURIComponent(account.name),
      "oai-authenticated-user-full-name-encoding": "percent-encoded-utf-8" },
  });
  const result = await worker.fetch(internal, { DB: routeDatabase(db) });
  send(result.status, await result.json());
}
